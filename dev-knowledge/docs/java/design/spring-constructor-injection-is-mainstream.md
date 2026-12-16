---
title: Spring の DI は必須依存をコンストラクタインジェクションで受けるのが公式推奨かつ主流
sidebar_label: コンストラクタインジェクション
tags: [java, spring-boot, dependency-injection, lombok, kotlin, testing]
---

## TL;DR

- 今の Spring の主流はコンストラクタインジェクションである。Spring Framework リファレンスは「Spring チームは一般にコンストラクタインジェクションを推奨する」と書き、Spring Boot リファレンスも同じ推奨を載せている。
- コンストラクタが 1 つなら `@Autowired` は要らない（Spring Framework 4.3 から）。Java では `private final` フィールド ＋ コンストラクタ、Lombok を使うなら `@RequiredArgsConstructor`、Kotlin ならプライマリコンストラクタの `val` が定番の形である。
- セッターインジェクションは「クラス内で妥当な既定値を持てる任意の依存」に限る。フィールドインジェクションは本番コードでは非推奨で、公式が許容しているのはテストクラスだけである。
- 実在 OSS 8 件を数えると、Spring チームや新しめのプロジェクトはほぼ 100% コンストラクタ（Lombok 含む）だった。一方で古い教材系プロジェクトや大規模な長寿プロジェクトにはフィールドインジェクションが残っている。

## 背景・射程

- 対象: Spring Framework 7.1 / Spring Boot 4.2 のリファレンス（2026-12 時点の main ブランチのドキュメントソース）。推奨の文言自体は Framework 4.x 時代から変わっていない。
- Bean にするかどうか、テストで Spring を起動しない書き方は既存記事で扱ったので、本記事は「Bean にしたクラスへ依存をどう渡すか」に絞る。
  - [Spring のドメインオブジェクトは new するか Bean にするかを状態と外部依存の有無で決める](./domain-object-new-vs-spring-bean.md)
  - [Spring Boot の Bean 定義は自作クラスをスキャンに任せ @Configuration は機能ごとに小さく分けてメインクラスに設定を書かない](../config/spring-boot-configuration-class-placement.md)
  - [Spring Boot のサービスクラスを古典派スタイルで速くテストする](../testing/spring-boot-classicist-fast-service-test.md)

## 判断軸・比較

### 公式の立場

Spring Framework リファレンスの「Constructor-based or setter-based DI?」は次のように書いている。

> The Spring team generally advocates constructor injection, as it lets you implement application components as immutable objects and ensures that required dependencies are not `null`.

続けて、コンストラクタ注入したコンポーネントは常に初期化済みの状態で呼び出し側に渡ること、引数が多すぎるのは責務過多のコードの臭いであることを挙げている。セッター注入については「クラス内で妥当な既定値を割り当てられる任意の依存に主に限るべき」とし、利点は後から再設定・再注入できること（JMX MBean による管理など）だとしている。経験則は「必須の依存はコンストラクタ、任意の依存はセッターや設定メソッド」である。

Spring Boot リファレンスの「Spring Beans and Dependency Injection」も「依存の注入にはコンストラクタインジェクションを使うことを一般に推奨する」と書き、コンストラクタ注入ならフィールドを `final` にできる点を TIP で補足している。

フィールドインジェクションについては、テストの章（Dependency Injection of Test Fixtures）に次の注記がある。

> Although field injection is discouraged in production code, field injection is actually quite natural in test code.

テストクラスは自分で `new` しないので、依存を渡すための public コンストラクタやセッターが要らない、というのが理由である。

### 3 方式の比較

| 観点 | コンストラクタ | セッター | フィールド |
| --- | --- | --- | --- |
| 必須依存の保証 | 引数が揃わないと生成できない | 呼び忘れると `null` のまま | Spring 外で `new` すると `null` |
| `final`（不変） | できる | できない | できない |
| 依存の見えやすさ | シグネチャに出る | セッターに出る | クラス内部に隠れる |
| Spring なしのテスト | `new` で渡せる | セッターで渡せる | リフレクションかコンテナが要る |
| 依存の多さへの気づき | 引数が増えて目立つ | 目立ちにくい | 目立たない（行が増えるだけ） |
| 循環依存 | 起動時に `BeanCurrentlyInCreationException` | 解決できてしまう | 解決できてしまう（Boot 2.6 以降は既定で禁止） |
| 公式の位置付け | 推奨 | 任意の依存向け | 本番コードでは非推奨、テストでは自然 |

Oliver Drotbohm（Spring Data のリード）の 2013 年のブログ「Why field injection is evil」も同じ論点を挙げている。フィールド注入は不正な状態のインスタンスを作れてしまう、依存が公開インターフェースから見えない、テストにリフレクションが要る、`final` にできない、の 4 点である。コンストラクタが長くなる問題は「責務の分割を促すシグナルとして受け止めよ」とし、ボイラープレートは Lombok で減らせばよいと書いている。

### 循環依存はもう逃げ道にならない

- Framework リファレンスは、コンストラクタ注入どうしで A と B が互いを要求すると `BeanCurrentlyInCreationException` になると説明し、セッター注入なら循環を構成できるが推奨しないと書いている。
- Spring Boot 2.6 からは、注入方式にかかわらず Bean 間の循環参照が既定で禁止された（リリースノート「Circular References Prohibited by Default」）。依存の循環を断つことが強く推奨され、`spring.main.allow-circular-references=true` は 2.5 の挙動に戻すための逃げ道という位置付けである。
- つまり「循環依存を通すためにフィールド注入にする」は、今の Boot では既定で通らないうえに、設計の問題を隠すだけになる。どうしても遅延させたいときは、`@Lazy` の注入点（遅延解決プロキシ）か `ObjectProvider<T>` を使う。リファレンスは複雑な遅延解決には `ObjectProvider` を勧めている。

### 実在 OSS の実態

2026-12 時点の各リポジトリの既定ブランチを `git clone --depth 1` し、`src/main` 配下で `@Service` / `@Component` / `@Controller` / `@RestController` / `@Repository` が付いたクラスを数えた。依存を受け取る口を、フィールドへの `@Autowired` / `@Resource` / `@Inject`、Lombok の `@RequiredArgsConstructor` / `@AllArgsConstructor`、引数ありコンストラクタの 3 つに分類した（正規表現による概数で、依存を持たないクラスは除外）。

| リポジトリ | 性格 | コンストラクタ | Lombok | フィールド | 混在 |
| --- | --- | --- | --- | --- | --- |
| spring-projects/spring-petclinic | Spring 公式サンプル | 5 | 0 | 0 | 0 |
| spring-projects/spring-modulith | Spring 公式プロジェクト | 8 | 10 | 1 | 0 |
| jhipster/jhipster-sample-app | ジェネレータの出力 | 12 | 0 | 0 | 0 |
| halo-dev/halo | CMS（Boot 4 系） | 103 | 157 | 0 | 1 |
| elunez/eladmin | 管理画面基盤 | 5 | 52 | 2 | 0 |
| apache/shenyu | API ゲートウェイ | 103 | 0 | 15 | 2 |
| thingsboard/thingsboard | IoT 基盤（大規模・長寿） | 219 | 521 | 218 | 34 |
| macrozheng/mall | EC の学習用サンプル | 0 | 0 | 96 | 0 |

- Spring チームのコード、JHipster が生成するコード、Halo は実質すべてコンストラクタ注入である。
- Lombok を使うプロジェクト（Halo、eladmin、ThingsBoard）では `@RequiredArgsConstructor` が多数派で、形はコンストラクタ注入である。
- ThingsBoard は約 2 割がフィールド注入のまま残り、混在クラスもある。古いコードを書き換えずに新しいコードだけ Lombok に寄せた形跡である。
- mall は Boot 3.5 を使いながら、サービス実装がすべて `@Autowired` フィールドである。2018 年頃の書き方を保った教材で、ここを手本にすると古い流儀が再生産される。

## 指針

1. 必須の依存は `private final` フィールド ＋ コンストラクタで受ける。コンストラクタが 1 つなら `@Autowired` は付けない（Spring Framework 4.3 から不要）。

```java
@Service
public class OrderService {

    private final OrderRepository orderRepository;
    private final Clock clock;

    public OrderService(OrderRepository orderRepository, Clock clock) {
        this.orderRepository = orderRepository;
        this.clock = clock;
    }
}
```

2. Lombok を使うなら `@RequiredArgsConstructor` でよい。ただし `@Qualifier` や `@Value` をフィールドに付けても、既定では生成されるコンストラクタの引数にコピーされない（Lombok の既定コピー対象は主に nullability 系のアノテーション）。使うなら `lombok.config` に次を書くか、そのクラスだけコンストラクタを手書きする。IntelliJ IDEA にはこの漏れを検出するインスペクション（SpringQualifierCopyableLombok）がある。

```text
lombok.copyableAnnotations += org.springframework.beans.factory.annotation.Qualifier
lombok.copyableAnnotations += org.springframework.beans.factory.annotation.Value
```

3. Kotlin はプライマリコンストラクタに `val` で並べる。Spring Framework の Kotlin 章も「`val` の読み取り専用（可能なら非 null）プロパティでのコンストラクタ注入を優先する」と推奨し、フィールド注入が本当に必要なときだけ `@Autowired lateinit var` を使うとしている。

```kotlin
@Component
class OrderService(
    private val orderRepository: OrderRepository,
    private val clock: Clock,
)
```

4. 任意の依存は、既定値を持てるならセッター、Bean が無いこともあるなら `ObjectProvider<T>` か `Optional<T>` をコンストラクタ引数で受ける。
5. フィールド注入を使ってよいのはテストクラス（`@SpringBootTest` などの中の `@Autowired`）だけと決める。JUnit Jupiter ならテストクラスもコンストラクタ注入できる（Kotlin で `lateinit var` を避けたいときは `@TestConstructor(autowireMode = AutowireMode.ALL)`）。
6. コンストラクタ引数が増えて書くのがつらくなったら、注入方式を変えるのではなくクラスを分ける。Framework リファレンスも Drotbohm もこれを「責務過多の臭い」として扱っている。

## まとめ

「Spring は今コンストラクタインジェクションか」の答えは Yes である。公式は 10 年近く一貫してコンストラクタ注入を推し、4.3 の `@Autowired` 省略と Boot 2.6 の循環参照禁止でその流儀が既定の挙動にも反映された。フィールド注入は古いコードと教材に残っているだけで、新しく書く理由はテストクラス以外にない。

## 参考

- [Spring Framework Reference — Dependency Injection（Constructor-based or setter-based DI?、Circular dependencies）](https://docs.spring.io/spring-framework/reference/core/beans/dependencies/factory-collaborators.html)
- [Spring Framework Reference — Using @Autowired（単一コンストラクタなら @Autowired 不要）](https://docs.spring.io/spring-framework/reference/core/beans/annotation-config/autowired.html)
- [Spring Framework Reference — Using @Bean / @Lazy on injection points と ObjectProvider](https://docs.spring.io/spring-framework/reference/core/beans/classpath-scanning.html)
- [Spring Framework Reference — Dependency Injection of Test Fixtures（テストではフィールド注入が自然）](https://docs.spring.io/spring-framework/reference/testing/testcontext-framework/fixture-di.html)
- [Spring Framework Reference — Spring Projects in Kotlin（Favor constructor injection）](https://docs.spring.io/spring-framework/reference/languages/kotlin/spring-projects-in.html)
- [Spring Boot Reference — Spring Beans and Dependency Injection](https://docs.spring.io/spring-boot/reference/using/spring-beans-and-dependency-injection.html)
- [Spring Boot 2.6 Release Notes — Circular References Prohibited by Default](https://github.com/spring-projects/spring-boot/wiki/Spring-Boot-2.6-Release-Notes)
- [Core container refinements in Spring Framework 4.3（Juergen Hoeller, 2016）](https://spring.io/blog/2016/03/04/core-container-refinements-in-spring-framework-4-3)
- [Why field injection is evil（Oliver Drotbohm, 2013）](https://odrotbohm.github.io/2013/11/why-field-injection-is-evil)
- [Lombok — @RequiredArgsConstructor](https://projectlombok.org/features/Constructor)
- [IntelliJ IDEA Inspectopedia — SpringQualifierCopyableLombok](https://www.jetbrains.com/help/inspectopedia/SpringQualifierCopyableLombok.html)
