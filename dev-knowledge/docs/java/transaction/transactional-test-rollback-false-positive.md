---
title: Spring のテストを Transactional でロールバックすると本番で起きる失敗を見逃す
sidebar_label: テストのロールバックによる見逃し
tags: [java, spring-boot, testing, transaction, jpa, integration-testing]
---

## TL;DR

- テストの `@Transactional` は便利だが、テスト全体が 1 つのトランザクションに包まれるので、本番とは境界が変わる。ここから 4 種類の見逃しが起きる。
- JPA ではフラッシュされないまま終わるので、制約違反などの SQL エラーが出ない（公式が「false positive」と呼んでいる）。`flush()` を明示する。
- 遅延ロードが常に成功する。本番ではトランザクションの外で `LazyInitializationException` になるコードが、テストでは通る。
- AFTER_COMMIT の `@TransactionalEventListener` が呼ばれず、`REQUIRES_NEW` の書き込みはロールバックされずに残る。
- `RANDOM_PORT` / `DEFINED_PORT` の E2E では、サーバー側の処理がそもそもロールバックされない。

## 遭遇した問題

`@DataJpaTest` や `@SpringBootTest` ＋ `@Transactional` のテストはすべて通っているのに、本番で次のような失敗が起きる。

- 一意制約違反（`DataIntegrityViolationException`）がテストでは出ない。
- コントローラーや DTO 変換で `LazyInitializationException` になる。
- コミット後に送るはずのメールやキャッシュ削除が、テストでは確認できない。
- `REQUIRES_NEW` で書いた行がテストのあとに残り、別のテストが順序依存で落ちる。

環境は Spring Boot 4.2.0 / Spring Framework 7.1.0 / Hibernate。`@DataJpaTest`・`@JdbcTest`・`@DataJdbcTest`・`@JooqTest` は既定でトランザクション付きになり、各テストの最後にロールバックする。

## 原因

テストに `@Transactional` を付けると、`TransactionalTestExecutionListener` がテストメソッドの前にトランザクションを開始し、終わったら既定でロールバックする。テスト対象のサービスの `@Transactional`（`REQUIRED`）は、このテストのトランザクションに参加するだけになる。

```text
本番:     [tx: サービスのメソッド] → コミット（フラッシュ・制約チェック・AFTER_COMMIT） → コントローラー（tx の外）
テスト:   [tx: テストメソッド全体 ─ サービス ─ アサーション] → ロールバック
```

そのため、本番では境界で起きることがテストでは起きない。

| 見逃し | 理由 |
|---|---|
| SQL エラーが出ない | Hibernate は更新をためておき、コミット時にまとめてフラッシュする。ロールバックで終わると SQL が一度も発行されない |
| 遅延ロードが成功する | 永続化コンテキストがテストの最後まで開いているので、アサーションで関連をたどっても読み込める |
| AFTER_COMMIT のリスナーが動かない | コミットされないので、コミット後の同期処理が呼ばれない |
| `REQUIRES_NEW` の書き込みが残る | 別の物理トランザクションでコミットされるので、テストのロールバックの対象外 |

Spring Framework の公式リファレンスは、ORM のコードをテストするときの注意として、フラッシュを明示しないと「false positive」になると書いている。

> Failing to flush the underlying unit of work can produce false positives: Your test passes, but the same code throws an exception in a live, production environment.

`RANDOM_PORT` / `DEFINED_PORT` については、Spring Boot の公式リファレンスが「HTTP クライアントとサーバーは別スレッド・別トランザクションで動くので、サーバー側で始まったトランザクションはロールバックされない」と明記している。

## 解決

### 1. JPA のテストでは flush してから検証する

```java
@Test
void duplicateEmailIsRejected() {
    userService.register("a@example.com");
    assertThatThrownBy(() -> {
        userService.register("a@example.com");
        entityManager.flush(); // ここで初めて INSERT が流れて制約違反になる
    }).isInstanceOf(PersistenceException.class);
}
```

JHipster の生成テストも、トランザクション付きのテストの中で `em.flush()` を呼んでから検証している。

### 2. 遅延ロードを含む検証は、トランザクションの外で行う

サービスの戻り値を、本番と同じくトランザクションの外で使うテストを用意する。テストのクラスやメソッドに `@Transactional(propagation = Propagation.NOT_SUPPORTED)` を付けると、そのテストはトランザクションなしで動く（Spring Boot の公式例もこの方法でトランザクションを無効にしている）。その場合はデータの後片付けを自分で行う。

### 3. コミット後の処理は、コミットさせて確かめる

`TestTransaction` でテストの途中でトランザクションを終わらせられる。

```java
TestTransaction.flagForCommit();
TestTransaction.end(); // ここでコミットされ、AFTER_COMMIT のリスナーが動く
```

コミットしたデータは残るので、後片付けが必要になる。Spring Modulith を使っているなら `Scenario` API の方がイベント連携のテストを書きやすい。

### 4. E2E とロールバック前提のテストを分ける

`RANDOM_PORT` の E2E ではロールバックに頼らず、テストごとに一意なデータを使うか明示的に掃除する。詳細は [Spring Boot の API E2E は RANDOM_PORT と RestTestClient と Testcontainers で組む](../testing/spring-boot-api-e2e-random-port-testcontainers.md) と [Java の E2E を CI で速く安定させるにはコンテキストとコンテナを使い回し flaky を可視化して再実行する](../testing/java-e2e-ci-speed-and-flaky-tests.md) で扱っている。

### OSS での使われ方

- spring-petclinic: `@DataJpaTest` の自動ロールバックだけに頼っており、Javadoc に「後片付けは不要」と書いている。
- JHipster: MockMvc の結合テストのほぼすべてに `@Transactional` を付けたうえで、`@AfterEach` でも行を消して件数を検証している。ロールバックと明示的な掃除を二重にしている。
- thingsboard: ロールバックには頼らず、`@After` でテナントごと削除している。

規模が大きい OSS ほど、ロールバック任せにしない傾向がある。

### テストの書き方の補足

- `@BeforeEach` などのライフサイクルメソッドには `@Transactional` が効かない。テストメソッドのトランザクションの前後で処理したいなら `@BeforeTransaction` / `@AfterTransaction` を使う。
- JUnit の `assertTimeoutPreemptively` は別スレッドでテストを実行するので、その中の処理はテストのトランザクションに入らず、コミットされて残る。

## まとめ

テストの `@Transactional` はデータの後片付けを楽にするための仕組みで、本番のトランザクション境界を再現するものではない。境界で起きること（フラッシュ・遅延ロード・コミット後処理）を確かめたいテストでは、使わないか、`flush()` や `TestTransaction` で境界を作る。

## 参考

- [Transaction Management（Spring Framework Reference: Testing）](https://docs.spring.io/spring-framework/reference/testing/testcontext-framework/tx.html)
- [Testing Spring Boot Applications（Spring Boot Reference）](https://docs.spring.io/spring-boot/reference/testing/spring-boot-applications.html)
- [spring-petclinic: ClinicServiceTests.java](https://github.com/spring-projects/spring-petclinic/blob/1a87d2987d2cb7bd4247859db286b068cad1c40c/src/test/java/org/springframework/samples/petclinic/service/ClinicServiceTests.java#L72)
- [JHipster sample: OperationResourceIT.java](https://github.com/jhipster/jhipster-sample-app/blob/cd6f935f6733d51b7051d1f50d418263ebc0dcd2/src/test/java/io/github/jhipster/sample/web/rest/OperationResourceIT.java#L395)
- [JHipster sample: UserResourceIT.java](https://github.com/jhipster/jhipster-sample-app/blob/cd6f935f6733d51b7051d1f50d418263ebc0dcd2/src/test/java/io/github/jhipster/sample/web/rest/UserResourceIT.java#L121-L135)
- [thingsboard: AbstractServiceTest.java](https://github.com/thingsboard/thingsboard/blob/f5169f6a7ac4cfffa7eaa530214f19817fdb92e4/dao/src/test/java/org/thingsboard/server/dao/service/AbstractServiceTest.java#L146-L149)
