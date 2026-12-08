---
title: Spring Boot のテスト用設定は application-test.yml を 1 つの test プロファイルで足しテスト用の application.yml は置かない
tags: [java, spring-boot, testing, profiles, testcontainers, context-cache]
---

## TL;DR

- `src/test/resources/application.yml` を置くと、本体の `application.yml` に「足される」のではなく丸ごと「隠れる」。テスト用の差分は `application-test.yml` に書き、`@ActiveProfiles("test")` で有効にする。
- テスト用プロファイルは `test` の 1 つに絞り、全テストで共通にする。プロファイルの組み合わせが違えば別のコンテキストになり、アプリが起動し直す。
- 一部のテストだけで変えたい値は `@SpringBootTest(properties = ...)` か `@TestPropertySource` で上書きする。ただしこれもキャッシュのキーに入るので、乱用すると遅くなる。
- Testcontainers の接続設定は `@ServiceConnection` が公式の第一候補。コンテナから取った値を任意のプロパティに入れたいときだけ `@DynamicPropertySource` か `DynamicPropertyRegistrar` を使う。
- 優先順位は高い順に「`@DynamicPropertySource`／`DynamicPropertyRegistrar` → `@TestPropertySource(properties)` → `@SpringBootTest(properties)` → `@TestPropertySource(locations)` → 環境変数など → 設定ファイル」である。

## 背景・射程

- 対象: Spring Boot 4.2.0 / Spring Framework 7.1.0（2026-12-08 時点）。
- 本番側のプロファイルの分け方は [プロファイルと application.yml の分け方](../config/spring-boot-profiles-and-application-yaml.md)、テストでの Bean の差し替えは [テストで Bean を差し替える](./spring-boot-test-bean-override.md) を参照。
- コンテナを Bean として定義する API E2E の最小構成は [API E2E は RANDOM_PORT と RestTestClient と Testcontainers で組む](./spring-boot-api-e2e-random-port-testcontainers.md) で扱った。

## 判断軸・比較

### テスト用の設定ファイルの置き方

| 置き方 | 挙動 | 評価 |
| --- | --- | --- |
| `src/test/resources/application.yml` | 本体の `application.yml` と同じクラスパス上の場所なので、先に並ぶテスト側だけが読まれ本体は隠れる | 本体の設定変更がテストに反映されず、全設定のコピーを保守することになる |
| `src/test/resources/application-test.yml` ＋ `@ActiveProfiles("test")` | 本体の `application.yml` を読んだ上で差分だけ上書きする（プロファイル固有ファイルは常に非固有ファイルより優先） | 差分だけ書けばよい |
| `@TestPropertySource(locations = "classpath:xxx.properties")` | 指定したファイルを高い優先度で足す | YAML や複数ドキュメントのファイルは読めない |

テスト用 `application.yml` が本体を隠す件は公式ドキュメントに明記されていない。Spring Boot は `classpath:/application.yml` を 1 つのリソースとして解決し、Maven / Gradle はテストのクラスパスでテスト側のリソースを本体より先に並べるため、こうなる。

OSS（2026-12 時点、10 リポジトリを shallow clone して集計）では 3 つの流儀がほぼ同数だった。

| 流儀 | リポジトリ |
| --- | --- |
| `application-test.yml` ＋ `@ActiveProfiles("test")` で差分だけ足す | spring-petclinic-microservices（Config Server と Eureka を無効化するだけ）、start.spring.io（1 キーだけ上書き）、thingsboard |
| テスト用 `application.yml` で本体を隠す | jhipster-sample-app、halo、apollo、shenyu の管理画面 |
| プロファイルでない専用ファイルを `@TestPropertySource(locations)` で読む | conductor、thingsboard の一部 |

JHipster と halo は設定の全コピーをテスト側に持っている。隠す流儀は実際に使われているが、本体との二重管理になる。差分だけ足す流儀のほうが保守しやすく、Spring 側のサンプル（start.spring.io、petclinic-microservices）もこちらである。

### プロファイルの使い方

- `@ActiveProfiles` はコンテキストキャッシュのキーに入る。`@ActiveProfiles("test")` と `@ActiveProfiles({"test", "mysql"})` のテストが混ざると、それぞれ別のコンテキストが作られる。
- rieckpil.de（Philip Riecks）のコンテキストキャッシュの解説は、プロファイルを 1 つに揃え、モックの定義を標準化し、構成の「寄せ集め」を避けるよう勧めている。
- reflectoring.io（Tom Hombergs）は専用の `test` プロファイルは良いが「`local` など別の環境のプロファイルをテストで再利用しない」よう勧めている。一方で spring-petclinic は DB の種類のプロファイル（`mysql`、`postgres`）をテストで有効にして本体の設定を使い回しており、ここは流儀が分かれる。
- Spring チームが「テストにプロファイルを使うな」と述べた一次資料は見つからなかった。公式ドキュメントは `@ActiveProfiles`・`@TestPropertySource`・`properties` 属性を中立的な選択肢として並べている。

### プロパティの上書き手段と優先順位

| 手段 | 向く用途 |
| --- | --- |
| `application-test.yml` | 全テスト共通の差分 |
| `@SpringBootTest(properties = "...")`（スライスのアノテーションにもある） | そのテストクラスだけの 1〜2 キー |
| `@TestPropertySource(properties / locations)` | 同上。ファイル単位で足したいとき |
| `@DynamicPropertySource`（static メソッド） | 実行時にしか分からない値（コンテナのポートなど） |
| `DynamicPropertyRegistrar` の Bean（Framework 6.2 から） | 同上。他の Bean（コンテナ Bean など）を注入して値を作りたいとき |
| `@ServiceConnection` | Testcontainers の DB・ブローカーなどの接続情報 |

優先順位について、Spring Framework のリファレンスは「動的プロパティは `@TestPropertySource`・OS の環境変数・Java システムプロパティ・`@PropertySource` より優先される」「インラインのプロパティはファイルから読んだプロパティより優先される」と書いている。Spring Boot の `SpringBootTestContextBootstrapper` は `@SpringBootTest(properties)` を `@TestPropertySource` のインラインプロパティより低い位置に入れる。まとめると TL;DR の順になる。

Spring Boot の「Externalized Configuration」の一覧は `@DynamicPropertySource` より `@TestPropertySource` を上に書いており、Framework のリファレンスと食い違っている。動的プロパティが勝つという Framework 側の記述と実装を信じてよい。

### @ServiceConnection と @DynamicPropertySource

- Spring Boot のリファレンスは `@ServiceConnection` を主な方法として説明し、`@DynamicPropertySource` を「少し冗長だがより柔軟な代替」と位置づけている。`@ServiceConnection` が作る接続情報は接続関連のプロパティより優先される。
- コンテナは JUnit 拡張の static `@Container` ではなく Spring の Bean として定義するのが現在の公式の推奨である。JUnit 拡張はテストクラス終了時にコンテナを止めるが、キャッシュされたコンテキストは残るためである。
- OSS では `@ServiceConnection` を使うのは Spring チームのサンプル（petclinic、Modulith）だけで、大規模アプリは `@DynamicPropertySource`（thingsboard 14、conductor 13、halo 3）か独自の `ContextCustomizerFactory`（JHipster）だった。新規なら `@ServiceConnection` でよいが、既存コードの多数派はまだ `@DynamicPropertySource` である。

## 指針

### 1. テスト用の差分は application-test.yml に書く

```text
src/
  main/resources/
    application.yml          # 本体
  test/resources/
    application-test.yml     # テスト用の差分だけ
```

```yaml
# application-test.yml
spring:
  cloud:
    config:
      enabled: false
app:
  scheduler:
    enabled: false
```

### 2. 構成は 1 つのメタアノテーションに集約する

```java
@Target(ElementType.TYPE)
@Retention(RetentionPolicy.RUNTIME)
@SpringBootTest
@ActiveProfiles("test")
@Import(TestcontainersConfiguration.class)
public @interface ApplicationTest {
}
```

```java
@TestConfiguration(proxyBeanMethods = false)
public class TestcontainersConfiguration {

    @Bean
    @ServiceConnection
    PostgreSQLContainer postgres() {
        return new PostgreSQLContainer("postgres:17");
    }

    @Bean
    DynamicPropertyRegistrar mockApiProperties(MockApiServer server) {
        // 接続情報以外の値をコンテナや Bean から渡したいときだけ使う
        return registry -> registry.add("payment.base-url", server::getUrl);
    }
}
```

- プロファイル・コンテナ・共通モックを `@ApplicationTest` に寄せると、全テストで同じキャッシュキーになりアプリの起動が 1 回で済む。JHipster の `@IntegrationTest` や thingsboard の `@DaoSqlTest` も同じ考え方である。
- `@DynamicPropertySource` を基底クラスに置き、サブクラスごとに値が変わる場合は、公式は `@DirtiesContext` を併用するよう書いている。値がクラスごとに変わらない設計にするほうがよい。

### 3. 個別の上書きは少数にとどめる

```java
@ApplicationTest
@TestPropertySource(properties = "app.feature.new-checkout=true")
class NewCheckoutTests {
}
```

- これで別コンテキストが 1 つ増える。同じ上書きをするテストはまとめ、上書きの組み合わせを増やさない。
- thingsboard は `@TestPropertySource(properties = ...)` を 99 箇所で使い、`@DirtiesContext` も 12 箇所ある。上書きが散らばるとキャッシュが細切れになる例である。
- どのくらいコンテキストが作られているかは、ロガー `org.springframework.test.context.cache` を DEBUG にすると統計が出る。

### 4. スライステストでも同じ考え方を使う

- Boot 4 ではスライスごとにモジュールが分かれた（`@WebMvcTest` は `spring-boot-webmvc-test`、パッケージは `org.springframework.boot.webmvc.test.autoconfigure`）。テスト用スターター（`spring-boot-starter-webmvc-test` など）を入れる。
- スライスは `@Configuration` をスキャンしないので、必要な設定は `@Import` する。オートコンフィグを足すときは `@Import` ではなく `@ImportAutoConfiguration` を使う。
- OSS ではスライスの利用は少なく（大規模アプリ 5 つでは `@WebMvcTest` / `@DataJpaTest` がほぼゼロ）、`@SpringBootTest` か `@ContextConfiguration` で手組みした部分コンテキストが主流だった。

## まとめ

テスト用の設定は「本体の設定 ＋ `test` プロファイルの差分 ＋ コンテナの接続情報」を 1 つのメタアノテーションにまとめ、全テストで同じ構成を使う。個別の上書きやモックは別コンテキストを生むコストとして扱う。

## 参考（参照日: 2026-12-08。Spring Boot 4.2.0 / Spring Framework 7.1.0 のドキュメントソースで確認）

- [Spring Boot Reference — Externalized Configuration（Profile Specific Files）](https://docs.spring.io/spring-boot/reference/features/external-config.html)
- [Spring Boot Reference — Testcontainers](https://docs.spring.io/spring-boot/reference/testing/testcontainers.html)
- [Spring Boot Reference — Testing Spring Boot Applications](https://docs.spring.io/spring-boot/reference/testing/spring-boot-applications.html)
- [Spring Boot Reference — Test Modules](https://docs.spring.io/spring-boot/reference/testing/test-modules.html)
- [Spring Framework Reference — Context Configuration with Dynamic Property Sources](https://docs.spring.io/spring-framework/reference/testing/testcontext-framework/ctx-management/dynamic-property-sources.html)
- [Spring Framework Reference — Context Configuration with Test Property Sources](https://docs.spring.io/spring-framework/reference/testing/testcontext-framework/ctx-management/property-sources.html)
- [Spring Framework Reference — Context Configuration with Environment Profiles](https://docs.spring.io/spring-framework/reference/testing/testcontext-framework/ctx-management/env-profiles.html)
- [Spring Framework Reference — Context Caching](https://docs.spring.io/spring-framework/reference/testing/testcontext-framework/ctx-management/caching.html)
- [Spring Boot 4.0 Migration Guide](https://github.com/spring-projects/spring-boot/wiki/Spring-Boot-4.0-Migration-Guide)
- [rieckpil.de — Spring Boot Test Context Caching: The Complete Guide](https://rieckpil.de/spring-boot-test-context-caching-the-complete-guide/)
- [reflectoring.io — One-Stop Guide to Profiles with Spring Boot](https://reflectoring.io/spring-boot-profiles/)
- OSS 実態の集計対象: [spring-petclinic](https://github.com/spring-projects/spring-petclinic)、[spring-petclinic-microservices](https://github.com/spring-petclinic/spring-petclinic-microservices)、[start.spring.io](https://github.com/spring-io/start.spring.io)、[jhipster-sample-app](https://github.com/jhipster/jhipster-sample-app)、[halo](https://github.com/halo-dev/halo)、[thingsboard](https://github.com/thingsboard/thingsboard)、[apollo](https://github.com/apolloconfig/apollo)、[conductor](https://github.com/conductor-oss/conductor)
