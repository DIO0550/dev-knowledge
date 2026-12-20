---
title: Spring の API E2E は RestTestClient と Testcontainers で組む
sidebar_label: API E2E の基本構成
tags: [java, spring-boot, testing, e2e-testing, testcontainers, wiremock]
---

## TL;DR

- API レベルの E2E は `@SpringBootTest(webEnvironment = RANDOM_PORT)` で組み込みサーバーを起動し、HTTP クライアントで外から叩く。
- Spring Boot 4 からは `RestTestClient`（`@AutoConfigureRestTestClient`）が標準のクライアントである。`TestRestTemplate` は 4.0 で自動登録されなくなり、4.2 で非推奨（4.4 で削除予定）になった。
- DB やブローカーは Testcontainers のコンテナを Spring の `@Bean` として定義し `@ServiceConnection` を付ける。static な `@Container` フィールドより、キャッシュされたコンテキストとライフサイクルが揃うので公式が推奨している。
- 外部 HTTP API は WireMock 公式の `wiremock-spring-boot`（`@EnableWireMock`）でスタブし、接続先 URL のプロパティを自動で差し替える。
- RANDOM_PORT ではテストの `@Transactional` がサーバー側の処理をロールバックしない。データは API 経由で作るか、テストごとに明示的に掃除する。

## 概要・対象

- 対象バージョン（2026-12-08 時点の Maven Central 最新）: Spring Boot 4.2.0 / Spring Framework 7.1.0 / Testcontainers 2.0.5 / wiremock-spring-boot 4.4.3 / REST Assured 7.0.0。
- 対象は「アプリ全体を起動し、本物の依存につないで HTTP で叩く」API 黒箱テスト。層の位置づけは「Java の E2E テストは API レベルの黒箱テストを主役にしブラウザ E2E は少数に絞る」の記事を参照。

## 仕組み・仕様

### webEnvironment の違い

| 値 | 挙動 | 用途 |
| --- | --- | --- |
| `MOCK`（既定） | Web のコンテキストを読むが組み込みサーバーは起動しない | `@AutoConfigureMockMvc` などと組み合わせるサーバーなしのテスト |
| `RANDOM_PORT` | 本物の組み込みサーバーをランダムポートで起動する | E2E。公式も「サーバーを起動するならランダムポートを推奨」としている |
| `DEFINED_PORT` | 設定ファイルのポート（既定 8080）で起動する | ポート衝突するので CI では避ける |
| `NONE` | Web 環境なし | バッチなど |

### Spring Boot 4 での変更点

- `@SpringBootTest` だけでは `TestRestTemplate`・`WebClient`・MockMvc が自動で用意されなくなった。使うものを `@AutoConfigureRestTestClient` / `@AutoConfigureWebTestClient` / `@AutoConfigureMockMvc` で明示する。
- `RestTestClient`（Spring Framework 7.0 で追加）は、RANDOM_PORT では起動したサーバーに、`@AutoConfigureMockMvc` と組み合わせると MockMvc に向く。同じ書き方で E2E とサーバーなしテストを書き分けられる。
- `TestRestTemplate` を使い続けるには `spring-boot-resttestclient` 依存と `@AutoConfigureTestRestTemplate` が必要になった。さらに 4.2.0 で `@Deprecated(forRemoval = true)` となり、4.4.0 で削除予定（`RestTemplate` 自体も Spring Framework 7.1 で非推奨化）。新規コードでは使わない。
- `@MockBean` / `@SpyBean` は削除された。代わりに `@MockitoBean` / `@MockitoSpyBean` を使う。ただし E2E でアプリ内部の Bean をモックするのは避けたい（理由は後述のコンテキストキャッシュ）。
- テスト用スターターが技術ごとに分割された（`spring-boot-starter-<tech>-test`）。Testcontainers は 2.0 系に上がった。

### 最小構成

コンテナを `@TestConfiguration` の `@Bean` として定義する。コンテナ Bean は他の Bean より先に起動し、後に停止し、コンテキスト 1 つにつき 1 回だけ立ち上がる。

```java
@TestConfiguration(proxyBeanMethods = false)
class TestcontainersConfig {

    @Bean
    @ServiceConnection // 接続情報（*ConnectionDetails）を自動生成する
    PostgreSQLContainer postgres() {
        return new PostgreSQLContainer(DockerImageName.parse("postgres:18"));
    }
}
```

```java
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
@AutoConfigureRestTestClient
@Import(TestcontainersConfig.class)
class OrderApiE2ETest {

    @Autowired
    RestTestClient client; // 相対 URI は起動したサーバーに解決される

    @Test
    void 注文を作成して取得できる() {
        String location = client.post().uri("/orders")
            .contentType(MediaType.APPLICATION_JSON)
            .body(Map.of("itemId", 1, "quantity", 2))
            .exchange()
            .expectStatus().isCreated()
            .returnResult(Void.class)
            .getResponseHeaders().getLocation().toString();

        client.get().uri(location)
            .exchange()
            .expectStatus().isOk()
            .expectBody()
            .jsonPath("$.quantity").isEqualTo(2);
    }
}
```

- Testcontainers 2.0 ではアーティファクト名に `testcontainers-` 接頭辞が付き（例: `testcontainers-postgresql`）、コンテナクラスは `org.testcontainers.<module>` パッケージへ移った。JUnit 4 サポートは削除された。イメージ名の指定も必須になった。
- 依存は `spring-boot-testcontainers`、`testcontainers-junit-jupiter`、対象 DB のモジュールを test スコープで入れる。

### 外部 API を WireMock でスタブする

```java
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
@AutoConfigureRestTestClient
@Import(TestcontainersConfig.class)
@EnableWireMock(@ConfigureWireMock(name = "payment", baseUrlProperties = "payment.base-url"))
class CheckoutApiE2ETest {

    @InjectWireMock("payment")
    WireMockServer payment;

    @Test
    void 決済が成功すると注文が確定する() {
        payment.stubFor(post("/charges").willReturn(okJson("{\"status\":\"succeeded\"}")));
        // client で /checkout を叩き、状態を検証する
    }
}
```

- `baseUrlProperties` に書いたプロパティ（ここでは `payment.base-url`）が、起動した WireMock の URL で上書きされる。アプリ側は普段どおり設定値から接続先を読むだけでよい。
- `org.wiremock.integrations:wiremock-spring-boot` は元は個人のプロジェクトで、2024-12 に WireMock の公式統合になった。WireMock 本体の安定版は 3.13.x（4.0 はまだ beta）。
- 同じ外部サービスを別プロセスとして立てたいときは、WireMock の Testcontainers モジュール（`WireMockContainer`）もある。ただし Maven のバージョンはまだ alpha である。

### REST Assured を使う場合

REST Assured は今も活発で、2026-11 に 7.0.0 が出た（既定で JDK の HTTP クライアントを使い、Groovy 依存を同梱しなくなった）。RANDOM_PORT と組み合わせるときは `@LocalServerPort` で受けたポートを `RestAssured.port` に設定する。OSS では thingsboard や seatunnel の E2E モジュールが使っている。一方、Spring 自身のリポジトリ（spring-petclinic、start.spring.io）は `RestTestClient` に移っており、Spring Boot アプリ内に閉じた E2E なら追加依存なしの `RestTestClient` で十分である。

## 使いどころ・注意点

- トランザクションはロールバックされない: RANDOM_PORT ではクライアントとサーバーが別スレッド・別トランザクションで動く。テストメソッドの `@Transactional` はサーバー側の書き込みを巻き戻さないと公式が明記している。データは API 経由で作る、テストごとに一意なデータを使う、`@BeforeEach` で明示的に掃除する、のいずれかで独立性を保つ。
- コンテキストキャッシュを壊さない: キャッシュのキーには `@MockitoBean`・`@DynamicPropertySource`・アクティブプロファイル・`@TestPropertySource` などが含まれる。E2E クラスごとにこれらが違うと、その数だけアプリ全体が起動し直す。E2E 用の基底クラスやメタアノテーションに構成を集約し、全 E2E クラスで同じ構成を共有する（JHipster は `@IntegrationTest` メタアノテーションでこれをやっている）。
- static な `@Container` は避ける: `@Testcontainers` ＋ static `@Container` はテストクラスの終了時にコンテナを止めるが、キャッシュされたコンテキストは生き残るので、次のクラスが止まったコンテナにつなぎに行って失敗することがある。公式は「コンテナは Spring の Bean として構成することを推奨」している。
- Docker が前提: Testcontainers は Docker（Linux の Docker、Docker Desktop）を必要とする。GitHub Actions の ubuntu ランナーでは追加設定なしで動く。Podman などは公式に積極的なテスト対象ではない。
- 開発時にも同じ構成を使える: `src/test` に `SpringApplication.from(MyApplication::main).with(TestcontainersConfig.class).run(args)` を呼ぶクラスを置くと、`./gradlew bootTestRun` や `mvn spring-boot:test-run` でコンテナ付きのアプリをローカル起動できる。

## まとめ

Spring Boot 4 の API E2E は「RANDOM_PORT ＋ `@AutoConfigureRestTestClient` ＋ コンテナ Bean と `@ServiceConnection` ＋ 必要なら `@EnableWireMock`」が公式寄りの標準形である。構成を全 E2E クラスで揃えてコンテキストキャッシュを効かせ、データの独立性はロールバックに頼らず自分で確保する。

## 参考（参照日: 2026-12-08）

- [Spring Boot Reference — Testing Spring Boot Applications](https://docs.spring.io/spring-boot/reference/testing/spring-boot-applications.html)
- [Spring Boot Reference — Testcontainers](https://docs.spring.io/spring-boot/reference/testing/testcontainers.html)
- [Spring Boot Reference — Development-time Services](https://docs.spring.io/spring-boot/reference/features/dev-services.html)
- [Spring Boot 4.0 Migration Guide](https://github.com/spring-projects/spring-boot/wiki/Spring-Boot-4.0-Migration-Guide)
- [Spring Boot 4.0 Release Notes](https://github.com/spring-projects/spring-boot/wiki/Spring-Boot-4.0-Release-Notes)
- [Spring Boot 4.2 API — TestRestTemplate（非推奨と削除予定）](https://docs.spring.io/spring-boot/4.2/api/java/org/springframework/boot/resttestclient/TestRestTemplate.html)
- [Spring Framework Reference — RestTestClient](https://docs.spring.io/spring-framework/reference/testing/resttestclient.html)
- [Spring Framework Reference — Context Caching](https://docs.spring.io/spring-framework/reference/testing/testcontext-framework/ctx-management/caching.html)
- [Spring Blog — The state of HTTP clients in Spring（2025-09-30）](https://spring.io/blog/2025/09/30/the-state-of-http-clients-in-spring)
- [Testcontainers for Java — Releases（2.0.0 の変更点）](https://github.com/testcontainers/testcontainers-java/releases)
- [Testcontainers — Supported Docker environment](https://java.testcontainers.org/supported_docker_environment/)
- [WireMock — Spring Boot integration](https://wiremock.org/docs/spring-boot/)
- [WireMock — WireMock now has an official Spring Boot integration（2024-12）](https://www.wiremock.io/post/wiremock-now-has-an-official-spring-boot-integration)
- [REST Assured](https://rest-assured.io/)
- [spring-projects/spring-petclinic（`CrashControllerIntegrationTests`、`MySqlIntegrationTests`）](https://github.com/spring-projects/spring-petclinic)
