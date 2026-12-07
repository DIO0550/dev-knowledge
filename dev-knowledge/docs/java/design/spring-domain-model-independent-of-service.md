---
title: Spring のドメインクラスは Service に依存させず業務ルールを持たせる
tags: [java, spring-boot, ddd, architecture, testing, anti-pattern]
---

## TL;DR

- 依存の向きは「アプリケーションサービス（`@Service`）→ ドメイン（エンティティ・値オブジェクト・ドメインサービス）」の一方向にする。ドメインから `@Service` や Repository を呼ばない。
- `@Service` はトランザクション境界と処理の段取りだけを持つ薄い層にする。業務の分岐・計算はエンティティや値オブジェクトに置く。そうすればドメインは Spring もモックも使わない JUnit でミリ秒でテストできる。
- テストしにくさの本当の原因は「`@Service` という置き場所」ではなく、業務ルールと外部依存（DB・外部 API・他の Bean）が同じクラスに混ざっていることだ。
- 外部依存を持たない純粋なドメインサービスなら、エンティティのメソッド引数で受け取って使ってよい（double dispatch）。他の集約や外部への連携はドメインイベントを返して外側に任せる。
- ルールが薄い CRUD なら「太い `@Service`＋ getter/setter だけのエンティティ」（Transaction Script）は正当な選択だ。ルールが増えた時点でドメインへ移す。

## 背景・射程

- 対象：Spring Boot 3〜4 系のサーバーアプリケーション。JPA 利用の有無は問わない（JPA エンティティとドメインモデルを分けるかどうかは別記事で扱う）。
- Spring の入門やサンプルは Controller → `@Service` → Repository の 3 層で書かれることが多い。この形のまま業務ロジックを `@Service` に積むと、エンティティは getter/setter だけになり、ルールのテストに毎回 Repository のモックや Spring コンテキストが必要になる。
- 問い：ドメインクラスはどう作るのが一般的か。「ドメインが Service に依存したり、Service 自体がドメインになったりするとテストしにくい」という見立ては正しいか。

## 判断軸・比較

### 層ごとの責務と依存の向き

| 層 | 置くもの | 依存してよい相手 |
| --- | --- | --- |
| アプリケーションサービス（`@Service`、ユースケース） | トランザクション、集約のロードと保存、ドメインへの委譲、イベント配信 | ドメイン、Repository、外部クライアント |
| ドメインモデル（エンティティ・値オブジェクト・集約） | 不変条件、状態遷移、計算、業務上の判断 | ドメインの中だけ |
| ドメインサービス | どのエンティティにも自然に属さない業務ロジック（複数集約にまたがる計算など） | ドメインの中だけ（外部 I/O を持つなら境界はインターフェースで切る） |

- Evans はアプリケーション層を「薄く保ち、業務ルールや知識を持たず、ドメインオブジェクトに委譲する」層と定義している（Fowler の AnemicDomainModel が引用）。
- Khorikov は両者を「ドメインサービスはドメインロジックを持ち、アプリケーションサービスは持たない」と区別している。
- Fowler はロジックを Service に寄せて getter/setter だけのエンティティを作る構成を Anemic Domain Model と呼び、ドメインモデルのコストを払いながら利点を得られないアンチパターンとしている。

### なぜテストしやすさが変わるか

Khorikov はコードを「複雑さ・ドメイン上の重要度」と「協調者（collaborator）の数」の 2 軸で 4 つに分けている。

| 種類 | 複雑さ | 協調者 | テスト方針 |
| --- | --- | --- | --- |
| ドメインモデル・アルゴリズム | 高 | 少 | ユニットテストを厚く書く（費用対効果が最も高い） |
| コントローラ（アプリケーションサービス） | 低 | 多 | 統合テストで少数カバー |
| 自明なコード | 低 | 少 | 原則書かない |
| 過度に複雑なコード | 高 | 多 | テストせず、上の 2 つに分割する |

- 業務の分岐・計算と、複数の Repository・外部クライアントを 1 つの `@Service` に詰めると「過度に複雑なコード」になる。モックだらけで実装に密結合したテストか、遅い統合テストでしか検証できない。
- 処方は Humble Object パターン。判断をドメインへ取り出し、`@Service` を判断を持たない段取り役にする。Bernhardt の Functional Core, Imperative Shell（純粋なコアを I/O のシェルで包む）と同じ考え方だ。

### 公開サンプルでの置き方

| プロジェクト | `@Service` 層 | エンティティの振る舞い | ドメインの Spring 依存 |
| --- | --- | --- | --- |
| spring-petclinic（main） | なし（Controller が Repository を直接使う） | 少しある（`Owner.addPet` など） | あり（JPA アノテーション、Spring のユーティリティ） |
| ddd-by-examples/library | `application` パッケージに薄く置く | リッチ（`Patron.placeOnHold` が結果とイベントを返す） | なし（ArchUnit で「model は Spring に依存しない」を強制） |
| spring-restbucks（Spring Data リードの Drotbohm） | Spring Modulith のモジュール単位 | あり（注文のライフサイクルを `Order` が持つ） | jMolecules の型で書き、JPA の定型はビルド時に生成 |

- petclinic はルールが薄いので Service 層すら省いた「シンプル型」。library は見立てを最も厳密に体現した例で、README でもドメインはインフラをモックせずにテストできると述べている。

### 見立てを修正すべき点

- 「Service に依存してはいけない」の Service は、アプリケーションサービスと外部 I/O を持つサービスのことだ。外部依存のない純粋なドメインサービスはエンティティから使ってよい（Khorikov は「totally fine」としている）。
- その場合もフィールドに注入せず、メソッド引数で渡す。Vernon も集約のメソッドがドメインサービスを引数に取る形を示している。

```java
// ❌ エンティティが Bean を抱える。テストに Spring かモックが要る
public class Fee {
    @Autowired private BalanceCalculator calculator;
}

// ✅ 純粋なドメインサービスを引数で受け取る（double dispatch）
public class Fee {
    public Payment recordPayment(Money amount, BalanceCalculator calculator) {
        Payment payment = new Payment(amount);
        payments.add(payment);
        this.balance = calculator.calculate(this);
        return payment;
    }
}
```

- 他の集約や通知などに波及させたいときは、ドメインから Service を呼ぶのではなく、ドメインイベントを戻り値などで返し、アプリケーションサービスが配信する。

## 指針

形の基本はこうなる。

```java
// ドメイン：Spring に依存しない。new して直接テストできる
public class Order {
    private OrderStatus status;
    private LocalDateTime canceledAt;
    private final List<OrderLine> lines = new ArrayList<>();

    public void cancel(LocalDateTime now) {
        if (status == OrderStatus.SHIPPED) {
            throw new IllegalStateException("出荷済みの注文はキャンセルできない");
        }
        this.status = OrderStatus.CANCELED;
        this.canceledAt = now;
    }
}

// アプリケーションサービス：段取りだけ。判断は持たない
@Service
@Transactional
public class CancelOrderService {
    private final OrderRepository orders;
    private final Clock clock;

    public CancelOrderService(OrderRepository orders, Clock clock) {
        this.orders = orders;
        this.clock = clock;
    }

    public void cancel(OrderId id) {
        Order order = orders.findById(id).orElseThrow();
        order.cancel(LocalDateTime.now(clock));
        orders.save(order);
    }
}
```

```java
// ドメインのテスト：Spring もモックも不要
@Test
void 出荷済みの注文はキャンセルできない() {
    Order order = OrderFixture.shipped();
    assertThrows(IllegalStateException.class, () -> order.cancel(NOW));
}
```

- 判断（if・計算・状態遷移）を書きたくなったら、まず `@Service` ではなくエンティティか値オブジェクトに置けないか考える。どこにも属さないならドメインサービスにする。
- 現在時刻・乱数・設定値のような外部の値は、ドメインの中で取得せず引数で渡す（上の `Clock` の扱い）。
- テストは層ごとに分ける。ドメインは素の JUnit で厚く、アプリケーションサービスはコンストラクタ注入で `new` して外部依存だけスタブ、DB を含む流れは少数のスライステストか統合テストにする（詳しくは「Spring Boot のサービスクラスを古典派スタイルで速くテストする」）。
- 依存の向きは ArchUnit でテストとして固定できる。

```java
@ArchTest
static final ArchRule domainIsFrameworkFree = noClasses()
    .that().resideInAPackage("..domain..")
    .should().dependOnClassesThat()
    .resideInAnyPackage("org.springframework..", "..application..");
```

- ただしルールが not-null チェックと合計計算くらいなら、Fowler の言うとおり Transaction Script（`@Service` に手続きとして書く）の方が単純でよい。テストのためだけに層やインターフェースを増やすのは Khorikov の言う test-induced design damage で、Rentea も単純な CRUD へのヘキサゴナルの適用を過剰設計として戒めている。判断が増えてきた箇所からドメインへ移せばよい。

## まとめ

`@Service` は段取り役に留め、業務判断はドメインに置き、ドメインからは外側（Service・Repository・Spring）を呼ばない。これでドメインのテストは素の JUnit で済む。ただしルールが薄いうちは Service 中心でも問題ない。

## 参考（参照日: 2026-12-07）

- [Martin Fowler「AnemicDomainModel」（2003-11-25）](https://martinfowler.com/bliki/AnemicDomainModel.html)
- [Martin Fowler「Service Layer」（PoEAA）](https://martinfowler.com/eaaCatalog/serviceLayer.html)
- [Martin Fowler「Transaction Script」（PoEAA）](https://martinfowler.com/eaaCatalog/transactionScript.html)
- [PoEAA 第 2 章 Organizing Domain Logic 抜粋（InformIT）](https://www.informit.com/articles/article.aspx?p=1398617&seqNum=2)
- [Eric Evans「Domain-Driven Design Reference」（2015-03）](https://domainlanguage.com/wp-content/uploads/2016/05/DDD_Reference_2015-03.pdf)
- [Vaughn Vernon『Implementing Domain-Driven Design』付録 A](https://www.oreilly.com/library/view/implementing-domain-driven-design/9780133039900/app01lev1sec1.html)
- [Vladimir Khorikov「Domain services vs Application services」（2016-09-08）](https://enterprisecraftsmanship.com/posts/domain-vs-application-services/)
- [Vladimir Khorikov「Domain model isolation」（2016-09-02）](https://enterprisecraftsmanship.com/posts/domain-model-isolation/)
- [Vladimir Khorikov「Pragmatic unit testing」（2016-06-15）](https://enterprisecraftsmanship.com/posts/pragmatic-unit-testing/)
- [『Unit Testing Principles, Practices, and Patterns』第 7 章（Manning liveBook）](https://livebook.manning.com/book/unit-testing/chapter-7/v-3)
- [Jimmy Bogard「Strengthening your domain: The double dispatch pattern」（2010-03-30）](https://lostechies.com/jimmybogard/2010/03/30/strengthening-your-domain-the-double-dispatch-pattern/)
- [Gary Bernhardt「Functional Core, Imperative Shell」（2012-07-12）](https://www.destroyallsoftware.com/screencasts/catalog/functional-core-imperative-shell)
- [Victor Rentea「Overengineering in Onion/Hexagonal Architectures」（2023-01-08）](https://victorrentea.ro/blog/?p=351)
- [spring-projects/spring-petclinic](https://github.com/spring-projects/spring-petclinic)
- [ddd-by-examples/library](https://github.com/ddd-by-examples/library)
- [Oliver Drotbohm「Spring RESTBucks in 2021」](https://odrotbohm.github.io/2021/04/Spring-RESTBucks-in-2021)
- [ArchUnit User Guide](https://archunit.org/userguide/html/000_Index.html)
