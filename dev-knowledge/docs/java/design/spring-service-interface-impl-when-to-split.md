---
title: Spring の Service は差し替えや境界があるときだけ interface を分ける
sidebar_label: Service の interface 分離
tags: [java, spring-boot, interface, service-layer, spring-aop, hexagonal-architecture]
---

## TL;DR

- `XxxService` の interface と `XxxServiceImpl` を 1 対 1 で作る習慣には、もともと技術的な理由があった。Spring AOP（`@Transactional` など）のプロキシは、昔は interface がないと作れなかったからだ。今は Spring Boot 2.0 以降でクラスを継承する CGLIB プロキシが既定になり、Spring Framework 7.0 ではこの既定が `@Async` なども含むすべてのプロキシ処理に一貫して効くようになった。Mockito もクラスをそのままモックできる。この理由はもう成り立たない。
- 何を主流とするかは界隈で割れる。日本の SI 向けガイドライン（TERASOLUNA 5.11）は今も interface の作成を推奨し、中国発の業務系 OSS はほぼ 100% が `*ServiceImpl` だ。一方で JHipster は「ほとんど役に立たない」として既定では interface を作らず、Spring チーム周辺のサンプルもクラスのまま書く。
- 分ける価値があるのは次の 4 つの場合だ。実装が実際に複数ある（環境や設定で切り替える）、モジュールの公開 API と実装を分けたい、ドメインが外部への依存を port として定義する（ヘキサゴナル）、使う側ごとに狭い役割だけを見せたい。
- 実装が 1 つしかなく、同じモジュールの中からしか使わない Service は、クラスのまま書けばよい。後から interface が必要になっても、IDE の「インタフェースの抽出」ですぐに切り出せる。
- 分けるなら、実装クラスの名前は `Impl` ではなく、何が違うのかで付ける（`JpaOrderRepository`、`StripePaymentGateway`）。`Impl` しか付けようがないなら、それは分ける理由がないという合図だ。

## 背景・射程

- 対象：Spring Boot 3〜4（Spring Framework 6〜7）、Java 21 以降。
- 扱うのは、アプリ自身が作る Service（業務ロジックの入口になるクラス）に interface を付けるかどうかだ。Java 一般での interface と abstract class の使い分けは [abstract class と interface](./abstract-class-vs-interface.md) で扱った。
- 依存の受け方（コンストラクタインジェクション）は [コンストラクタインジェクションが主流](./spring-constructor-injection-is-mainstream.md)、パッケージの切り方は [フォルダ構造の 8 パターン](./spring-boot-package-structure-patterns.md) を参照。

## 判断軸・比較

### interface を作る理由とされてきたもの

| 理由 | 今も成り立つか | 根拠 |
| --- | --- | --- |
| AOP のプロキシに interface が要る | 成り立たない | Spring Boot は `spring.aop.proxy-target-class` の既定が `true` で、CGLIB でクラスをそのままプロキシする（`AopAutoConfiguration`）。Spring Framework 7.0 からは、この CGLIB の既定が `@Async` を含むすべてのプロキシ処理に一貫して適用される（Boot なしの素の Spring は今も JDK の動的プロキシが既定） |
| テストでモックを作るのに interface が要る | 成り立たない | Mockito はクラスをモックできる。JHipster のドキュメントも「テストのために本番コードを変えるべきでない」と書いている |
| 公開するメソッドを明確にできる | 一部成り立つ | パッケージプライベートやモジュールの境界でも表現できる。モジュールの公開 API にしたいときは有効（後述） |
| 別チームが並行して開発するときにスタブを作れる | 場面による | 層ごとに別チームが並行して作る体制なら意味がある。TERASOLUNA が挙げる理由の 1 つ |
| 実装を差し替えられる | 差し替えが実際にあるなら成り立つ | 差し替える予定がないなら YAGNI |

CGLIB にも制約はある。`final` のクラスはプロキシできず、`final` のメソッドにはアドバイスが効かない（例外も出ずに素通りする）。Kotlin のクラスは既定で `final` なので、`kotlin-spring` プラグインで `open` にする必要がある。interface にすれば JDK の動的プロキシを選べるので、この制約を避ける目的なら interface にも意味がある。Spring Framework 7.0 では、Bean ごとに `@Proxyable(INTERFACES)` で JDK の動的プロキシを選ぶこともできる。

### 界隈ごとの立場（割れている）

| 立場 | 内容 |
| --- | --- |
| TERASOLUNA Server Framework for Java 5.11（NTT データ） | 「Service インタフェースを作成することを推奨する」。命名は `XxxService` と `XxxServiceImpl`。理由は AOP で JDK の動的プロキシを使えること、並行開発でスタブを作りやすいこと |
| 中国発の業務系 OSS（ruoyi-vue-pro、mall、dolphinscheduler） | ほぼすべての Service が interface ＋ `ServiceImpl` |
| JHipster | 「Service の interface はほとんど役に立たないので推奨しない」。生成オプションの既定は Service なしで、作るとしても `serviceClass`（クラスのみ）と `serviceImpl`（interface ＋ 実装）を選べる |
| Spring チーム周辺のサンプル（petclinic、restbucks） | クラスのまま書く。interface は、実装が複数あるときやモジュールの公開 API にするときに限る |

日本の SI 案件で TERASOLUNA 系の規約に乗っているなら、規約に合わせるのが現実的だ。新しく規約を決められるなら、「分ける理由があるときだけ分ける」方が、ファイル数とジャンプの手間が半分で済む。

### 同じ題材で書き比べる

注文を確定する Service を題材にする。

#### 1. interface ＋ Impl を 1 対 1 で作る

```java
public interface OrderService {
    OrderId placeOrder(PlaceOrderCommand command);
}

@Service
@Transactional
public class OrderServiceImpl implements OrderService {
    private final OrderRepository orders;
    private final PaymentGateway payments;

    public OrderServiceImpl(OrderRepository orders, PaymentGateway payments) {
        this.orders = orders;
        this.payments = payments;
    }

    @Override
    public OrderId placeOrder(PlaceOrderCommand command) {
        Order order = Order.place(command);
        payments.authorize(order.id(), order.total());
        return orders.save(order).id();
    }
}
```

実装は 1 つしかなく、interface は `OrderServiceImpl` の public メソッドを写しているだけだ。メソッドを足すたびに 2 ファイルを直し、IDE で定義に飛ぶと interface に着いてもう 1 回飛ぶことになる。

#### ✅ 2. クラスのまま書く

```java
@Service
@Transactional
public class OrderService {
    private final OrderRepository orders;
    private final PaymentGateway payments;

    public OrderService(OrderRepository orders, PaymentGateway payments) {
        this.orders = orders;
        this.payments = payments;
    }

    public OrderId placeOrder(PlaceOrderCommand command) {
        Order order = Order.place(command);
        payments.authorize(order.id(), order.total());
        return orders.save(order).id();
    }
}
```

`@Transactional` は CGLIB のプロキシで効く。テストでは `new OrderService(fakeOrders, fakePayments)` と書けばよく、モックが要るなら `mock(OrderService.class)` で作れる。

#### ✅ 3. port として interface を切る（外部への依存）

上の例で interface にする価値があるのは、`OrderService` ではなく `PaymentGateway` の方だ。

```java
// ドメイン側が「何をしてほしいか」を定義する
public interface PaymentGateway {
    void authorize(OrderId orderId, Money amount);
}

// インフラ側が外部 API で実装する。名前は「何で実装したか」で付ける
@Component
class StripePaymentGateway implements PaymentGateway {
    private final RestClient stripe;

    StripePaymentGateway(RestClient.Builder builder, StripeProperties props) {
        this.stripe = builder.baseUrl(props.baseUrl()).build();
    }

    @Override
    public void authorize(OrderId orderId, Money amount) {
        stripe.post().uri("/v1/payment_intents")
              .body(Map.of("amount", amount.yen(), "metadata", Map.of("order", orderId.value())))
              .retrieve()
              .toBodilessEntity();
    }
}

// テストやローカル開発用の実装
class FakePaymentGateway implements PaymentGateway {
    final List<OrderId> authorized = new ArrayList<>();

    @Override
    public void authorize(OrderId orderId, Money amount) {
        authorized.add(orderId);
    }
}
```

本番では Stripe、テストでは偽物というように、実装が実際に 2 つ以上ある。依存の向きも「ドメインが定義し、インフラが実装する」に揃う。`FakePaymentGateway` を使えば、モックのライブラリなしで `OrderService` を古典派スタイルでテストできる（[サービスクラスを古典派スタイルで速くテストする](../testing/spring-boot-classicist-fast-service-test.md)）。

#### ✅ 4. モジュールの公開 API として interface を切る

```java
// payment パッケージの外に見せるのは interface だけ
package com.example.payment;

public interface PaymentService {
    Payment pay(OrderId orderId, CreditCard card);
}

// 実装はパッケージプライベート。外のパッケージからは new も注入もできない
package com.example.payment;

@Service
@Transactional
class DefaultPaymentService implements PaymentService {
    // ...
}
```

Spring チームの Oliver Drotbohm が保守する spring-restbucks は、この形を取っている（`PaymentService` が public interface、`PaymentServiceImpl` がパッケージプライベートのクラス）。境界をコンパイラで守るのが目的なので、Spring Modulith のようにモジュールの境界を検査する仕組みと相性がよい。同じパッケージの中で使うだけなら、この interface は要らない。

#### ✅ 5. 使う側に合わせた狭い interface（役割インタフェース）

```java
// 他の機能からは「ユーザーを探す」だけを見せる
public interface UserFinder {
    Optional<User> findById(UserId id);
}

@Service
public class UserService implements UserFinder {
    public Optional<User> findById(UserId id) { /* ... */ }
    public User register(RegisterCommand command) { /* ... */ }
    public void changePassword(UserId id, Password newPassword) { /* ... */ }
}

@Service
public class ArticleService {
    private final UserFinder users;   // 登録やパスワード変更は見えない

    public ArticleService(UserFinder users) {
        this.users = users;
    }
}
```

raeperd/realworld-springboot-java は、`UserService` に `UserFindService` を実装させ、記事やプロフィールの機能にはその interface だけを渡している。interface 分離の原則（ISP）の使い方で、1 対 1 の写しではなく、使う側が要る分だけを切り出す。

### OSS の実態

2026-12 時点の既定ブランチを `git clone --depth 1` し、`src/main` 配下を数えた。「interface を実装」は、`@Service` のクラスのうち、名前が `Service` で終わる interface を `implements` しているものだ。大きなリポジトリ 3 件はファイル名だけを数えた。

| リポジトリ | `@Service` のクラス | うち interface を実装 | 備考 |
| --- | --- | --- | --- |
| YunaiV/ruoyi-vue-pro | 640 | 583 | ほぼ `XxxServiceImpl` |
| macrozheng/mall | 48 | 48 | すべて `XxxServiceImpl` |
| halo-dev/halo | 18 | 13 | ほかに `@Component` で登録して `*Service` を実装するクラスが 21 ある |
| spring-petclinic/spring-petclinic-rest | 2 | 2 | Repository は JDBC・JPA・Spring Data JPA の 3 実装をプロファイルで切り替える |
| jhipster/jhipster-sample-app | 6 | 1 | 1 件は Spring Security の `UserDetailsService` の実装 |
| raeperd/realworld-springboot-java | 5 | 2 | 役割インタフェース（`UserFindService` など） |
| odrotbohm/spring-restbucks | 5 | 1 | `PaymentService` だけ。実装はパッケージプライベート |
| spring-projects/spring-petclinic | 0 | 0 | Service 層を置かず、コントローラから Repository を呼ぶ |
| apache/dolphinscheduler（ファイル名） | `*ServiceImpl.java` 47 | `*Service.java` 61 | 1 対 1 が中心 |
| thingsboard/thingsboard（ファイル名） | `*ServiceImpl.java` 40 | `Default*Service.java` 172 | 実装の名前に `Default` を使う |
| apereo/cas（ファイル名） | `*ServiceImpl.java` 1 | `*Service.java` 144 | 実装を複数持つ拡張点が多く、`Default*` や技術名で命名する |

- 1 対 1 の `Impl` は、中国発の業務系 OSS（ruoyi-vue-pro、mall、dolphinscheduler）に集中している。
- 英語圏の OSS やサンプルは、クラスのまま書くか、interface を切る場合も理由がはっきりしている（複数の実装、フレームワークの拡張点、モジュールの境界、役割インタフェース）。
- spring-petclinic-rest の Repository は、interface を分ける正当な例だ。同じ `OwnerRepository` に JDBC・JPA・Spring Data JPA の 3 つの実装があり、`@Profile("jdbc")` などのプロファイルで切り替えている。

## 指針

- Service はまずクラスのまま書く。`@Transactional` もモックも、interface なしで動く。
- 次のどれかに当てはまるときだけ interface を切る。
  - 実装が実際に複数ある、または環境や設定で切り替える。
  - モジュールの外に公開する API で、実装を隠したい（実装はパッケージプライベートにする）。
  - ドメインが外部（決済、メール、外部 API、時刻など）に求めることを port として定義する。
  - 使う側ごとに、狭い役割だけを見せたい。
- 切った interface の実装は、`Impl` ではなく違いが分かる名前にする。1 つしかなく違いを名付けられないなら `Default` を付けるか、interface を作らない。
- `final` のクラスやメソッドには AOP が効かない。Kotlin では `kotlin-spring` プラグインを使う。
- チームの規約（TERASOLUNA 系など）で 1 対 1 の `Impl` が決まっているなら、規約に合わせる。新しく決められるなら、上の基準を規約にする。

## まとめ

interface ＋ Impl の 1 対 1 は、プロキシの制約があった時代の名残だ。今は界隈ごとの慣習として残っているだけなので、実装の差し替え・公開 API・port・役割のどれかがあるときにだけ interface を切る。

## 参考（参照日: 2026-12-12）

- [Spring Framework 7.0 Release Notes — Consistent proxy type defaulting](https://github.com/spring-projects/spring-framework/wiki/Spring-Framework-7.0-Release-Notes)
- [Spring Framework Reference — Proxying Mechanisms](https://docs.spring.io/spring-framework/reference/core/aop/proxying.html)
- [Spring Boot ソース — AopAutoConfiguration（proxy-target-class の既定 true）](https://github.com/spring-projects/spring-boot/blob/main/core/spring-boot-autoconfigure/src/main/java/org/springframework/boot/autoconfigure/aop/AopAutoConfiguration.java)
- [TERASOLUNA Server Framework for Java (5.x) Development Guideline — ドメイン層の実装](https://terasolunaorg.github.io/guideline/current/ja/ImplementationAtEachLayer/DomainLayer.html)
- [JHipster — Creating a service（Should we use interfaces?）](https://www.jhipster.tech/documentation-archive/v3.1.0/creating-a-service/)
- [JHipster — JDL Options（service オプション）](https://www.jhipster.tech/jdl/options)
- [spring-restbucks の PaymentService](https://github.com/odrotbohm/spring-restbucks/blob/main/server/src/main/java/de/odrotbohm/restbucks/payment/PaymentService.java)
- [realworld-springboot-java の UserFindService](https://github.com/raeperd/realworld-springboot-java/blob/main/src/main/java/io/github/raeperd/realworld/domain/user/UserFindService.java)
- [spring-petclinic-rest の repository パッケージ](https://github.com/spring-petclinic/spring-petclinic-rest/tree/master/src/main/java/org/springframework/samples/petclinic/repository)
