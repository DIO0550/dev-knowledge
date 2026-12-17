---
title: Spring Boot 4 のテストで Bean を差し替えるには @TestConfiguration で足し @MockitoBean は共通のメタアノテーションにまとめる
tags: [java, spring-boot, testing, mockito, context-cache]
---

## TL;DR

- テスト用の Bean を「足す」なら `@TestConfiguration`。ネストした `@Configuration` はアプリ本体の設定を「置き換えて」しまう。トップレベルの `@TestConfiguration` はスキャンされないので `@Import` で取り込む。
- Spring Boot 4 で `@MockBean` / `@SpyBean` は削除された。後継の `@MockitoBean` / `@MockitoSpyBean` は「テストクラスのフィールドかクラス」に付けるもので、`@Configuration` の中には書けない。
- 共通のモックはクラスレベルの `@MockitoBean(types = ...)` をメタアノテーションにまとめて共有する。公式の移行ガイドがこの形を示している。
- モックの有無・フィールド名はコンテキストキャッシュのキーに入る。クラスごとにばらばらにモックすると、その数だけアプリが起動し直す。
- 時計（`Clock`）や外部 API のクライアントのように「固定の偽物を常に使えばよいもの」は、モックではなく `@TestConfiguration` の `@Bean` で本物の代替を入れる。

## 背景・射程

- 対象: Spring Boot 4.2.0 / Spring Framework 7.1.0 / JUnit Jupiter 6（2026-12-08 時点）。
- テスト用のプロパティ・プロファイル・Testcontainers の接続設定は [テスト用のプロパティとプロファイル](./spring-boot-test-properties-and-profiles.md) で扱う。コンテキストキャッシュを全体で効かせる工夫は [Java の E2E を CI で速く安定させる](./java-e2e-ci-speed-and-flaky-tests.md) も参照。
- そもそもサービスクラスのテストで Spring を起動しない選択肢は [サービスクラスを古典派スタイルで速くテストする](./spring-boot-classicist-fast-service-test.md) を参照。

## 判断軸・比較

### テスト用の設定クラスの置き方

| 書き方 | 効果 | 使いどころ |
| --- | --- | --- |
| テストクラス内の static な `@TestConfiguration` | アプリ本体の設定に「追加」される。自動で検出される | そのテストクラスだけで使う Bean |
| トップレベルの `@TestConfiguration` ＋ `@Import` | スキャンから除外され、`@Import` したテストでだけ有効になる | 複数のテストで共有する Bean（コンテナ、固定 `Clock` など） |
| テストクラス内の static な `@Configuration` | アプリ本体の設定（`@SpringBootApplication`）の代わりに使われる | 意図的に最小のコンテキストを組むとき |

公式リファレンスは「ネストした `@Configuration` クラスはアプリの主設定の代わりに使われるが、ネストした `@TestConfiguration` クラスは主設定に加えて使われる」と明記している。

処理順にも決まりがある。`@Import` した `@TestConfiguration` はネストした `@TestConfiguration` より先に、またコンポーネントスキャンで見つかった設定より先に処理される。Bean の上書きに頼る構成ではこの順番が効く。

`@ComponentScan` を `@SpringBootApplication` に足したり直接書いたりすると、トップレベルの `@TestConfiguration` を除外する `TypeExcludeFilter` が外れ、テスト用設定が本番のスキャンに紛れ込む。

### Spring Framework 7.1（Boot 4.2）での変更

7.1 から、ネストした `@Configuration` などの既定の設定が、スーパークラスや外側のクラス（`@Nested` の外側）からも検出されるようになった。以前は黙って無視されていたので、4.2 に上げると「予期しない Bean が入る、あるいは起動に失敗する」ことがある。7.0.6 以降は無視されるときに警告ログが出る。公式の対処は「`@Configuration` を外す」「`@ContextConfiguration` を明示する」「トップレベルのクラスに移す」のいずれかである。

### Bean の差し替え手段

| 手段 | 何が入るか | 置ける場所 |
| --- | --- | --- |
| `@MockitoBean` | Mockito のモック（既存の Bean を置き換え、無ければ作る） | テストクラス・スーパークラス・`@Nested` の外側クラスのフィールド、クラスレベル（`types` 属性）。7.1 からコンストラクタ引数にも置ける |
| `@MockitoSpyBean` | 既存の Bean を包むスパイ（候補がちょうど 1 つ必要） | 同上 |
| `@TestBean` | static ファクトリメソッドが返すオブジェクト（Mockito 不要） | テストクラスのフィールド |
| `@TestConfiguration` の `@Bean` | 自分で書いた代替実装 | 設定クラス |

Boot 4.0 の移行ガイドは「Spring Boot の `@MockBean` と `@SpyBean` は削除され、`@MockitoBean` と `@MockitoSpyBean` に置き換わった」「新しいアノテーションはテストクラスのフィールドには使えるが、`@Configuration` クラスでは使えない」と書いている。Boot 3 までによくあった「共有の `@TestConfiguration` に `@MockBean` フィールドを並べる」書き方は、そのままでは移行できない。

OSS（2026-12 時点で Boot 4 系の 9 リポジトリ）では `@MockBean` の使用はゼロで、thingsboard は `@MockitoBean` を 245 箇所、`@MockitoSpyBean` を 105 箇所で使っていた。Boot 4 では選択の余地なく `@MockitoBean` が主流である。

### コンテキストキャッシュへの影響

Spring Framework のリファレンスは、キャッシュのキーに「`@DynamicPropertySource` メソッド、Bean の上書き（`@TestBean`、`@MockitoBean`、`@MockitoSpyBean` など）」が含まれると明記している。さらに「フィールド名を含む修飾子も、別のコンテキストを作るかどうかの判定に使われる。フィールド名は一貫させること」と警告している。

つまり次の 2 クラスは、モックする型が同じでも別のコンテキストになる。

```java
@SpringBootTest
class ATests {
    @MockitoBean PaymentClient paymentClient;
}

@SpringBootTest
class BTests {
    @MockitoBean PaymentClient client; // フィールド名が違うので別キャッシュ
}
```

## 指針

### 1. 共通のモックはメタアノテーションにまとめる

移行ガイドが示す形で、クラスレベルの `@MockitoBean(types = ...)` を合成アノテーションにする。

```java
@Target(ElementType.TYPE)
@Retention(RetentionPolicy.RUNTIME)
@SpringBootTest
@MockitoBean(types = {PaymentClient.class, MailSender.class})
public @interface ApplicationTest {
}
```

```java
@ApplicationTest
class OrderServiceTests {

    @Autowired PaymentClient paymentClient; // ここにはモックが注入される
    @Autowired OrderService orderService;

    @Test
    void placesOrder() {
        given(paymentClient.charge(any())).willReturn(ChargeResult.ok());
        // ...
    }
}
```

- 全テストで同じ型をモックするので、コンテキストは 1 つで済む。モックはテストメソッドごとにリセットされる（`reset` の既定は `MockReset.AFTER`）。
- JHipster の生成アプリも `@IntegrationTest` というメタアノテーションに `@SpringBootTest` などの構成を集約し、全統合テストで共有している。

### 2. 固定の偽物は @TestConfiguration で入れる

```java
@TestConfiguration(proxyBeanMethods = false)
public class FixedClockConfiguration {

    @Bean
    @Primary
    Clock fixedClock() {
        return Clock.fixed(Instant.parse("2026-01-01T00:00:00Z"), ZoneOffset.UTC);
    }
}
```

```java
@ApplicationTest
@Import(FixedClockConfiguration.class)
class ExpirationTests {
}
```

- 毎回同じ振る舞いでよいもの（時計、乱数、外部 API の固定応答クライアント）は、モックのスタブを各テストに書くより代替実装のほうが読みやすく、キャッシュのキーも安定する。
- `@Import` もキャッシュのキーに入る。共有するなら `@ApplicationTest` のほうに `@Import` を含めておく。

期限の判定では、同じ瞬間でも UTC と日本時間で日付が異なることがある。[Clock.fixed で午前 0 時の前後を試す例](../core/clock-business-date-boundary.md)では、Spring を起動せずにこの境界を確認する。

### 3. 個別のテストで足すモックは最小限にする

- テスト固有の `@MockitoBean` を 1 つ足すたびに新しいコンテキストが作られる。どうしても必要な場合に限り、フィールド名を揃える。
- 失敗系を再現したいだけなら、共通メタアノテーションでモック済みの Bean のスタブを変えれば足りることが多い。
- `@DirtiesContext` はキャッシュを捨てて作り直すので最後の手段にする。OSS では Spring チームのサンプルには無く、大規模アプリ（halo 17、thingsboard 12）で使われていた。

### 4. モックを使わず本物の Bean で済むならそうする

`@MockitoBean` は Spring コンテキストを使うテストで、外部境界（決済・メール・外部 API）を切るためのものと考える。ドメインロジックの協調相手まで全部モックするなら、Spring を起動せずに単体テストしたほうが速い。

## 参考（参照日: 2026-12-08。Spring Boot 4.2.0 / Spring Framework 7.1.0 のドキュメントソースで確認）

- [Spring Boot Reference — Testing Spring Boot Applications（Detecting Test Configuration、Excluding Test Configuration）](https://docs.spring.io/spring-boot/reference/testing/spring-boot-applications.html)
- [Spring Boot 4.0 Migration Guide（@MockBean and @SpyBean Removal）](https://github.com/spring-projects/spring-boot/wiki/Spring-Boot-4.0-Migration-Guide)
- [Spring Framework Reference — @MockitoBean and @MockitoSpyBean](https://docs.spring.io/spring-framework/reference/testing/annotations/integration-spring/annotation-mockitobean.html)
- [Spring Framework Reference — @TestBean](https://docs.spring.io/spring-framework/reference/testing/annotations/integration-spring/annotation-testbean.html)
- [Spring Framework Reference — Context Caching](https://docs.spring.io/spring-framework/reference/testing/testcontext-framework/ctx-management/caching.html)
- [Spring Framework 7.1 Release Notes](https://github.com/spring-projects/spring-framework/wiki/Spring-Framework-7.1-Release-Notes)
- [rieckpil.de — Spring Boot Test Context Caching: The Complete Guide](https://rieckpil.de/spring-boot-test-context-caching-the-complete-guide/)
- OSS 実態の集計対象: [jhipster-sample-app](https://github.com/jhipster/jhipster-sample-app)（`IntegrationTest.java`）、[thingsboard](https://github.com/thingsboard/thingsboard)、[halo](https://github.com/halo-dev/halo)
