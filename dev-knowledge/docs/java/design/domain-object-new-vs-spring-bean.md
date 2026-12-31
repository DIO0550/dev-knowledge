---
title: Spring のドメインオブジェクトは状態と外部依存で new か Bean かを決める
sidebar_label: ドメインは new か Bean か
tags: [java, spring-boot, ddd, parse-dont-validate, thread-safety, testing]
---

## TL;DR

- 今どきのドメイン型はデータだけの入れ物ではない。`ValidatedPlan` のように、生成時に不変条件を検証し、振る舞いも持つ不変の型だ。こうした型は値ごとに都度 `new`（またはファクトリメソッド）で作る。ロジックを持つかどうかは Bean にする理由にならない。
- Bean にするのは、判断に外部依存（リポジトリ・設定値・時刻・外部 API）が要る部分だけだ。それも状態を持たない協調者として作り、検証済みの型を返す側に回す。外部から読んだ値を引数で渡し、型の生成自体は純粋に保つのが第一候補になる。
- 決め手は「new か DI か」ではなく、そのオブジェクトが可変な状態を持つか、外部依存が要るかだ。リクエストごとの可変な作業データは Bean のフィールドに置かない。
- メモリ：小さなオブジェクトの `new` は TLAB のポインタを進めるだけの十数命令で、2 つの int を持つオブジェクトは 16〜24 バイト程度だ。すぐ死ぬオブジェクトは若い世代の GC でほぼコストなしに回収される。リクエストごとの `new` がメモリを食う心配はほぼ要らず、小さなオブジェクトをプールや singleton で使い回す方が逆効果になりうる。
- スレッド安全：singleton Bean は全リクエストスレッドで共有されるので、フィールドに利用者ごとの値を入れると別ユーザーに漏れる。不変オブジェクトと状態のないオブジェクトは共有しても安全だ。
- テスト：Bean にしてもコンストラクタ注入なら素の Java オブジェクトのままで、テストでは `new` するだけで Spring は起動しない。テストが重くなる原因は `@SpringBootTest` などでコンテキストを起動することであり、Bean であること自体ではない。
- Spring 公式も「細粒度のドメインオブジェクトは通常コンテナで管理しない」としている。Bean にするのはサービス・リポジトリ・ポリシーのような状態を持たない協調者だけにする。

## 背景・射程

- 対象：Spring Boot 3〜4 系（Spring Framework 6〜7 系）、JDK 21〜27 の HotSpot。
- ドメインを Spring や DB から独立させたいとき、ドメインのクラスをどう生成・保持するかで次の 3 つが気になる。
  - 都度 `new` すると、リクエスト（スレッド）ごとにオブジェクトが増えてメモリを食うのではないか。
  - 逆に Bean として注入すると singleton がスレッド間で共有され、情報が漏れるのではないか。
  - Bean にすると素の Java オブジェクトではなくなり、単体テストに Spring が要って遅くなるのではないか。

## 判断軸・比較

### 4 種類に分けて考える

| 種類 | 例 | ロジック | 作り方 |
| --- | --- | --- | --- |
| 検証済みの値型 | `Point`、`Money`、`ValidatedPlan` | 生成時の不変条件チェックと、値に閉じた計算・変換 | 都度 `new` かファクトリメソッド。Bean にしない |
| エンティティ・集約 | `Order`、`Plan` | 状態遷移と、それに伴う不変条件 | ファクトリやリポジトリが生成。Bean にしない |
| 外部依存が要る判断の協調者 | 重複チェック付きのファクトリ、税率を設定から読むポリシー | 外部から値を取ってきて、検証済みの型を返す | 状態を持たない singleton Bean |
| 利用ごとの可変な作業オブジェクト | 集計途中のバッファ、ビルダー | 一時的な組み立て | メソッド内で `new`。Bean のフィールドには置かない |

ロジックの大半は上の 2 行（値型とエンティティ）にあり、これらは都度 `new` する。Bean になるのは 3 行目だけで、そこにも可変なフィールドは置かない。

Spring のリファレンスは Bean にするものとして service・リポジトリ／DAO・コントローラ・インフラを挙げ、ドメインオブジェクトについては次のように書いている。

> Typically, one does not configure fine-grained domain objects in the container, because it is usually the responsibility of repositories and business logic to create and load domain objects.

### 検証とロジックを型に閉じ込める

- 境界で検証して、その結果を型で表す設計（Alexis King の「Parse, don't validate」）が主流になっている。検証済みであることを型名（`ValidatedPlan` など）で表し、その型の値が存在すること自体を「検証を通った証拠」にする。命名の系統は「境界を表す型の命名パターン全体マップ」にまとめてある。
- Khorikov の always-valid の考え方も同じで、ドメインのクラスはどの文脈でも不正な状態にならないよう自分を守るべきだとしている。
- Java では record のコンパクトコンストラクタで不変条件を検証できる（JEP 395）。失敗を例外ではなく値で返したいなら、静的ファクトリメソッド（スマートコンストラクタ）を入口にする。record の正準コンストラクタは record と同じ可視性になり隠せないので、コンストラクタは最後の防衛線として残す。生成経路を完全に絞りたいなら、private コンストラクタを持つ普通の final クラスにする。

```java
// 外部依存なしで完結する検証とロジックは型に入れる。都度 new してよい
public record ValidatedPlan(PlanName name, Period period, Money budget) {
    public ValidatedPlan {
        Objects.requireNonNull(name);
        if (budget.isNegative()) {
            throw new IllegalArgumentException("予算は 0 以上");
        }
    }

    // 入口をここに絞り、失敗を値で返すスマートコンストラクタ（Result は自作の型）
    // 外部から読んだ事実（nameTaken）は引数で受け取る
    public static Result<ValidatedPlan, PlanError> parse(PlanDraft draft, boolean nameTaken) {
        if (nameTaken) {
            return Result.err(PlanError.NAME_TAKEN);
        }
        if (!draft.period().fitsIn(Period.ofMonths(12))) {
            return Result.err(PlanError.PERIOD_TOO_LONG);
        }
        return Result.ok(new ValidatedPlan(draft.name(), draft.period(), draft.budget()));
    }

    public Money monthlyBudget() {
        return budget.divide(period.months());
    }
}
```

`ValidatedPlan` は検証も振る舞いも持つが、状態は不変で外部依存もない。リクエストごとに `new` しても、メモリとスレッド安全の両面で問題がない（後の節を参照）。テストも `ValidatedPlan.parse(draft, false)` を呼ぶだけで済む。

### 検証に外部依存が要るとき

「同じ名前のプランがすでにないか」のように、検証に DB などの外部の値が要る場合がある。Khorikov はこれを「ドメインモデルの完全性・純粋性・性能の 3 つは同時に満たせない」というトリレンマとして整理し、次の 3 案を挙げている。

| 案 | やり方 | 失うもの |
| --- | --- | --- |
| 外部 I/O を処理の両端に寄せる | 必要な値を先に全部読み、ドメインに引数で渡す | 性能（読む量が多いと現実的でない） |
| 外部依存をドメインに注入する | ドメインの型やドメインサービスがリポジトリを呼ぶ | 純粋性（テストにモックが要る） |
| 判断をドメインとアプリケーション層に分ける | 重複チェックはアプリケーションサービスで行い、残りをドメインに任せる | 完全性（ルールが 2 か所に分かれる） |

Khorikov は、ルールが分かれるのは外部依存との通信と混ざるよりましだとして、純粋性を優先する（1 案か 3 案）ことを勧めている。Spring に当てはめると次の形になる。

```java
// 外部の値を読むのは Bean（状態を持たないので共有して安全）
@Service
public class CreatePlanService {
    private final PlanRepository plans;

    public CreatePlanService(PlanRepository plans) {
        this.plans = plans;
    }

    public Result<PlanId, PlanError> create(PlanDraft draft) {
        boolean nameTaken = plans.existsByName(draft.name());          // 外部の値を取る
        return ValidatedPlan.parse(draft, nameTaken)                    // 判断は純粋な型の中で
            .map(plan -> plans.save(Plan.from(plan)));
    }
}
```

`parse` が `nameTaken` を引数で受け取るので、型の側は相変わらず `new` で作れて素の JUnit でテストできる。外部依存を持つのは Bean の側だけで、その Bean も状態を持たない。

### メモリ：都度 new のコスト

- 割り当て：各スレッドは TLAB（スレッド専用の割り当て領域）を持ち、通常の割り当ては「TLAB のカーソルにサイズを足す」だけで済む。ロックも GC も関わらない（Shipilëv「JVM Anatomy Quark #4」）。Goetz は 2005 年の時点で、`new Object()` の通常経路は約 10 命令で C の malloc（60〜100 命令）より速いと書いている。
- サイズ：64bit HotSpot のオブジェクトヘッダは 12 バイト（圧縮クラスポインタあり）なので、int 2 つの `Point` は 8 バイト境界に揃えて 24 バイトになる（JOL での実測ではなく計算値）。Compact Object Headers（JDK 25 で製品機能、JDK 27 で既定有効）なら 16 バイトになる。
- 回収：Oracle の GC チューニングガイドは「大半のオブジェクトは若くして死ぬ」とし、若い世代の GC コストは第一近似で生きているオブジェクトの数に比例すると説明している。リクエスト内で使い捨てたオブジェクトは死んでいるので、回収のコストにほぼ効かない。G1・Parallel は世代別で、ZGC も JDK 23 で世代別モードが既定になった。
- 割り当て自体が消えることもある：C2 のエスケープ解析は既定で有効で、メソッドの外に出ないオブジェクトはスカラー置換されてヒープに確保されない。ただしインライン化が前提で、分岐の両側で作って合流後に使うと効かないなど制約がある（Quark #18）。効けば得をするおまけと考えればよい。
- 問題になるのは、ホットループで秒間 GB 単位の割り当てが起きる場合や、old 世代に昇格してから死ぬ長寿命オブジェクトの場合だ。リクエストごとに数個の小さな値オブジェクトを作る程度では該当しない。
- プール：Bloch（『Effective Java』）は小さなオブジェクトの生成と回収は安く、プールに値するのは DB コネクションのような重いものだとしている。Goetz も、非常に重いもの以外のオブジェクトプールは性能を落とすと書いている。小さな値を使い回そうとすると、可変状態の共有という次の問題を持ち込む。

```text
状態を持たない singleton 1 個       … 全体で数十バイト
リクエストごとに Point を new     … 1 回 16〜24 バイトの短命なゴミ。若い世代の GC でほぼタダで消える
```

### スレッド安全：singleton 共有で何が漏れるか

- Spring の既定スコープは singleton で、1 コンテナに 1 インスタンスが全リクエストスレッドから共有される。Spring は Bean をスレッドセーフにはしない。リファレンスの原則は次の一文だ。

> As a rule, you should use the prototype scope for all stateful beans and the singleton scope for stateless beans.

- 漏れる典型は singleton のフィールドに利用者ごとの値を入れることだ。ローカル変数はスレッドごとのスタックにあるが、フィールドはヒープ上の 1 個を全スレッドが触る。

```java
// ❌ singleton のフィールドにリクエストの値を入れる。並行リクエストで他人の値が見える
@Service
public class QuoteService {
    private Customer current;

    public Quote quote(Customer customer, Cart cart) {
        this.current = customer;
        return new Quote(current.id(), cart.total());
    }
}

// ✅ 値は引数とローカル変数で流す。Bean 自体は状態を持たない
@Service
public class QuoteService {
    public Quote quote(Customer customer, Cart cart) {
        return new Quote(customer.id(), cart.total());
    }
}
```

- 同じ理由で、`SimpleDateFormat` のようなスレッドセーフでないオブジェクトをフィールドに置くのも危ない（JDK の javadoc はスレッドごとに作るか、不変の `DateTimeFormatter` を使うよう勧めている）。
- prototype の Bean を singleton に注入しても、注入は singleton の生成時に 1 回しか起きない。リクエストごとに別インスタンスが欲しいなら `ObjectProvider`・`@Lookup`・スコープドプロキシが要る。ドメインの値をこの仕組みで作るのは遠回りで、`new` すれば済む。
- ThreadLocal はスレッドプールで使い回されるワーカースレッドに値が残りうる。2026 年にも、ThreadLocal に残った認証情報が後続リクエストに引き継がれる脆弱性（Spring gRPC の CVE-2026-40968、Jetty の CVE-2026-5795）が出ている。使うなら `finally` で必ず `remove` する。JDK 25 で正式化された `ScopedValue` はこの問題を構造的に避けられる。
- 不変なら共有してよい。JCiP（Goetz）は「Immutable objects are always thread-safe」「Stateless objects are always thread-safe」とし、JLS 17.5 は `final` フィールドがあれば同期なしで不変オブジェクトを安全に公開できると定めている（コンストラクタ中に `this` を漏らさないことが条件）。record は全フィールドが `final` なので、値オブジェクトの入れ物に向く。

### テスト：Bean にすると単体テストが遅くなるか

- Spring のリファレンスは、DI でコードがコンテナに依存しにくくなるべきだとして次のように書いている。

> The POJOs that make up your application should be testable in JUnit or TestNG tests, with objects simply instantiated using the `new` operator, without Spring or any other container.

- `@Component` や `@Service` はクラスに付いたメタデータにすぎない。コンストラクタ注入にしておけば、テストでは `new PricingPolicy(...)` と書くだけで、Spring は起動しない。遅くなるのは `@SpringBootTest` などでアプリケーションコンテキストを起動したときで、これは別問題だ（「Spring Boot のサービスクラスを古典派スタイルで速くテストする」を参照）。
- テストに Spring が必要になってしまうのは、次のような書き方をしたときだ。
  - フィールド注入（`@Autowired` をフィールドに付ける）。テストから依存を渡す口がなく、Spring かリフレクションに頼ることになる。
  - ドメインの中で `ApplicationContext` から Bean を取り出す、`@Value` で設定値を直接読む。
  - ドメインのメソッドが `@Transactional` などのプロキシ前提の挙動に依存している。
- ドメインのパッケージに Spring のアノテーションすら置きたくないなら、ドメインのクラスは素のまま書き、`@Configuration` の `@Bean` メソッドで登録する。ddd-by-examples/library はこの形で、DI を `@Configuration` に集めてドメインが Spring に依存しないことを ArchUnit で検証している。

```java
// ドメイン：アノテーションなし。テストでは new するだけ
public final class PricingPolicy {
    private final TaxRate taxRate;

    public PricingPolicy(TaxRate taxRate) {
        this.taxRate = taxRate;
    }

    public Money priceOf(Money base) {
        return base.plus(base.times(taxRate.value()));
    }
}

// 組み立ては外側に寄せる
@Configuration
class PricingConfig {
    @Bean
    PricingPolicy pricingPolicy(@Value("${pricing.tax-rate}") BigDecimal rate) {
        return new PricingPolicy(new TaxRate(rate));
    }
}
```

## 指針

- ドメインのロジックと検証は、まず検証済みの値型やエンティティの中に置く。record のコンパクトコンストラクタやスマートコンストラクタで不変条件を守り、使う場所で `new` する。Bean にもプールにもしない。メモリの心配はほぼ要らない。
- エンティティはリポジトリやファクトリが生成する。Bean にしない。
- 判断に外部の値（重複の有無・設定値・時刻）が要るときは、Bean 側でその値を読み、型のファクトリに引数で渡す。型の生成は純粋なまま保つ。
- それでもドメインサービスやファクトリを Bean にするなら、状態を持たせない。フィールドはコンストラクタで受け取る `final` の協調者だけにし、リクエストの値は引数と戻り値で流す。
- Bean にするクラスはコンストラクタ注入にし、テストでは `new` で組み立てる。Spring を起動するテストは結線の確認に限る。
- ドメインを Spring から完全に切り離したいなら、アノテーションを付けずに `@Configuration` の `@Bean` で登録する。
- ThreadLocal を自作で使う場面は避け、使うなら `finally` で `remove` する。

## まとめ

都度 `new` のメモリコストは無視できるほど小さく、singleton 共有の危険は可変なフィールドからしか生まれず、Bean でもコンストラクタ注入なら素の Java としてテストできる。検証とロジックは不変のドメイン型に入れて都度 `new` し、外部依存が要る部分だけを状態を持たない Bean にして値を引数で渡す、と分ければ 3 つの懸念は同時に解ける。

## 参考（参照日: 2026-12-07）

### Spring

- [Spring Framework Reference — Container Overview（細粒度のドメインオブジェクトは通常コンテナで管理しない）](https://docs.spring.io/spring-framework/reference/core/beans/basics.html)
- [Spring Framework Reference — Bean Scopes（stateful は prototype、stateless は singleton）](https://docs.spring.io/spring-framework/reference/core/beans/factory-scopes.html)
- [Spring Framework Reference — Method Injection（`@Lookup`）](https://docs.spring.io/spring-framework/reference/core/beans/dependencies/factory-method-injection.html)
- [Spring Framework Reference — Using AspectJ to Dependency Inject Domain Objects（ドメインオブジェクトは `new` や ORM で生成される）](https://docs.spring.io/spring-framework/reference/core/aop/using-aspectj.html)
- [Spring Framework Reference — Unit Testing（POJO は `new` で Spring なしにテストできるべき）](https://docs.spring.io/spring-framework/docs/4.3.x/spring-framework-reference/html/unit-testing.html)
- [ddd-by-examples/library（DI を `@Configuration` に集め、ドメインの Spring 非依存を ArchUnit で検証）](https://github.com/ddd-by-examples/library)
- [CVE-2026-40968（Spring gRPC、ワーカースレッドに残った認証情報）](https://spring.io/security/cve-2026-40968)
- [CVE-2026-5795（Eclipse Jetty、クリアされない ThreadLocal）](https://tuxcare.com/cve-tracker/cve/details/cve-2026-5795/)

### JVM・メモリ

- [Aleksey Shipilëv「JVM Anatomy Quark #4: TLAB allocation」](https://shipilev.net/jvm/anatomy-quarks/4-tlab-allocation)
- [Aleksey Shipilëv「JVM Anatomy Quark #18: Scalar Replacement」](https://shipilev.net/jvm/anatomy-quarks/18-scalar-replacement/)
- [Oracle「Java Garbage Collection Tuning — Generations」](https://docs.oracle.com/javase/8/docs/technotes/guides/vm/gctuning/generations.html)
- [Oracle「JDK 25 Java HotSpot VM Performance Enhancements（Escape Analysis）」](https://docs.oracle.com/en/java/javase/25/vm/java-hotspot-virtual-machine-performance-enhancements.html)
- [Java Magazine「Escape analysis in the HotSpot JIT compiler」（2021-06-14）](https://blogs.oracle.com/javamagazine/post/escape-analysis-in-the-hotspot-jit-compiler)
- [JEP 450: Compact Object Headers (Experimental)](https://openjdk.org/jeps/450)
- [JEP 519: Compact Object Headers](https://openjdk.org/jeps/519)
- [JEP 474: ZGC: Generational Mode by Default](https://openjdk.org/jeps/474)
- [Brian Goetz「Urban performance legends, revisited」（2005、引用経由で確認）](https://almaer.com/blog/urban-performance-legends-revisited)
- [Joshua Bloch『Effective Java』Creating and Destroying Java Objects 抜粋（Dr. Dobb's）](https://drdobbs.com/jvm/creating-and-destroying-java-objects-par/210602264?pgno=2)

### 検証済みの型

- [Alexis King「Parse, don't validate」（2019-11-05）](https://lexi-lambda.github.io/blog/2019/11/05/parse-don-t-validate/)
- [Vladimir Khorikov「Always-Valid Domain Model」（2021-01-12）](https://enterprisecraftsmanship.com/posts/always-valid-domain-model/)
- [Vladimir Khorikov「Domain model purity vs. domain model completeness (DDD Trilemma)」（2020-08-04）](https://enterprisecraftsmanship.com/posts/domain-model-purity-completeness/)

### スレッド安全

- [JEP 506: Scoped Values](https://openjdk.org/jeps/506)
- [JEP 395: Records（コンパクトコンストラクタでの検証）](https://openjdk.org/jeps/395)
- [JLS SE 21 §17.5 final Field Semantics](https://docs.oracle.com/javase/specs/jls/se21/html/jls-17.html)
- [JDK 21 API — SimpleDateFormat（スレッドごとに作るよう推奨）](https://docs.oracle.com/en/java/javase/21/docs/api/java.base/java/text/SimpleDateFormat.html)
