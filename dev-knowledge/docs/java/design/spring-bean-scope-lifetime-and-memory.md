---
title: Spring のメモリは Bean 数より参照保持に注意しスコープは寿命で選ぶ
sidebar_label: Bean スコープの寿命とメモリ
tags: [java, spring-boot, scope, memory, cache, thread-safety]
---

## TL;DR

- 状態を持たない singleton Bean は、何百個あっても 1 個あたり数十〜数百バイトにすぎない。「メモリを節約するために singleton にする」「new を減らすために Bean にする」という判断は要らない。スコープは、そのオブジェクトがいつ生まれていつ消えるべきかで選ぶ。
- メモリの事故は、長生きするもの（singleton のフィールド、session、ThreadLocal、static）が、短命なはずのデータを参照し続けるときに起きる。典型は singleton のフィールドに置いた上限なしの `Map` やキャッシュだ。Spring Boot の既定キャッシュ（simple）も `ConcurrentHashMap` で上限がない。
- 5 つの選択肢の性質は次のとおり。都度 `new` は最も安い。request スコープは 1 リクエストで消える。session スコープは「同時ユーザー数 × セッションの有効時間」の分だけヒープに残る。prototype はコンテナが参照を持たないので GC で回収されるが、`@PreDestroy` が呼ばれずリソースが漏れうる。
- 実際の OSS 10 件を数えると、prototype の宣言は 1 か所、request／session スコープは 0 か所だった。現場の主流は「Bean はすべて状態を持たない singleton にし、利用者ごとのデータは引数・DB・Redis に置く」形だ。
- 心配になったら推測せずに測る。`jcmd <pid> GC.class_histogram` でクラスごとの個数とバイト数が分かる。

## 背景・射程

- 対象：Spring Boot 4.x（Spring Framework 7.x）と JDK 21〜27。Boot 3.x でもスコープの仕様は同じだ。
- 扱うのは、アプリの設計の側から見たメモリの話だ。Bean を singleton・prototype・request・session のどれにするか、それとも都度 `new` するかで、メモリの使われ方がどう変わるかを整理する。
- ドメインオブジェクトを `new` するか Bean にするか、都度 `new` するコスト（TLAB・エスケープ解析）、singleton のスレッド安全性は [ドメインオブジェクトは new するか Bean にするか](./domain-object-new-vs-spring-bean.md) で扱った。本記事はその続きで、スコープごとの寿命とメモリを扱う。
- コンテナで動かすときのヒープの上限や GC の設定は [コンテナで動かす JVM のメモリ設定](../jvm/jvm-container-memory-settings.md) を参照。

## 判断軸・比較

### 寿命と「誰が参照を持つか」で考える

GC は、どこからも参照されていないオブジェクトを回収する。だからメモリを考えるときに見るのは、オブジェクトの数よりも、誰がいつまで参照を持ち続けるかだ。

| 方式 | いつ生まれる | いつ消える | 参照を持ち続けるもの | 個数の目安 | `@PreDestroy` |
| --- | --- | --- | --- | --- | --- |
| singleton（既定） | コンテキスト起動時 | コンテキスト終了時 | `ApplicationContext` | 1 | 呼ばれる |
| prototype | 取得するたびに | 取得した側が手放したとき（GC） | 取得した側だけ。コンテナは持たない | 取得回数分 | 呼ばれない |
| request スコープ | そのリクエストで最初に使ったとき | リクエストの終了時 | リクエストの属性 | 同時リクエスト数 | 呼ばれる |
| session スコープ | そのセッションで最初に使ったとき | セッションの破棄・タイムアウト時 | `HttpSession` | 同時ユーザー数 × 有効時間 | 呼ばれる |
| 都度 `new` | `new` したとき | 参照がなくなったとき（GC） | 呼び出し元のローカル変数 | 使った分。すぐ死ぬ | 関係しない |

prototype について、Spring のリファレンスは次のように書いている。

> The container instantiates, configures, and otherwise assembles a prototype object and hands it to the client, with no further record of that prototype instance.

つまりコンテナは prototype の参照を持たないので、prototype そのものがコンテナ経由でリークすることはない。代わりに破棄のコールバックが呼ばれないので、prototype が持つスレッドプールやコネクションのようなリソースは、使う側が片付ける必要がある。

### 同じ題材で 5 つの方式を書き分ける

EC サイトのカートを題材に、利用者ごとのデータをどこに持つかを比べる。

#### ❌ 1. singleton のフィールドに利用者ごとのデータを溜める

```java
@Service
public class CartService {
    // 全ユーザーのカートを singleton が抱え続ける。消す契機がない
    private final Map<UserId, Cart> carts = new ConcurrentHashMap<>();

    public void add(UserId userId, ProductId productId, int quantity) {
        carts.computeIfAbsent(userId, id -> new Cart(id))
             .add(productId, quantity);
    }
}
```

singleton はアプリが止まるまで生きるので、フィールドの `Map` に入れたものは削除しない限り消えない。ユーザーが二度と来なくてもカートはヒープに残り、時間とともに増え続ける。スレッド安全の面でも、スケールアウトしたときにインスタンス間で共有されない面でも問題がある。

この例で `computeIfAbsent` が同時実行から守るのはカートを取得・登録するところまでだ。続く `Cart.add` はその範囲に入らない。[ConcurrentHashMap で更新が失われる例](../core/concurrent-hash-map-atomic-merge.md)で操作の境目を確認できる。

#### ✅ 2. 状態を持たない singleton ＋ データは外に置く（主流）

```java
@Service
public class CartService {
    private final CartRepository carts;   // DB や Redis に置く

    public CartService(CartRepository carts) {
        this.carts = carts;
    }

    @Transactional
    public void add(UserId userId, ProductId productId, int quantity) {
        Cart cart = carts.findByUserId(userId).orElseGet(() -> new Cart(userId));
        cart.add(productId, quantity);   // Cart はリクエストの間だけ生きる
        carts.save(cart);
    }
}
```

Bean は依存先の参照しか持たない。`Cart` はリクエストの処理中だけヒープにあり、処理が終われば GC で回収される。データの寿命は DB や Redis の TTL が決めるので、ヒープの使用量はユーザー数に比例しない。

`orElseGet` にラムダを渡すと、保存済みのカートが見つかったときには `new Cart(userId)` を実行しない。詳しくは [Optional の orElse と orElseGet で呼び出し回数を比べる例](../core/optional-or-else-get.md)を参照。

#### 3. session スコープの Bean にする

```java
@Component
@SessionScope   // 既定で CGLIB のスコープドプロキシが作られる
public class SessionCart implements Serializable {
    private final Map<ProductId, Integer> items = new LinkedHashMap<>();

    public void add(ProductId productId, int quantity) {
        items.merge(productId, quantity, Integer::sum);
    }
}

@Service
public class CartService {
    private final SessionCart cart;   // 実体ではなくプロキシが注入される

    public CartService(SessionCart cart) {
        this.cart = cart;
    }

    public void add(ProductId productId, int quantity) {
        cart.add(productId, quantity);   // 呼ぶたびに現在のセッションの実体へ委譲する
    }
}
```

session スコープの Bean は `HttpSession` の属性として保存される。ユーザーが離脱しても、セッションがタイムアウトするまで（Spring Boot の `server.servlet.session.timeout` の既定は 30 分）ヒープに残る。使う量は次の式で見積もる。

```text
session スコープのヒープ使用量 ≒ 同時に有効なセッション数 × 1 セッションあたりのサイズ

例（試算）：30 分以内にアクセスしたユーザーが 2 万人、1 セッション 20KB
         → 約 400MB がヒープに常駐する
```

ほかにも次の点に注意が要る。

- 未ログインのクローラやボットにもセッションが作られると、その分も積み上がる。
- 複数台で動かすならセッションを共有する仕組み（Spring Session ＋ Redis など）が要る。その場合は属性がシリアライズされて外に置かれるので、`Serializable` が必要になり、読み書きのたびにシリアライズのコストもかかる。
- 同じユーザーの複数タブは同じ session スコープの Bean を共有する。

少量で、セッションと同じ寿命が本当に欲しいデータ（ログイン中のユーザーの表示設定など）に限るなら使ってよい。カートのように増えうる業務データは、2 の形で外に置く方が無難だ。

#### 4. request スコープの Bean にする

```java
@Component
@RequestScope
public class RequestPricingContext {
    private final Instant requestedAt = Instant.now();
    private Currency currency = Currency.getInstance("JPY");

    public Instant requestedAt() { return requestedAt; }
    public Currency currency() { return currency; }
    public void useCurrency(Currency currency) { this.currency = currency; }
}
```

1 リクエストの間だけ生きて、リクエストの終了時に破棄される。メモリの面ではほぼ心配がない。ただし次の点に注意する。

- リクエストに紐づかないスレッド（`@Async`、`@Scheduled`、メッセージのリスナー）から使うと、`No thread-bound request found` の `IllegalStateException` になる。
- 中身は「リクエストの間だけ持ち回す値」なので、多くの場合はメソッドの引数で渡せば済む。引数で渡す方が、依存が見えてテストもしやすい。

#### 5. prototype の Bean にする

```java
@Component
@Scope(ConfigurableBeanFactory.SCOPE_PROTOTYPE)
public class CartPriceCalculator {
    private final TaxPolicy taxPolicy;
    private Money subtotal = Money.ZERO;   // 計算途中の状態を持つ

    public CartPriceCalculator(TaxPolicy taxPolicy) {
        this.taxPolicy = taxPolicy;
    }

    public void add(Money price, int quantity) {
        subtotal = subtotal.plus(price.times(quantity));
    }

    public Money total() {
        return taxPolicy.apply(subtotal);
    }
}

@Service
public class CheckoutService {
    private final ObjectProvider<CartPriceCalculator> calculators;

    public CheckoutService(ObjectProvider<CartPriceCalculator> calculators) {
        this.calculators = calculators;
    }

    public Money total(Cart cart) {
        CartPriceCalculator calc = calculators.getObject();   // 呼ぶたびに新しいインスタンス
        cart.lines().forEach(line -> calc.add(line.price(), line.quantity()));
        return calc.total();
    }
}
```

`getObject()` を呼ぶたびに新しいインスタンスが作られ、メソッドを抜ければ GC で回収される。メモリの振る舞いは都度 `new` とほぼ同じで、違いは依存（`TaxPolicy`）をコンテナが入れてくれることだけだ。

prototype をそのまま singleton にコンストラクタ注入すると、注入は singleton の生成時に 1 回しか起きない。結果として prototype のインスタンスが 1 個だけになり、singleton のフィールドと同じ共有の問題が起きる。毎回別のインスタンスが欲しいなら `ObjectProvider`・`@Lookup`・スコープドプロキシのどれかを使う。

#### ✅ 6. 都度 new する

```java
@Service
public class CheckoutService {
    private final TaxPolicy taxPolicy;   // 依存は singleton で受ける

    public CheckoutService(TaxPolicy taxPolicy) {
        this.taxPolicy = taxPolicy;
    }

    public Money total(Cart cart) {
        var calc = new CartPriceCalculator(taxPolicy);   // 状態を持つ作業用オブジェクトは都度 new
        cart.lines().forEach(line -> calc.add(line.price(), line.quantity()));
        return calc.total();
    }
}
```

5 と同じことを、prototype を使わずに書いた形だ。依存は singleton が受け取ってコンストラクタで渡す。状態を持つ作業用のオブジェクトはメソッドの中で `new` すれば、メモリもスレッド安全も心配がない。コンテナの仕組みを経由しない分、読みやすくテストもしやすい。

### singleton で本当にメモリを食う場面

状態を持たない singleton 自体は安い。メモリを食うのは、singleton が増え続けるものを抱えたときだ。

| 抱えるもの | 何が起きるか | 対策 |
| --- | --- | --- |
| 上限のない `Map` や `List` のフィールド | キーの種類だけ増え続ける | データは DB や Redis に置く。どうしても持つなら上限と期限を付ける |
| Spring のキャッシュ抽象の既定（simple プロバイダ） | Boot のドキュメントのとおり、`ConcurrentHashMap` で上限も期限もない | Caffeine などを入れて `maximumSize` と `expireAfterWrite` を設定する |
| 登録して解除しないリスナーやコールバック | 登録した側の参照が残る | 登録と解除を対にする。Spring のイベントなら `@EventListener` に任せる |
| `static` のコレクション | クラスがアンロードされるまで消えない | `static` に可変なコレクションを置かない |
| `ThreadLocal` | プールのスレッドに値が残る。仮想スレッドならスレッド数だけ値が増える | `finally` で `remove` する。JDK 25 以降は `ScopedValue` も選択肢になる |

キャッシュを持つなら、上限を最初から決めておく。

```java
// ❌ 上限なし。Spring Boot の simple キャッシュも同じ構造
private final Map<ProductId, ProductView> cache = new ConcurrentHashMap<>();

// ✅ 上限つき。Spring Framework に入っている ConcurrentLruCache を使う例
private final ConcurrentLruCache<ProductId, ProductView> cache =
        new ConcurrentLruCache<>(10_000, this::loadProductView);
```

```yaml
# ✅ @Cacheable を使うなら、Caffeine で上限と期限を付ける
spring:
  cache:
    type: caffeine
    caffeine:
      spec: maximumSize=10000,expireAfterWrite=10m
```

`ThreadLocal` が後続のリクエストに値を漏らす問題と、`ScopedValue` での避け方は [ドメインオブジェクトは new するか Bean にするか](./domain-object-new-vs-spring-bean.md) のスレッド安全の節で扱った。メモリの面で付け加えると、JEP 506 は ThreadLocal の欠点として、値が `remove` されるまで残り続ける「unbounded lifetime」と、子スレッドへの継承に伴うメモリのコストを挙げている。どちらも仮想スレッドを大量に使うと効いてくる。

### OSS の実態

2026-12 時点の各リポジトリの既定ブランチを `git clone --depth 1` し、`src/main` 配下の Java ファイルを grep で数えた。

| リポジトリ | prototype | request／session スコープ | `ObjectProvider` を使うファイル | `ThreadLocal` を作るファイル |
| --- | --- | --- | --- | --- |
| spring-projects/spring-petclinic | 0 | 0 | 0 | 0 |
| spring-petclinic/spring-petclinic-rest | 0 | 0 | 0 | 0 |
| spring-io/start.spring.io | 0 | 0 | 2 | 0 |
| spring-io/initializr | 0 | 0 | 13 | 0 |
| odrotbohm/spring-restbucks | 0 | 0 | 0 | 0 |
| jhipster/jhipster-sample-app | 0 | 0 | 2 | 0 |
| raeperd/realworld-springboot-java | 0 | 0 | 0 | 0 |
| halo-dev/halo | 0 | 0 | 20 | 0 |
| macrozheng/mall | 0 | 0 | 0 | 0 |
| YunaiV/ruoyi-vue-pro | 1 | 0 | 4 | 10 |

- prototype の宣言は 10 件中 1 か所（ruoyi-vue-pro のワークフローのリスナー）だけで、request／session スコープは 1 件もなかった。
- `ObjectProvider` は、毎回新しいインスタンスを取るためではなく、あってもなくてもよい依存を受け取るために使われていた。halo は複数のテンプレートリゾルバを集めるため、initializr は任意のカスタマイザを受け取るために使っている。
- 利用者ごとのデータを singleton の Bean に持つ例は見当たらなかった。データは DB・Redis・リクエストの引数で扱われていた。
- halo はテーマごとのテンプレートエンジンを `ConcurrentLruCache` で持ち、上限を 5 にしている。コメントに「不要なメモリの占有を防ぐため」と書かれている。
- ruoyi-vue-pro はテナント ID などを `ThreadLocal`（TransmittableThreadLocal）に置き、Web フィルタの `finally` で `clear()` している。`ThreadLocal` を使うときの定石どおりの形だ。

## 使いどころ・注意点

### 測ってから判断する

メモリの心配は推測ではなく計測で確かめる。

```bash
# クラスごとのインスタンス数とバイト数（上位だけ見る）
jcmd <pid> GC.class_histogram | head -30

# ヒープダンプを取って Eclipse MAT などで「誰が参照を持っているか」を辿る
jcmd <pid> GC.heap_dump /tmp/app.hprof
```

- Actuator を入れていれば `/actuator/heapdump` でもヒープダンプを取れる。中身に個人情報や秘密情報が含まれるので、外部に公開しない。
- 増え続けているかは、Micrometer の `jvm.memory.used`（area=heap）を GC 後の値で追う。GC のたびに下がる底の値が右肩上がりなら、どこかが参照を持ち続けている。
- `GC.class_histogram` で自分のクラス（`Cart` など）の個数が同時ユーザー数を大きく超えていたら、どこかが参照を握っている。

### 指針

- Bean は状態を持たない singleton にする。メモリを理由に singleton にしたり、`new` を減らすために Bean にしたりしない。
- 利用者ごと・リクエストごとのデータは、引数とローカル変数で流すか、DB・Redis に置く。singleton のフィールドに溜めない。
- 状態を持つ作業用オブジェクトは、メソッドの中で `new` する。依存が要るなら singleton が受け取ってコンストラクタで渡す。prototype は、コンテナに依存を組み立ててもらう利点が上回るときだけ使う。
- session スコープは、少量で寿命がセッションと一致するデータに限る。使うなら「同時セッション数 × サイズ」を見積もる。
- singleton がキャッシュを持つなら、上限と期限を最初から付ける。

## まとめ

Spring でメモリを左右するのは Bean の個数ではなく、長生きするものが何を参照し続けるかだ。スコープは寿命で選び、データは引数か外部ストアに置き、キャッシュには上限を付ける。

## 参考（参照日: 2026-12-12）

- [Spring Framework Reference — Bean Scopes](https://docs.spring.io/spring-framework/reference/core/beans/factory-scopes.html)（prototype の破棄コールバックが呼ばれないこと、スコープドプロキシ）
- [Spring Boot Reference — Caching（Simple プロバイダ）](https://docs.spring.io/spring-boot/reference/io/caching.html)
- [Spring Boot ソース — Session.java（`server.servlet.session.timeout` の既定 30 分）](https://github.com/spring-projects/spring-boot/blob/main/module/spring-boot-web-server/src/main/java/org/springframework/boot/web/server/servlet/Session.java)
- [JEP 506: Scoped Values](https://openjdk.org/jeps/506)（JDK 25 で正式化。ThreadLocal の欠点の整理）
- [halo の TemplateEngineManager（ConcurrentLruCache で上限 5）](https://github.com/halo-dev/halo/blob/main/application/src/main/java/run/halo/app/theme/TemplateEngineManager.java)
- [ruoyi-vue-pro の TenantContextWebFilter（finally で ThreadLocal を clear）](https://github.com/YunaiV/ruoyi-vue-pro/blob/master/yudao-framework/yudao-spring-boot-starter-biz-tenant/src/main/java/cn/iocoder/yudao/framework/tenant/core/web/TenantContextWebFilter.java)
- [jcmd コマンドのドキュメント（JDK 25）](https://docs.oracle.com/en/java/javase/25/docs/specs/man/jcmd.html)
