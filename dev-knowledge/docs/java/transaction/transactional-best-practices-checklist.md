---
title: Spring の Transactional の定石チェックリスト
sidebar_label: "@Transactional 定石チェックリスト"
tags: [java, spring-boot, transaction, best-practices, service-layer]
---

## TL;DR

- 付ける場所: サービス層の具象クラスの、外から呼ばれるメソッド。読み取りは `readOnly = true`、JPA の Web アプリは `spring.jpa.open-in-view=false`。
- 効かないケース: 同じクラス内からの呼び出し、`private` / `final` メソッド、`@PostConstruct`、別スレッド。エラーにならず黙って素通りされる。
- ロールバック: 既定ではチェック例外でコミットされる。Spring 6.2 以降は `rollbackOn = ALL_EXCEPTIONS` に切り替えるのが公式のおすすめ。
- 境界の中に入れないもの: 外部 API・メール・メッセージ送信。コミット後のイベントか outbox に出す。
- テスト: テストの `@Transactional` は本番の境界を再現しない。`flush()` 忘れや遅延ロードの見逃しに注意し、E2E ではロールバックに頼らない。

## 背景・射程

- 対象: Spring Framework 7.1.0 / Spring Boot 4.2.0（2026-12-08 時点の最新）。宣言的トランザクション（`@Transactional`）を、JPA または JDBC と組み合わせて使う一般的な Spring Boot アプリ。
- 根拠は 3 種類ある。Spring Framework・Spring Boot・Spring Data JPA・Spring Modulith の公式リファレンスとソースコード、OSS 8 件の実装（spring-petclinic・jhipster-sample-app・spring-modulith・thingsboard・halo・apache/dolphinscheduler・spring-boot-realworld-example-app・ddd-by-examples/library の main を grep）、補助として Vlad Mihalcea の解説である。
- 各項目の詳細は論点ごとの記事に分けた。この記事はその索引を兼ねる。
- リアクティブ（WebFlux ＋ R2DBC）では `TransactionalOperator` を使うのが一般的で、この記事の対象外とする。halo はこの形である。

## 判断軸・比較

### 定石の一覧

| # | 定石 | 根拠の強さ | 詳細 |
|---|---|---|---|
| 1 | サービス層のメソッドに付け、コントローラー・ドメインには付けない | 公式の伝播の説明が前提にしている。OSS でも主流 | [サービス層と readOnly](./transactional-service-layer-and-readonly.md) |
| 2 | インターフェースではなく具象クラスに付ける | 公式が明示的に推奨 | 同上 |
| 3 | 読み取り専用のユースケースは `readOnly = true` | 公式と Spring Data JPA の実装。フラッシュ抑止・read-only 接続の効果はソースで確認 | 同上 |
| 4 | `spring.jpa.open-in-view=false` を明示する | Spring Boot が未設定時に警告を出す。調査した JPA の OSS 3 件すべてが false | 同上 |
| 5 | 同じクラス内から呼ばない。呼ぶなら別 Bean に分ける | 公式が明記 | [自己呼び出しとプロキシ](./transactional-self-invocation-proxy-pitfalls.md) |
| 6 | Spring の `@Transactional` を使い、jakarta 版と混ぜない | jakarta 版には readOnly などがない | 同上 |
| 7 | チェック例外でもロールバックさせる（`rollbackOn = ALL_EXCEPTIONS`） | 6.2 以降の公式のおすすめ | [チェック例外とロールバック](./transactional-checked-exception-no-rollback.md) |
| 8 | 内側の例外を catch して握りつぶさない | 公式が `UnexpectedRollbackException` を説明 | 同上 |
| 9 | 伝播は `REQUIRED` のまま。`REQUIRES_NEW` はプールサイズを確認してから | 公式がデッドロックを警告。OSS でも用途は限定的 | [伝播と分離レベル](./transactional-propagation-requires-new-nested.md) |
| 10 | `isolation`・`timeout` は境界のメソッドにだけ書く。並行更新はまず楽観ロック | 公式（参加側では無視される）。OSS ではアノテーション指定はほぼ 0 件 | 同上 |
| 11 | トランザクションの中で外部 API を呼ばない | 接続保持の計測（Vlad Mihalcea）、Spring Modulith の設計 | [外部 API とトランザクション](./transaction-no-external-api-call-inside.md) |
| 12 | コミット後の処理は `@TransactionalEventListener`、書き込むなら `REQUIRES_NEW` | Javadoc の警告。6.1 から誤った指定は起動時に例外 | [TransactionalEventListener](./transactional-event-listener-after-commit-pitfalls.md) |
| 13 | 確実に届けたい連携は outbox | Spring Modulith のイベント公開レジストリ | [外部 API とトランザクション](./transaction-no-external-api-call-inside.md) |
| 14 | テストの `@Transactional` に頼りすぎない。JPA は `flush()` してから検証 | 公式が「false positive」と警告 | [テストのロールバック](./transactional-test-rollback-false-positive.md) |
| 15 | `RANDOM_PORT` の E2E はロールバックされない前提で組む | Spring Boot 公式が明記 | [API E2E](../testing/spring-boot-api-e2e-random-port-testcontainers.md) |

### よく言われるが、主流とは言えないもの

調査した OSS では次のように、よく紹介される定石でも実際の採用は分かれていた。

- 「`rollbackFor = Exception.class` を常に付ける」: JHipster と apache/dolphinscheduler の習慣で、thingsboard・spring-modulith・spring-petclinic は 0 件だった。今から始めるなら、6.2 以降の `rollbackOn` で全体の既定を変える方が付け忘れがない。
- 「クラスに `@Transactional(readOnly = true)`、書き込みで上書き」: 公式例と Spring Data JPA の `SimpleJpaRepository` の形だが、アプリのサービスで使っている例は見つからなかった。JHipster は逆向き（クラスに `@Transactional`、読み取りに `readOnly`）で、thingsboard と dolphinscheduler は readOnly を使っていない。
- 「監査ログは `REQUIRES_NEW`」: 解説ではよく見るが、調査した OSS では見つからなかった。`REQUIRES_NEW` はイベント処理や outbox の記録に使われていた。
- 「`NESTED` で部分ロールバック」: 調査した OSS では 0 件だった。JPA では永続化コンテキストが巻き戻らないので使いにくい。

### Spring 6.x〜7.x で変わった点

古い解説を読むときに食い違いやすいのは次の 4 点である。

- 6.0: クラスベースプロキシ（Spring Boot の既定）では、`protected` とパッケージプライベートのメソッドにも `@Transactional` が効くようになった。`private` は今も不可。
- 6.1: AFTER_COMMIT などの `@TransactionalEventListener` に `REQUIRES_NEW` / `NOT_SUPPORTED` 以外の `@Transactional` を付けると、起動時に例外になる。
- 6.2: `@EnableTransactionManagement(rollbackOn = ...)` で既定のロールバック規則を変えられるようになった。
- 7.0: コアに入った `@Retryable` と `@Transactional` を併用すると、リトライが外側になり、試行ごとに新しいトランザクションで実行される（公式リファレンスの Resilience の章）。

## 指針

1. 新しく書くコードでは、まず 1〜4（付ける場所と readOnly、open-in-view）と 7（`rollbackOn`）をプロジェクトの初期設定として決める。
2. コードレビューでは 5（自己呼び出し）と 11（外部 API）を重点的に見る。どちらもエラーにならず、本番の負荷や障害時に初めて表に出る。
3. 伝播・分離レベル・イベントは、既定から外す理由を説明できるときだけ変える。
4. テストはロールバック付きの速いテストと、コミットまで通すテスト（E2E を含む）を分けて持つ。

## 参考

- [Transaction Management（Spring Framework Reference）](https://docs.spring.io/spring-framework/reference/data-access/transaction.html)
- [Using @Transactional（Spring Framework Reference）](https://docs.spring.io/spring-framework/reference/data-access/transaction/declarative/annotations.html)
- [Resilience Features（Spring Framework Reference）](https://docs.spring.io/spring-framework/reference/core/resilience.html)
- [Transaction Management（Spring Framework Reference: Testing）](https://docs.spring.io/spring-framework/reference/testing/testcontext-framework/tx.html)
- [Working with Application Events（Spring Modulith Reference）](https://docs.spring.io/spring-modulith/reference/events.html)
- [Spring Transaction Best Practices（Vlad Mihalcea）](https://vladmihalcea.com/spring-transaction-best-practices)
