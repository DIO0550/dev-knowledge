---
title: Spring の Bean 定義はスキャン主体、@Configuration は機能別に分ける
sidebar_label: Bean 定義と @Configuration 分割
tags: [java, spring-boot, configuration, dependency-injection, project-structure]
---

## TL;DR

- メインクラス（`@SpringBootApplication`）はルートパッケージに置き、自作クラスはコンストラクタインジェクション ＋ コンポーネントスキャンで Bean にする。ここまでは公式リファレンスの推奨そのものである。
- `@Bean` メソッドは「自分で `new` できないもの（サードパーティの型、組み立てに設定値が要るもの）」に使い、`@Configuration` クラスは機能ごとに小さく分ける。
- メインクラスに `@EnableJpaAuditing` のような特定領域の設定や追加の `@ComponentScan` を書かない。テストスライス（`@WebMvcTest` など）に漏れて壊れる、と公式が警告している。
- `@Configuration(proxyBeanMethods = false)` にして、Bean 同士の依存は `@Bean` メソッドの引数で受け取る。Spring チームのコードはほぼこの形だが、他チームのアプリでは少数派である。
- `if` や `for` で Bean の登録数が変わるなら、Spring Framework 7 の `BeanRegistrar` を使う。1 つの `@Bean` メソッドで複数の Bean を登録しようとしない。

## 背景・射程

- 対象: Spring Boot 4.2.0 / Spring Framework 7.1.0（2026-12-08 時点の最新）。
- ドメインオブジェクトを `new` するか Bean にするかは [ドメインオブジェクトは new するか Bean にするか](../design/domain-object-new-vs-spring-bean.md) で扱った。本記事は Bean にすると決めたものを「どこで・どう定義するか」を扱う。

## 判断軸・比較

### 公式の推奨（Spring Boot Reference）

- Structuring Your Code: 「メインのアプリケーションクラスは、他のクラスより上のルートパッケージに置くことを一般に推奨する」。例示されているパッケージ構成は機能別（`customer/`、`order/`）で、ドメイン単位の構造を強制したいなら Spring Modulith を案内している。
- Configuration Classes: 「主な設定源は 1 つの `@Configuration` クラスにすることを一般に推奨する。通常は `main` メソッドを持つクラスがよい候補である」。同時に「すべての `@Configuration` を 1 クラスに置く必要はない。`@Import` か `@ComponentScan` で追加の設定クラスを取り込める」とも書いている。
- Spring Beans and Dependency Injection: 「依存の注入にはコンストラクタインジェクションを、Bean の発見には `@ComponentScan` を使うことを一般に推奨する」。

### スキャンか @Bean か

| 対象 | 定義方法 | 理由 |
| --- | --- | --- |
| 自作のサービス・リポジトリ・コントローラ | `@Component` 系 ＋ コンストラクタインジェクション | 公式推奨。定義と実装が 1 か所にまとまる |
| サードパーティの型（`Clock`、HTTP クライアント、`JsonMapper` のカスタマイズなど） | `@Configuration` の `@Bean` メソッド | クラスにアノテーションを付けられない |
| 設定値や条件で組み立てが変わるもの | `@Bean` ＋ `@ConditionalOn...` / `@Profile` | 条件をクラス単位でまとめられる |
| 登録する数や種類がループや分岐で決まるもの | `BeanRegistrar`（Framework 7） | `@Bean` は 1 メソッド 1 Bean |

### proxyBeanMethods = false

- 既定（`true`）では `@Configuration` クラスは CGLIB でサブクラス化され、`@Bean` メソッド同士の呼び出しがコンテナ経由になる（同じシングルトンが返る）。
- `false`（lite モード）ではこのプロキシが作られない。Spring Framework のリファレンスは、lite モードの `@Bean` メソッドは Bean 間の依存をメソッド呼び出しで表すべきではなく、「そうした呼び出しはすべてファクトリメソッドの引数で表現できる。副次的な利点として、実行時に CGLIB のサブクラス化が不要になり、オーバーヘッドとフットプリントが減る」と書いている。
- Spring Boot 自身のオートコンフィグ（`@AutoConfiguration`）は常に `proxyBeanMethods = false` であり、Boot のリファレンスのサンプルもすべて `@Configuration(proxyBeanMethods = false)` で書かれている。
- ただし公式は「常に `false` にせよ」とは書いていない。引数で依存を受け取る書き方を徹底するなら `false` で困ることはない、というのが実際の使われ方である。

### メインクラスに設定を書かない理由

テストスライスは、メインクラス（`@SpringBootApplication`）を設定の起点として読み込み、そこから一部の Bean だけを有効にする。公式の「User Configuration and Slicing」は次の問題を挙げている。

- メインクラスに `@EnableMongoAuditing` のような特定領域の設定があると、その領域と無関係なスライスでも有効化が試みられて失敗する。別の `@Configuration` に移すのが公式の解決策である。
- メインクラスに追加の `@ComponentScan` を書くと、`@DataJpaTest` が急にコンポーネントをスキャンし始めたように見える。`@ComponentScan` を直接書くと Boot のスライス用の除外フィルタ（`TypeExcludeFilter`）も外れる。
- テストスライスは `@Configuration` クラスをスキャンから除外する。`@WebMvcTest` で必要な設定（セキュリティ設定など）は、機能ごとに小さく分けた `@Configuration` を `@Import` で個別に取り込む。設定クラスが大きい 1 つにまとまっていると、この `@Import` ができない。

### OSS の実態（2026-12 時点、shallow clone して grep で集計）

| リポジトリ | Boot | `@Configuration` | `proxyBeanMethods = false` | 置き場所 |
| --- | --- | --- | --- | --- |
| spring-petclinic | 4.2.0 | 2 | 2 | 機能パッケージ（`system/`） |
| start.spring.io | 4.2.0 | 34 | 32 | 機能パッケージごと |
| jhipster-sample-app | 4.2.0 | 13 | 0 | `config/` パッケージに集約 |
| halo | 4.2.0 | 11 | 3 | 主に `config/` |
| apollo | 4.1.1 | 36 | 0 | 一部 `config/` |
| thingsboard | 4.1.3 | 41 | 1 | 一部 `config/` |
| conductor | 4.1.1 | 69 | 34 | 主に `config/` |

- `proxyBeanMethods = false` は Spring チームのコードとライブラリ的なモジュールではほぼ全面的に使われ、他チームのアプリコードでは少ない。
- 置き場所は「`config/` パッケージに集約」（JHipster の生成規約、大規模アプリ）と「機能パッケージの横に置く」（Spring チームのサンプル）に分かれる。公式の機能別パッケージ構成と、スライスで `@Import` しやすいことを考えると、機能の横に置くほうが公式寄りである。

## 指針

1. メインクラスはルートパッケージに置き、`@SpringBootApplication` と `@ConfigurationPropertiesScan` 程度にとどめる。`@Enable...`、`@EntityScan`、追加の `@ComponentScan` は別の `@Configuration` に移す。
2. 自作クラスはスキャン ＋ コンストラクタインジェクションで Bean にする。`@Bean` メソッドはサードパーティの型や条件付きの組み立てに使う。
3. `@Configuration` は機能ごとに分け、その機能のパッケージに置く（`order/OrderConfiguration.java` など）。スライステストで必要な分だけ `@Import` できる粒度にする。
4. `@Configuration(proxyBeanMethods = false)` にし、他の Bean はメソッド引数で受け取る。

```java
@Configuration(proxyBeanMethods = false)
class OrderConfiguration {

    @Bean
    Clock clock() {
        return Clock.systemDefaultZone();
    }

    @Bean
    PaymentClient paymentClient(RestClient.Builder builder, PaymentProperties properties) {
        // 他の Bean はメソッド呼び出しではなく引数で受け取る
        return new PaymentClient(builder.baseUrl(properties.baseUrl().toString()).build());
    }
}
```

5. 分岐やループで Bean を登録するなら `BeanRegistrar` を `@Import` する。AOT・ネイティブイメージにも対応している。

```java
@Configuration(proxyBeanMethods = false)
@Import(NotifierRegistrar.class)
class NotificationConfiguration {
}

class NotifierRegistrar implements BeanRegistrar {
    @Override
    public void register(BeanRegistry registry, Environment env) {
        registry.registerBean("emailNotifier", EmailNotifier.class);
        if (env.matchesProfiles("slack")) {
            registry.registerBean(SlackNotifier.class);
        }
    }
}
```

6. HTTP Service Client（`@HttpExchange` のインタフェース）は Framework 7 の `@ImportHttpServices` で登録し、URL は `spring.http.serviceclient.<group>.base-url` で設定する。公式は `@HttpExchange` に絶対 URL を直書きしないよう勧めている。

## 参考（参照日: 2026-12-08。Spring Boot 4.2.0 / Spring Framework 7.1.0 のドキュメントソースで確認）

- [Spring Boot Reference — Structuring Your Code](https://docs.spring.io/spring-boot/reference/using/structuring-your-code.html)
- [Spring Boot Reference — Configuration Classes](https://docs.spring.io/spring-boot/reference/using/configuration-classes.html)
- [Spring Boot Reference — Spring Beans and Dependency Injection](https://docs.spring.io/spring-boot/reference/using/spring-beans-and-dependency-injection.html)
- [Spring Boot Reference — Testing Spring Boot Applications（User Configuration and Slicing）](https://docs.spring.io/spring-boot/reference/testing/spring-boot-applications.html)
- [Spring Framework Reference — Basic Concepts: @Bean and @Configuration](https://docs.spring.io/spring-framework/reference/core/beans/java/basic-concepts.html)
- [Spring Framework Reference — Programmatic Bean Registration](https://docs.spring.io/spring-framework/reference/core/beans/java/programmatic-bean-registration.html)
- [Spring Boot Reference — REST Clients（HTTP Service Clients）](https://docs.spring.io/spring-boot/reference/io/rest-client.html)
- OSS 実態の集計対象: [spring-petclinic](https://github.com/spring-projects/spring-petclinic)、[start.spring.io](https://github.com/spring-io/start.spring.io)、[jhipster-sample-app](https://github.com/jhipster/jhipster-sample-app)、[halo](https://github.com/halo-dev/halo)、[apollo](https://github.com/apolloconfig/apollo)、[thingsboard](https://github.com/thingsboard/thingsboard)、[conductor](https://github.com/conductor-oss/conductor)
