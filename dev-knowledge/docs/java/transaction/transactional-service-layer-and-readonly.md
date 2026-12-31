---
title: Transactional はサービス層の具象クラスに付け参照処理には readOnly を付ける
sidebar_label: 付与位置と readOnly の原則
tags: [java, spring-boot, transaction, service-layer, jpa]
---

## TL;DR

- `@Transactional` は「1 つのユースケース＝1 つの作業単位」を表すサービス層のメソッドに付ける。コントローラーやドメインオブジェクトには付けない。
- 付ける場所はインターフェースではなく具象クラス。公式が推奨しており、AspectJ モードではインターフェース側の宣言が黙って無視される。
- 読み取りだけのメソッドは `@Transactional(readOnly = true)` にする。Hibernate のフラッシュが止まり、JDBC 接続にも read-only が伝わるので、リードレプリカへの振り分けにも使える。
- クラスに既定を書いてメソッドで上書きする書き方は公式例にもあるが、OSS では「クラスに `@Transactional`、読み取りメソッドだけ `readOnly = true`」と「メソッドごとに付ける」が混在している。どちらかにチーム内で揃えればよい。
- JPA を使う Web アプリでは `spring.jpa.open-in-view=false` を明示する。既定の true のままだと、トランザクションの外（ビュー描画中）でも遅延ロードの SQL が走る。

## 背景・射程

- 対象: Spring Framework 7.1.0 / Spring Boot 4.2.0 / Spring Data JPA（2026-12 時点の main）。
- 「どこに付けるか」「readOnly を付けるか」はトランザクション設計で最初に決める論点で、ここがぶれると自己呼び出しや外部 API 呼び出しなど他の落とし穴を踏みやすくなる。
- ドメインオブジェクトを Spring Bean にしない理由（`@Transactional` のようなプロキシ前提の挙動に依存させない）は [Spring のドメインオブジェクトは new するか Bean にするかを状態と外部依存の有無で決める](../design/domain-object-new-vs-spring-bean.md) で扱っている。
- 論点全体の一覧は [Spring の Transactional の定石チェックリスト](./transactional-best-practices-checklist.md) にまとめている。

## 判断軸・比較

### どの層に付けるか

| 付ける場所 | 評価 | 理由 |
|---|---|---|
| サービス層のメソッド | 推奨 | 複数のリポジトリ呼び出しを 1 つの原子的な作業単位にまとめられる。公式の `PROPAGATION_REQUIRED` の説明も「サービスのファサードが複数のリポジトリメソッドに委譲する」構成を前提にしている |
| リポジトリ | 補助 | Spring Data JPA の `SimpleJpaRepository` はクラスに `@Transactional(readOnly = true)` が付き、書き込みメソッドだけ `@Transactional` で上書きしている。サービスから呼べば外側のトランザクションに参加するだけなので、自前で付け直す必要はない |
| コントローラー | 避ける | HTTP の入出力変換や外部 API 呼び出しまでトランザクションに入り、接続を長く握る。JHipster はサービス層を作らない生成コードでだけコントローラーのクラスに付けている |
| ドメインオブジェクト | 付けない | Spring Bean ではないのでプロキシが掛からず、付けても効かない |

OSS 8 件（2026-12-08 時点の main）を grep した結果は次のとおり。

- thingsboard はサービスのメソッドに約 135 箇所、DAO・リポジトリのメソッドに約 129 箇所で、コントローラーには 0。
- apache/dolphinscheduler は 69 箇所すべてがメソッド単位で、うち 58 箇所が `*ServiceImpl`。
- spring-modulith のサンプルはサービスのメソッドに付けている。
- JHipster は生成されたサービスにクラス単位で付けている（`UserService`）。サービス層がない CRUD のコントローラーにだけ、クラス単位で付いている。

「サービス層の、外から呼ばれるメソッドに付ける」が実態としても主流だといえる。

### インターフェースか具象クラスか

公式リファレンスは次のように推奨している。

> The Spring team recommends that you annotate methods of concrete classes with the `@Transactional` annotation, rather than relying on annotated methods in interfaces

Java のアノテーションはインターフェースから継承されないので、AspectJ モードでは宣言が無視され、「ロールバックのテストをするまで動いているように見える」と書かれている。プロキシモードでは 5.0 以降インターフェース側でも効くが、モードを変えたときに壊れない書き方を選ぶ。

### readOnly を付けると何が変わるか

`readOnly` はただの目印ではなく、トランザクションマネージャーが実際の振る舞いを変える。

- Hibernate のフラッシュモードが `MANUAL` になる（`HibernateJpaDialect#prepareFlushMode`）。ダーティチェックとフラッシュが走らないので、読み取り専用の大量ロードが軽くなる。トランザクションローカルな EntityManager なら `session.setDefaultReadOnly(true)` も呼ばれ、スナップショットを保持しない。
- JDBC 接続に `Connection.setReadOnly(true)` が伝わる（Spring 4.1 以降の既定）。DB ドライバーやプロキシ（ProxySQL など）がこれを見て最適化・振り分けする。
- Spring 6.1.2 以降は `LazyConnectionDataSourceProxy#setReadOnlyDataSource` に読み取り用の DataSource を渡すと、read-only トランザクションの接続だけがリードレプリカ側から取られる。

注意点もある。

- JPA のトランザクションは既定で開始時に接続を確保する。`hibernate.connection.provider_disables_autocommit` で遅延取得にしていても、`readOnly` や `isolation` を指定すると `HibernateJpaDialect` が接続を準備するため先に確保される。read-only のメソッドで外部 API を呼ぶと、その間ずっと接続を握る。
- `readOnly` は `REQUIRED` / `REQUIRES_NEW` で新しくトランザクションを始めるときにしか効かない。既存のトランザクションに参加する内側のメソッドに書いても黙って無視される（`validateExistingTransaction=true` にすると不一致を例外にできる）。

### クラス既定 ＋ メソッド上書きか、メソッドごとか

公式例は、クラスに `@Transactional(readOnly = true)` を書いて、更新メソッドで上書きする形になっている。メソッド側の宣言がクラス側より優先される。

```java
@Service
@Transactional(readOnly = true) // 既定は読み取り専用
public class OrderService {

    public OrderView find(OrderId id) { /* ... */ }

    @Transactional // 書き込みだけ上書き
    public void cancel(OrderId id) { /* ... */ }
}
```

OSS では逆向き（クラスに `@Transactional`、読み取りに `readOnly = true`）の JHipster `UserService` もある。thingsboard と dolphinscheduler は `readOnly` を 1 箇所も使っていない。

- クラス既定を readOnly にすると、書き込みメソッドに付け忘れたときに更新がフラッシュされず、黙って保存されない。
- クラス既定を読み書きにすると、付け忘れても動くが readOnly の恩恵が得られない。

更新の付け忘れの方が気づきにくいので、サービスでは「クラスに `@Transactional`、読み取りメソッドに `readOnly = true`」か「メソッドごとに明示」が安全側になる。

### open-in-view

Spring Boot は Web アプリで `OpenEntityManagerInViewInterceptor` を既定で登録し、`spring.jpa.open-in-view` を設定していないと起動時に警告を出す。

```text
spring.jpa.open-in-view is enabled by default. Therefore, database queries may be performed during view rendering. Explicitly configure spring.jpa.open-in-view to disable this warning
```

有効なままだと、トランザクションを抜けた後のコントローラーやシリアライズ中にも遅延ロードの SQL が走り、N+1 や接続の長時間保持が見えにくくなる。調査した OSS のうち JPA を使う 3 件（spring-petclinic、JHipster、thingsboard）はすべて `false` を明示している。

## 指針

1. `@Transactional` はサービス層の具象クラスの、外から呼ばれるメソッドに付ける。コントローラー・ドメイン・インターフェースには付けない。
2. 読み取り専用のユースケースは `readOnly = true` にする。書き込みの付け忘れを防ぐため、クラス既定は読み書きにして読み取りだけ上書きするか、メソッドごとに明示する。
3. 内側の（既存トランザクションに参加する）メソッドに readOnly や isolation を書いても効かないことを前提に、属性は境界のメソッドにだけ書く。
4. JPA の Web アプリでは `spring.jpa.open-in-view=false` を明示し、必要な関連はサービスの中でフェッチしてから返す。

## 参考

- [Using @Transactional（Spring Framework Reference）](https://docs.spring.io/spring-framework/reference/data-access/transaction/declarative/annotations.html)
- [Transaction Propagation（Spring Framework Reference）](https://docs.spring.io/spring-framework/reference/data-access/transaction/declarative/tx-propagation.html)
- [SQL Databases: Open EntityManager in View（Spring Boot Reference）](https://docs.spring.io/spring-boot/reference/data/sql.html)
- [SimpleJpaRepository.java（spring-data-jpa）](https://github.com/spring-projects/spring-data-jpa/blob/8bfebec9b7d6a8f929c46d49c8cbee864dd0e8ad/spring-data-jpa/src/main/java/org/springframework/data/jpa/repository/support/SimpleJpaRepository.java#L114-L117)
- [HibernateJpaDialect.java（spring-framework v7.1.0）](https://github.com/spring-projects/spring-framework/blob/v7.1.0/spring-orm/src/main/java/org/springframework/orm/jpa/vendor/HibernateJpaDialect.java)
- [LazyConnectionDataSourceProxy.java（spring-framework v7.1.0）](https://github.com/spring-projects/spring-framework/blob/v7.1.0/spring-jdbc/src/main/java/org/springframework/jdbc/datasource/LazyConnectionDataSourceProxy.java)
- [JHipster sample: UserService.java](https://github.com/jhipster/jhipster-sample-app/blob/cd6f935f6733d51b7051d1f50d418263ebc0dcd2/src/main/java/io/github/jhipster/sample/service/UserService.java#L30)
- [Spring Transaction Best Practices（Vlad Mihalcea）](https://vladmihalcea.com/spring-transaction-best-practices)
