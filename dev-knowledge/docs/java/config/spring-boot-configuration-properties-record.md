---
title: Spring 設定は @ConfigurationProperties の record にまとめる
sidebar_label: "@ConfigurationProperties"
tags: [java, spring-boot, configuration, configuration-properties, validation]
---

## TL;DR

- 自分のコンポーネント用に設定キーを複数定義するなら `@ConfigurationProperties` にまとめる。Spring Boot 公式リファレンスがそう推奨しており、`@Value` は単発の値か SpEL が要るときに限る。
- Boot 4 での定石の形は「record ＋ コンストラクタバインド ＋ `@Validated` ＋ `@DefaultValue`」。コンストラクタが 1 つなら `@ConstructorBinding` は要らない。
- 登録はアプリ本体ならメインクラスの `@ConfigurationPropertiesScan`、条件付きで有効にしたい・ライブラリ的なコードなら `@EnableConfigurationProperties`。コンストラクタバインドの型は `@Component` や `@Bean` では作れない。
- `spring-boot-configuration-processor` を入れて IDE 補完用のメタデータを生成する。record の各項目の説明はクラスの Javadoc の `@param` に書く。
- OSS の実態では、大規模アプリの既存コードはまだ JavaBean（setter）型が多数派で `@Value` が大量に残る例もある。record は公式サンプル・新規コード・最近のガイドが推す形である。

## 背景・射程

- 対象: Spring Boot 4.2.0 / Spring Framework 7.1.0（2026-12-08 時点の最新）。3.x でもほぼ同じだが、4.1・4.2 での変更点は本文で明記する。
- 扱うのは「アプリが自分で定義する設定キー」の受け取り方。プロファイルや `application.yml` の分け方は [プロファイルと application.yml の分け方](./spring-boot-profiles-and-application-yaml.md)、テストでの上書きは [テスト用のプロパティとプロファイル](../testing/spring-boot-test-properties-and-profiles.md) を参照。

## 判断軸・比較

### @Value と @ConfigurationProperties

公式リファレンスの比較表は次のとおり。

| 機能 | `@ConfigurationProperties` | `@Value` |
| --- | --- | --- |
| 緩いバインド（relaxed binding） | あり | 限定的 |
| メタデータ（IDE 補完） | あり | なし |
| SpEL 評価 | なし | あり |

その上で公式は「自分のコンポーネント用に設定キーの集合を定義するなら、`@ConfigurationProperties` を付けた POJO にまとめることを推奨する」と書いている。型安全で、キーの一覧が 1 クラスで見え、検証とデフォルト値も同じ場所に置ける。

`@Value` を使う場合でもキーは kebab-case（`${demo.item-price}`）で書く。こう書くと `demo.itemPrice` や環境変数 `DEMO_ITEMPRICE` にもマッチするが、逆に `${demo.itemPrice}` と書くと `demo.item-price` にはマッチしない。

### record かクラス（setter）か

| 観点 | record（コンストラクタバインド） | JavaBean（setter） |
| --- | --- | --- |
| 不変性 | 不変。起動後に書き換えられない | setter が公開されるので書き換え可能 |
| デフォルト値 | `@DefaultValue` | フィールド初期化子 |
| ネスト | ネストした record もコンストラクタでバインドされる | getter で返すインスタンスを用意する |
| 生成方法の制約 | `@ConfigurationPropertiesScan` か `@EnableConfigurationProperties` で登録する必要がある | `@Component` や `@Bean` でも可 |
| 向く場面 | 新規コード全般 | 既存コード、`@Bean` メソッドでサードパーティ型にバインドする場合 |

JetBrains の IntelliJ IDEA ブログ（Spring Boot Configuration Management Best Practices）も「ほとんどのアプリ設定では Java の record が望ましい」とし、散らばった `@Value` は「プロパティ名の発見・検証・リファクタを難しくする」と書いている。

### OSS の実態（2026-12 時点、shallow clone して grep で集計）

| リポジトリ | Boot | `@ConfigurationProperties` | うち record | `@Value` |
| --- | --- | --- | --- | --- |
| spring-petclinic-microservices | 4.2.0 | 1 | 1 | 0 |
| spring-modulith examples | 4.2.0 | 1 | 1 | 0 |
| halo | 4.2.0 | 2 | 0 | 0 |
| apollo | 4.1.1 | 10 | 0 | 14 |
| conductor | 4.1.1 | 58 | 0 | 30 |
| thingsboard | 4.1.3 | 29 | 0 | 983 |

- 大規模アプリ 5 つ（halo / thingsboard / apollo / conductor / shenyu）の合計で setter 型は約 108 クラス、record は 3 クラスだった。歴史の長いコードベースは移行していない。
- 登録方法は `@EnableConfigurationProperties` が 7 リポジトリ、`@ConfigurationPropertiesScan` は 2 リポジトリだけだった。ただし前者の多くはライブラリ的なモジュールや条件付き有効化で使われている。
- thingsboard は 2,800 行の設定ファイルに `${ENV:default}` 形式のプレースホルダを 1,000 個以上持ち、それを `@Value` で受けている。キーの所在を追うのが難しくなる典型例である。

つまり「record ＋ `@ConfigurationProperties`」は公式と新規コードの主流であり、既存の大規模コードの主流ではない。新しく書くなら record を選んでよい。

## 指針

### 1. 定石の形

```java
/**
 * 外部サービス呼び出しの設定。
 *
 * @param endpoint 呼び出し先の URL
 * @param timeout 読み取りタイムアウト
 * @param maxPayload 送信できる最大サイズ
 * @param security 認証設定
 */
@ConfigurationProperties("my.service")
@Validated
public record MyServiceProperties(
        @NotNull URI endpoint,
        @DefaultValue("30s") Duration timeout,
        @DefaultValue("10MB") DataSize maxPayload,
        @DefaultValue @Valid Security security) {

    public record Security(
            String username,
            String password,
            @DefaultValue("USER") List<String> roles) {
    }
}
```

```yaml
my:
  service:
    endpoint: "https://api.example.com"
    timeout: 5s
    security:
      username: app
```

- `Duration` は `10s` のような表記・ISO-8601・数値（既定はミリ秒、`@DurationUnit` で変更）を受け付ける。`DataSize` は `10MB` や数値（既定はバイト）。
- ネストした型はプロパティが 1 つも無いと `null` になる。常にインスタンスが欲しければ空の `@DefaultValue` を付ける。4.1 からは YAML の `security: {}` のような空の値でも、デフォルト値の入ったインスタンスが作られる。
- 4.2 から `@DefaultValue` の中でプロパティプレースホルダが解決されるようになった。
- `@DefaultValue` の値は `Environment` には入らない。同じキーを `@Value` や `@ConditionalOnProperty` で読む箇所があれば、そちらにも別途デフォルトが要る。
- 検証には `spring-boot-starter-validation` などで Bean Validation の実装をクラスパスに置く。ネストした型まで検証するにはフィールドに `@Valid` を付ける。
- 公式は `Optional` をプロパティの型に使うことを推奨していない（4.1 で値なしの `Optional` は `null` ではなく `Optional.empty()` になったが、推奨ではない点は変わらない）。
- 公式は `@ConfigurationProperties` の型が他の Bean を注入しないことも推奨している。環境から値を受け取るだけの入れ物に保つ。

### 2. 登録方法

```java
@SpringBootApplication
@ConfigurationPropertiesScan
public class MyApplication {
    public static void main(String[] args) {
        SpringApplication.run(MyApplication.class, args);
    }
}
```

- アプリ本体はメインクラスに `@ConfigurationPropertiesScan` を付けるのが公式の典型例である。
- 自作のオートコンフィグや、条件付き（`@ConditionalOn...` / `@Profile`）で有効にしたい型は、その `@Configuration` に `@EnableConfigurationProperties(MyServiceProperties.class)` を付ける。
- サードパーティのクラスに値をバインドしたいときは、`@Bean` メソッドに `@ConfigurationProperties("prefix")` を付ける。この場合は setter 型になる。

### 3. メタデータ生成

```xml
<plugin>
    <groupId>org.apache.maven.plugins</groupId>
    <artifactId>maven-compiler-plugin</artifactId>
    <configuration>
        <annotationProcessorPaths>
            <path>
                <groupId>org.springframework.boot</groupId>
                <artifactId>spring-boot-configuration-processor</artifactId>
            </path>
        </annotationProcessorPaths>
    </configuration>
</plugin>
```

```groovy
dependencies {
    annotationProcessor "org.springframework.boot:spring-boot-configuration-processor"
}
```

- Lombok を併用するなら Lombok のプロセッサを先に並べる。
- 4.0 から、別モジュールにあるネスト型や基底型にも完全なメタデータを出せる `@ConfigurationPropertiesSource` が加わった。

### 4. 環境変数との対応

- キーは小文字 kebab-case で書くのが公式推奨である。`prefix` 属性も kebab-case でなければならない。
- 環境変数名は「`.` を `_` に置き換え、`-` を取り除き、大文字にする」。`my.service.max-payload` は `MY_SERVICE_MAXPAYLOAD` になる。
- リストの添字は `_` で挟む。`my.service[0].other` は `MY_SERVICE_0_OTHER` になる。
- 環境変数からバインドした Map のキーは常に小文字化される。

## 参考（参照日: 2026-12-08。Spring Boot 4.2.0 / Spring Framework 7.1.0 のドキュメントソースで確認）

- [Spring Boot Reference — Externalized Configuration（@ConfigurationProperties vs. @Value、Constructor Binding、Relaxed Binding）](https://docs.spring.io/spring-boot/reference/features/external-config.html)
- [Spring Boot — Configuration Metadata: Generating Your Own Metadata by Using the Annotation Processor](https://docs.spring.io/spring-boot/specification/configuration-metadata/annotation-processor.html)
- [Spring Boot 4.0 Release Notes](https://github.com/spring-projects/spring-boot/wiki/Spring-Boot-4.0-Release-Notes)
- [Spring Boot 4.1 Release Notes](https://github.com/spring-projects/spring-boot/wiki/Spring-Boot-4.1-Release-Notes)
- [Spring Boot 4.2 Release Notes](https://github.com/spring-projects/spring-boot/wiki/Spring-Boot-4.2-Release-Notes)
- [JetBrains IntelliJ IDEA Blog — Spring Boot Configuration Management Best Practices](https://blog.jetbrains.com/idea/2026/08/spring-boot-configuration-management-best-practices/)
- OSS 実態の集計対象: [spring-petclinic-microservices](https://github.com/spring-petclinic/spring-petclinic-microservices)、[spring-modulith](https://github.com/spring-projects/spring-modulith)、[halo](https://github.com/halo-dev/halo)、[thingsboard](https://github.com/thingsboard/thingsboard)、[apollo](https://github.com/apolloconfig/apollo)、[conductor](https://github.com/conductor-oss/conductor)、[shenyu](https://github.com/apache/shenyu)
