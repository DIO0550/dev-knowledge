---
title: Propagation は REQUIRED 基本で REQUIRES_NEW 等は限定的に使う
sidebar_label: Propagation の使い分け
tags: [java, spring-boot, transaction, propagation, isolation, connection-pool]
---

## TL;DR

- 伝播は既定の `REQUIRED` で足りる。調査した OSS 8 件でも `NESTED` と `MANDATORY` は 0 件、`REQUIRES_NEW` は監査ログではなくイベント処理や outbox の記録で使われていた。
- `REQUIRES_NEW` は外側の接続を握ったまま 2 本目の接続を取る。同時実行スレッド数以上のプール（公式は「スレッド数 ＋ 1 以上」）がないと、プール枯渇のデッドロックを起こす。
- `NESTED` は JDBC のセーブポイントで部分ロールバックする。接続は 1 本のままだが、JDBC のトランザクション（`DataSourceTransactionManager` など）でしか使えない。
- 既存トランザクションに参加する内側のメソッドに書いた `isolation`・`timeout`・`readOnly` は黙って無視される。属性は境界のメソッドにだけ書く。
- `isolation` と `timeout` をアノテーションで指定している OSS はほぼない。分離レベルを上げる前に、楽観ロック（`@Version`）や `SELECT ... FOR UPDATE` を検討する。

## 概要・対象

- 対象: Spring Framework 7.1.0 / Spring Boot 4.2.0。
- `@Transactional` の `propagation`・`isolation`・`timeout` を、どの場面で既定から変えるべきかを整理する。
- OSS の実態は、2026-12-08 時点の spring-petclinic・jhipster-sample-app・spring-modulith・thingsboard・halo・apache/dolphinscheduler・spring-boot-realworld-example-app・ddd-by-examples/library の main を grep して数えた。

## 仕組み・仕様

### 論理トランザクションと物理トランザクション

Spring は、メソッドごとの「論理トランザクション」と、DB 接続上の「物理トランザクション」を区別している。伝播の設定は、論理トランザクションをどの物理トランザクションに割り当てるかを決める。

| propagation | 既存の tx があるとき | 既存の tx がないとき | 主な用途 |
|---|---|---|---|
| `REQUIRED`（既定） | 参加する | 新しく始める | ほぼすべて |
| `REQUIRES_NEW` | 一時停止して別の物理 tx を始める | 新しく始める | 外側の成否と独立に記録したいもの |
| `NESTED` | 同じ物理 tx にセーブポイントを置く | 新しく始める | 一部だけ巻き戻して続ける |
| `SUPPORTS` | 参加する | tx なしで実行 | 読み取りの補助 |
| `NOT_SUPPORTED` | 一時停止して tx なしで実行 | tx なしで実行 | 外側を巻き込みたくない処理 |
| `MANDATORY` | 参加する | 例外 | 「必ず外側で開始されていること」の表明 |
| `NEVER` | 例外 | tx なしで実行 | ほぼ使わない |

### REQUIRED: 内側の属性は無視される

公式リファレンスは次のように書いている。

> By default, a participating transaction joins the characteristics of the outer scope, silently ignoring the local isolation level, timeout value, or read-only flag (if any).

`@Transactional` の属性表でも、`isolation`・`timeout`・`readOnly` は「`REQUIRED` か `REQUIRES_NEW` で新しく始めるときだけ有効」とされている。トランザクションマネージャーの `validateExistingTransaction` を `true` にすると、分離レベルや read-only の不一致を例外にできる。

内側で実行時例外が起きると、物理トランザクション全体に rollback-only の印が付き、外側が catch しても `UnexpectedRollbackException` になる（[Spring のトランザクションはチェック例外ではロールバックされない](./transactional-checked-exception-no-rollback.md) を参照）。

### REQUIRES_NEW: 接続プールのデッドロック

`REQUIRES_NEW` は外側のトランザクションを一時停止するが、外側の接続はプールに返さず握ったままにする。公式リファレンスは次のように警告している。

> This may lead to exhaustion of the connection pool and potentially to a deadlock if several threads have an active outer transaction and wait to acquire a new connection for their inner transaction, with the pool not being able to hand out any such inner connection anymore. Do not use `PROPAGATION_REQUIRES_NEW` unless your connection pool is appropriately sized, exceeding the number of concurrent threads by at least 1.

HikariCP の既定の最大プールサイズは 10 なので、Tomcat のスレッド（既定最大 200）が同時に `REQUIRES_NEW` を踏むと簡単に詰まる。外側が待っている間は内側が接続を取れず、`connectionTimeout`（既定 30 秒）まで固まってから失敗する。

外側と内側で同じ行を更新すると、内側が外側のロック解放を待ち続けるので、こちらも詰まる。

OSS での `REQUIRES_NEW` の使い方は次のとおりで、どれも「外側の結果と独立に記録すべきもの」に限られている。

- spring-modulith の `@ApplicationModuleListener` は `@Async` ＋ `@Transactional(propagation = REQUIRES_NEW)` ＋ `@TransactionalEventListener` のメタアノテーションである。イベント公開レジストリの状態更新（処理中・失敗）にも `REQUIRES_NEW` を使っている。
- thingsboard は 1 箇所だけで、一意制約違反のあとに upsert をやり直すために `TransactionTemplate` で使っている。
- 「監査ログは本体が失敗しても残したいので `REQUIRES_NEW`」はよく紹介される例だが、調査した OSS では見つからなかった。

### NESTED: セーブポイント

`NESTED` は 1 つの物理トランザクションの中にセーブポイントを置き、内側の失敗時にはセーブポイントまで戻して外側を続けられる。接続は 1 本なのでプール枯渇は起きないが、公式は「JDBC のリソーストランザクションでしか動かない」としている。JPA の `JpaTransactionManager` でも JDBC 接続のセーブポイントを使えるが、永続化コンテキストは巻き戻らないので、Hibernate のエンティティの状態と DB がずれる。JPA では、失敗しうる単位ごとに別トランザクションにする方が素直である。

たとえば取込ジョブの開始を外側で記録し、任意の明細だけ取り消す。JDBC の `NESTED` で内側だけをロールバックしたときの DB 操作は、次の SQL に相当する。空の `import_log(message)` テーブルを前提とする。

```sql
BEGIN;
INSERT INTO import_log (message) VALUES ('取込開始');
SAVEPOINT optional_detail;
INSERT INTO import_log (message) VALUES ('任意の明細');
ROLLBACK TO SAVEPOINT optional_detail;
COMMIT;

SELECT message FROM import_log;
-- 取込開始
```

Spring 側では外側の `@Transactional` メソッドから、別 Bean の `@Transactional(propagation = Propagation.NESTED)` メソッドを呼ぶ。内側から送出された実行時例外を外側で処理して正常終了すると、開始記録だけが残る。逆に内側が成功しても、外側がロールバックすれば両方消える。`REQUIRES_NEW` で内側がコミット済みなら、その記録は外側を取り消しても残る。

### NOT_SUPPORTED と MANDATORY

- thingsboard は、パーティション作成の DDL が失敗しても呼び出し元のトランザクションが中断されないよう、`NOT_SUPPORTED` を 6 箇所で使っている（コメントに理由が書かれている）。
- `MANDATORY` は「このメソッドは必ず外側のトランザクションの中で呼ぶこと」を表明できるが、調査した OSS では 0 件だった。

### isolation と timeout

- 既定の `Isolation.DEFAULT` は DB の既定（PostgreSQL・Oracle・SQL Server は READ COMMITTED、MySQL InnoDB は REPEATABLE READ）を使う。
- READ COMMITTED では「読んでから書く」処理で更新の消失（Lost Update）が起きうる。分離レベルを上げる、`@Version` で楽観ロックする、`SELECT ... FOR UPDATE` で悲観ロックする、のいずれかで防ぐ。
- OSS ではアノテーションでの指定は事実上 0 件だった。halo のマイグレーション（`ISOLATION_REPEATABLE_READ`）や、thingsboard の DB アップグレード（120 分の `TransactionTemplate#setTimeout`）など、特殊な一括処理でプログラム的に指定しているだけである。

## 使いどころ・注意点

1. 既定の `REQUIRED` のまま使い、境界はサービスのメソッドで切る。
2. 「外側が失敗しても残したい／外側を巻き込みたくない」ものだけ `REQUIRES_NEW` にする。使うならプールサイズとスレッド数を見直し、外側と同じ行を触らない。外側に不要な `@Transactional` が付いていないかも確認する。
3. ループの 1 件ずつを独立させたいなら、ループ側にはトランザクションを付けず、1 件分を別 Bean の `@Transactional` メソッドにする。`REQUIRES_NEW` で入れ子にするより接続が 1 本で済む。
4. `isolation`・`timeout`・`readOnly` は境界のメソッドにだけ書く。並行更新の対策は、まず楽観ロックで考える。
5. 同じクラス内で `REQUIRES_NEW` のメソッドを呼んでも効かない（[同じクラス内から呼んだ Transactional メソッドはトランザクションにならない](./transactional-self-invocation-proxy-pitfalls.md)）。

## 参考

- [Transaction Propagation（Spring Framework Reference）](https://docs.spring.io/spring-framework/reference/data-access/transaction/declarative/tx-propagation.html)
- [Using @Transactional: @Transactional Settings（Spring Framework Reference）](https://docs.spring.io/spring-framework/reference/data-access/transaction/declarative/annotations.html#transaction-declarative-attransactional-settings)
- [spring-modulith: ApplicationModuleListener.java](https://github.com/spring-projects/spring-modulith/blob/9115f1d89ff292f97c2d5db7f771d3611af9834b/spring-modulith-events/spring-modulith-events-api/src/main/java/org/springframework/modulith/events/ApplicationModuleListener.java#L45-L47)
- [thingsboard: SqlPartitioningRepository.java（NOT_SUPPORTED の例）](https://github.com/thingsboard/thingsboard/blob/f5169f6a7ac4cfffa7eaa530214f19817fdb92e4/dao/src/main/java/org/thingsboard/server/dao/sqlts/insert/sql/SqlPartitioningRepository.java#L44)
- [thingsboard: AbstractComponentDescriptorInsertRepository.java（REQUIRES_NEW の例）](https://github.com/thingsboard/thingsboard/blob/f5169f6a7ac4cfffa7eaa530214f19817fdb92e4/dao/src/main/java/org/thingsboard/server/dao/sql/component/AbstractComponentDescriptorInsertRepository.java#L38)
- [Spring Transaction Best Practices（Vlad Mihalcea）](https://vladmihalcea.com/spring-transaction-best-practices)
