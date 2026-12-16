---
title: Spring Boot のパッケージ構成は業務で切って内側を分ける形が主流
sidebar_label: パッケージ構成の 8 パターン
tags: [java, spring-boot, project-structure, architecture, spring-modulith, hexagonal-architecture]
---

## TL;DR

- Spring Boot のパッケージ構成は、大きく「レイヤー別」「機能別」「機能 × レイヤー」「ヘキサゴナル」「クリーン／オニオン」「業務 × ヘキサゴナル（Sliced Onion）」「Spring Modulith のモジュール構成」「マルチモジュール（Maven／Gradle）」の 8 パターンに整理できる。
- 違いは 2 つの軸に集約される。1 階層目を技術の役割（controller、adapter など）で切るか業務（order、customer など）で切るかと、境界を何で守るか（なし、package-private、Spring Modulith／ArchUnit のテスト、Maven／Gradle のモジュール）だ。
- Spring Boot 公式リファレンスの典型例は機能別で、ドメイン単位の構造を強制したいなら Spring Modulith を使うよう案内している。Spring チームのサンプルもすべて 1 階層目が業務で、レイヤー別を推す一次資料は見つからなかった。
- 実在 OSS で一番多いのは「1 階層目が業務、内側でレイヤーや役割に分ける」形だ。最上位がレイヤー別のままなのは、コード生成ツールの出力や、Service と Mapper が中心の管理画面・EC 系に多い。
- 業務の中をさらにネストする形も実在し、順序は「業務 → サブ業務 → 役割」「業務 → 役割 → サブ業務」「業務 → 役割 → ユースケース」の 3 通りある。深さは業務・サブ業務・役割の 3 段前後が上限で、サブ業務の境界まで守るなら Spring Modulith の nested module を使う。
- 迷ったら、小さいうちは機能別フラット、育ったら機能 × レイヤーか業務 × ヘキサゴナルにして Spring Modulith の `verify()` で境界を守る。ビルドの分離が必要になってからマルチモジュールにする。

## 背景・射程

- 対象：Spring Boot 4.2.0 / Spring Modulith 2.2.0（2026-12-10 時点の最新リリース）。OSS の構成は同日時点の各リポジトリのデフォルトブランチを clone して確認した。
- 問い：Spring Boot アプリのフォルダ（パッケージ）構造にはどんなパターンがあり、それぞれどの規模・場面に向くか。今の主流はどれか。
- `@Configuration` の置き場所は「[Spring Boot の Bean 定義は自作クラスをスキャンに任せ @Configuration は機能ごとに小さく分けてメインクラスに設定を書かない](../config/spring-boot-configuration-class-placement.md)」、JPA エンティティとドメインモデルを分けるかは「[JPA エンティティとドメインモデルを分けるかは単一モデルで始めて必要な集約だけ分ける](./jpa-entity-vs-domain-model-separation.md)」で扱った。

## 判断軸・比較

### 一覧

| # | パターン | 1 階層目 | 境界の守り方 | 向く規模・場面 | 採用例 |
| --- | --- | --- | --- | --- | --- |
| 1 | レイヤー別 | 技術（controller／service／repository） | なし（全部 `public`） | 小さな CRUD、生成ツール前提 | jhipster-sample-app、mall |
| 2 | 機能別（フラット） | 業務 | package-private | 小〜中規模 | spring-petclinic、Spring Boot 公式の例 |
| 3 | 機能 × レイヤー | 業務 | テスト（なければ規約） | 中〜大規模で最も多い | eladmin、spring-restbucks、ruoyi-vue-pro（モジュール内） |
| 4 | ヘキサゴナル | 役割（adapter／application） | テスト | 業務が 1 つの小さなサービス | buckpal（第 2 版） |
| 5 | クリーン／オニオン | 同心円の層（core／entrypoints など） | Maven／Gradle モジュールかテスト | 業務が 1 つでドメインが厚いサービス | clean-architecture-example、realworld |
| 6 | 業務 × ヘキサゴナル（Sliced Onion） | 業務 | テスト | 複数業務でそれぞれのドメインが厚い | buckpal（第 1 版）、ddd-by-examples/library |
| 7 | Spring Modulith のモジュール構成 | 業務（＝アプリケーションモジュール） | `ApplicationModules.verify()` | 中〜大規模のモジュラーモノリス | spring-modulith の example、spring-modular-monolith |
| 8 | マルチモジュール | ビルドモジュール（技術または業務） | コンパイル時の依存関係 | 大規模、チーム分割、部分的な再利用 | thingsboard（技術）、ruoyi-vue-pro（業務） |

以下、パターンごとにツリー例・メリデメ・出典をまとめる。ツリーは EC を題材にした最小例である。

### 1. レイヤー別（package by layer）

```text
com.example.shop
├─ controller/   OrderController, CustomerController
├─ service/      OrderService, CustomerService
├─ repository/   OrderRepository, CustomerRepository
├─ entity/       Order, Customer
└─ dto/          OrderDto, CustomerDto
```

- メリット：置き場所に迷わない。新人やコード生成ツールと相性がよい。
- デメリット：1 機能の変更が全パッケージに散る。他レイヤーから呼ぶために全クラスが `public` になり、注文の Service が会員の Repository を直接呼ぶような依存をコンパイラが止められない。規模が大きくなると `service/` の中を結局業務で切ることになる。
- 採用例：JHipster の生成コード（`domain/` `repository/` `service/` `web/rest/`）、mall（Maven モジュールの中で `controller/` `dao/` `service/`）。
- Simon Brown は、全型が `public` だとどのアーキテクチャも構文上同じに見え、意図しない依存を作れてしまうと指摘している。

### 2. 機能別（package by feature、フラット）

```text
com.example.shop
├─ ShopApplication.java
├─ customer/   Customer, CustomerController, CustomerService, CustomerRepository
└─ order/      Order, OrderController, OrderService, OrderRepository
```

- メリット：1 機能のコードが 1 か所に集まる。機能の外に見せないクラス（Repository など）を package-private にでき、コンパイラが境界を守ってくれる唯一の形である。
- デメリット：機能が大きくなると 1 パッケージに数十クラスが並ぶ。機能をまたぐ処理の置き場所に判断が要る。
- 採用例：Spring Boot Reference「Structuring Your Code」の典型例そのもの。spring-petclinic も `owner/` `vet/` に共通基底クラスの `model/` と横断的な `system/` を足した形だ。
- Drotbohm は 2013 年の「Whoops! Where did my architecture go」でレイヤーのパッケージを取り除いて業務のスライスで切り、スライスの公開 API をできるだけ小さくするよう勧めている。

### 3. 機能 × レイヤー（機能の内側でレイヤーを切る）

```text
com.example.shop
├─ customer/
│  ├─ web/          CustomerController
│  ├─ service/      CustomerService
│  └─ repository/   CustomerRepository
└─ order/
   ├─ web/
   ├─ service/
   ├─ repository/
   └─ domain/       Order, OrderLine
```

- メリット：機能別のまとまりを保ったまま、大きな機能の内部も整理できる。レイヤー別に慣れたチームでも移りやすい。
- デメリット：サブパッケージ間で参照するために `public` が増え、package-private の保護が効かなくなる。他機能の `repository/` を直接呼ぶ違反をテストで検出する仕組みが要る。
- 採用例：eladmin（`modules/<業務>/rest` `service` `repository` `domain`）、spring-restbucks（`order/` の中で Web だけ `order/web/` に分離）、ruoyi-vue-pro（業務ごとの Maven モジュールの中で `controller/` `service/` `dal/`）。
- Philipp Hauer（2020 年）は機能別を基本とし、大きなコードベースでは機能パッケージをモジュールとして扱い、`api` と `internal` で公開範囲を分けることを勧めている。

### 4. ヘキサゴナル（ports and adapters）

```text
com.example.shop
├─ adapter/
│  ├─ in/web/            OrderController
│  └─ out/persistence/   OrderPersistenceAdapter, OrderJpaEntity
├─ application/
│  ├─ port/in/           PlaceOrderUseCase
│  ├─ port/out/          LoadOrderPort, SaveOrderPort
│  └─ service/           PlaceOrderService
└─ domain/               Order
```

- メリット：ドメインとユースケースが Web や DB を知らずに済む。外部との接点（ポート）が型として明示され、アダプターを差し替えやすい。
- デメリット：ポートのインターフェースとマッピングのボイラープレートが増える。このまま複数の業務を入れると、1 階層目が役割で切られたレイヤー別と同じ問題が出る。
- 採用例：Tom Hombergs のサンプル buckpal（第 2 版のコード、2023 年）。業務が `account` 1 つだけなので、役割を 1 階層目に置いている。
- 原典は Alistair Cockburn の Hexagonal Architecture。

### 5. クリーンアーキテクチャ／オニオンアーキテクチャ

```text
com.example.shop
├─ core/
│  ├─ entity/            Order
│  └─ usecase/placeorder/ PlaceOrder, OrderGateway（インターフェース）
├─ entrypoints/rest/     OrderEndpoint
├─ dataproviders/db/     OrderDatabaseProvider
└─ configuration/        Spring の Bean 定義
```

- ヘキサゴナルと同じく「依存は内側（ドメイン）へ向ける」考え方で、層の名前と数が違う変種である。オニオンは Jeffrey Palermo（2008 年）、クリーンは Robert C. Martin（2012 年のブログ）が提唱した。
- メリット：ドメインとユースケースを最も強く外部から隔離できる。上の例のように各層を Maven／Gradle モジュールに分けると、依存の向きをコンパイラが保証する。
- デメリット：層が増えるぶん、ヘキサゴナルよりさらにボイラープレートが増える。1 階層目が層なので、複数業務ではパターン 4 と同じ問題が出る。
- 採用例：mattia-battiston/clean-architecture-example（`core` `entrypoints` `dataproviders` `configuration` を別 Gradle モジュールにしている。最終更新 2016 年）、gothinkster/spring-boot-realworld-example-app（`core/` `application/` `infrastructure/` `api/`）。
- Spring Modulith は jMolecules がクラスパスにあれば、各モジュールの内側でヘキサゴナル・オニオン・レイヤードの依存ルールを検証できる。

### 6. 業務 × ヘキサゴナル（Sliced Onion）

```text
com.example.shop
├─ order/
│  ├─ adapter/in/web/
│  ├─ adapter/out/persistence/
│  ├─ application/port/
│  └─ domain/
└─ customer/
   ├─ adapter/...
   └─ domain/
```

- パターン 4・5 を業務ごとに持たせる形で、1 階層目が業務、2 階層目が役割になる。
- メリット：業務ごとにドメインを隔離しつつ、業務同士の境界も見える。ドメインが薄い業務は内側を単純にしてよい（業務ごとに内部構造を変えられる）。
- デメリット：構造が深くなる。業務間で何を公開するかをテストで守らないと、`order` から `customer.adapter` を直接呼ぶような違反が起きる。
- 採用例：buckpal の第 1 版向けコード（2021 年、`account/adapter/in/web`、`account/application/port/in`、`account/domain`）、ddd-by-examples/library（`catalogue/` と `lending/` を境界づけられたコンテキストとして分け、`lending/patron/{model,application,infrastructure}` と集約 → 役割の順でネスト。ロジックの薄い `catalogue` は内部を分けていない）。
- Drotbohm は 2023 年の「Sliced Onion Architecture」で、オニオンやヘキサゴナルはドメインを 1 つの不透明な塊として扱っていると批判し、ドメインごとにオニオンを持たせてモジュールにする形を勧めている。Hombergs も、機能別に切るだけだとアーキテクチャが見えにくくなると指摘しており、第 1 版のコードは業務 → 役割の順でネストしていた。

### 7. Spring Modulith のモジュール構成

```text
com.example.shop
├─ ShopApplication.java
├─ order/                    ← アプリケーションモジュール（直下が公開 API）
│  ├─ OrderManagement.java   公開
│  ├─ OrderCompleted.java    公開（イベント）
│  ├─ spi/                   @NamedInterface で追加公開
│  └─ internal/              他モジュールから参照禁止
└─ inventory/
   ├─ InventoryManagement.java
   └─ InventoryInternal.java  package-private
```

- メインクラスのパッケージの直下のサブパッケージを、それぞれアプリケーションモジュールとみなす。モジュール直下のパッケージが公開 API で、その下のサブパッケージは内部扱いになる。追加で公開したいサブパッケージは `@NamedInterface` を付ける。
- `ApplicationModules.of(ShopApplication.class).verify()` を 1 本テストに書くと、モジュール間の循環と内部パッケージへの参照で失敗する。`@ApplicationModule(allowedDependencies = ...)` で依存してよいモジュールを絞ることもできる。
- モジュール間の連携はイベントを既定の方法とし、そのための `@ApplicationModuleListener` を用意している。ほかに、モジュール単位の結合テスト（`@ApplicationModuleTest`）やドキュメント生成も付いてくる。
- モジュールの内側はパターン 2・3・6 のどれでもよい。既存アプリの移行用に、内部も公開扱いにする Open モジュール（`@ApplicationModule(type = Type.OPEN)`）がある。公式は、完全にモジュール化されたアプリで Open モジュールを使うのは分割がうまくいっていない兆候だとしている。
- 採用例：spring-modulith 本体の example-full（`order/` `inventory/`、`order/internal/`）、Drotbohm の spring-restbucks、sivaprasadreddy/spring-modular-monolith（`catalog/` `orders/` `inventory/` の内側で `domain/` `web/`、公開する型だけ `@NamedInterface`、`common/` は Open モジュール）。
- Spring Modulith の紹介記事（2022 年）は、`@Controller` `@Service` `@Repository` のような技術的な抽象で構造を示すやり方から、コードをドメインに合わせる方向へ移るべきだとしている。

### 8. マルチモジュール（Maven／Gradle）

```text
shop/                        技術で分ける例
├─ shop-domain/
├─ shop-application/
├─ shop-adapter-web/
├─ shop-adapter-persistence/
└─ shop-boot/                main と Bean 定義

shop/                        業務で分ける例
├─ shop-framework/           共通基盤
├─ shop-module-order/
├─ shop-module-member/
├─ shop-module-payment/
└─ shop-server/              全モジュールを束ねて起動
```

- パッケージではなくビルドの単位で分ける。モジュール間の依存は `pom.xml`／`build.gradle` に書いたものしか通らないので、境界をコンパイル時に強制できる。
- 技術で分ける形はパターン 4・5 をビルドで強制するためのもの、業務で分ける形はパターン 3・7 をビルドで強制するためのものである。
- メリット：境界違反がコンパイルエラーになる。業務単位で別チームが持つ、一部モジュールだけ別アプリで再利用する、といった運用ができる。
- デメリット：ビルド設定とモジュール間の依存管理の手間が大きい。境界を後から動かすコストが高いので、境界が固まる前に分けると苦しくなる。
- 採用例：thingsboard（`application` `common` `dao` `rule-engine` `transport` など技術・部品で分割）、ruoyi-vue-pro（`yudao-module-member` `yudao-module-trade` `yudao-module-pay` など業務で分割し、`yudao-server` で束ねる）、buckpal の 2019 年版（`buckpal-application` `adapters/buckpal-web` `adapters/buckpal-persistence`）、FTGO（サービスごとに `*-service` と `*-service-api` を分ける）。

### さらにネストするときの 3 つの順序

パターン 3・6・7 の内側は、さらに深くできる。実在 OSS には、ネストする順序で次の 3 通りがあった。

```text
A. 業務 → サブ業務 → 役割（レイヤー）
billing/
├─ invoice/
│  ├─ web/          InvoiceController
│  ├─ application/  IssueInvoiceService
│  └─ domain/       Invoice
└─ address/
   ├─ web/
   └─ domain/       BillingAddress

B. 業務 → 役割 → サブ業務
billing/
├─ controller/
│  ├─ invoice/
│  └─ address/
├─ service/
│  ├─ invoice/
│  └─ address/
└─ dal/
   ├─ invoice/
   └─ address/

C. 業務 → 役割 → ユースケース（vertical slice 寄り）
billing/
├─ application/
│  ├─ issueinvoice/   IssueInvoiceCommand, IssuingInvoice
│  └─ changeaddress/
└─ domain/
```

| 順序 | 採用例 | 向く場面 | 注意点 |
| --- | --- | --- | --- |
| A：業務 → サブ業務 → 役割 | ddd-by-examples/library（`lending/patron/{model,application,infrastructure}`、`lending/book/...`）、Spring Modulith の nested module | サブ業務ごとにルールや担当が分かれる大きな業務 | サブ業務同士の参照のために `public` が増える。サブ業務の境界も守りたいなら nested module にする |
| B：業務 → 役割 → サブ業務 | ruoyi-vue-pro の取引モジュール（`trade/controller/admin/order`、`trade/service/order`、`trade/dal/...`）、eladmin（`modules/<業務>/service/impl`） | 業務の中身が CRUD 中心で、レイヤー別に慣れたチーム | 1 つのサブ業務の変更が役割パッケージをまたいで散る。業務の中で「レイヤー別」の問題が再発する |
| C：業務 → 役割 → ユースケース | ddd-by-examples/library（`lending/patron/application/hold`、`.../checkout`）、clean-architecture-example（`core/usecase/exchange/getcapacity`） | ユースケースごとに入出力の型が多いアプリケーション層 | ユースケースが増えると兄弟パッケージが大量に並ぶ |

- ネストの深さ（ルートパッケージから一番深いクラスまでの階層数）は、Spring 公式サンプルで 1〜2（petclinic は最大 1、spring-restbucks は最大 2）、DDD サンプルや大きな管理画面系で 3〜4（library・eladmin は最大 4）だった。ruoyi-vue-pro は Maven モジュールのパッケージからさらに最大 6 階層ある。業務・サブ業務・役割の 3 段（＋ DTO などの 1 段）あたりが実用上の上限と見てよい。
- Java のパッケージは階層構造ではない。`billing.invoice` と `billing` は言語上は無関係な別パッケージなので、1 段ネストするたびに、親や兄弟から使う型を `public` にする必要がある。深くするほど、コンパイラで守れる範囲は減る。
- Spring Modulith は既定では 1 階層目だけをモジュールとして扱い、その下はすべてモジュールの「内部」になる。内部同士（`billing.invoice` と `billing.address`）の参照は検証の対象外だ。サブ業務の境界も守りたいなら、Spring Modulith 1.3 以降の nested module を使う。サブ業務のパッケージの `package-info.java` に `@ApplicationModule` を付けると、そのパッケージはネストしたモジュールになり、親モジュールとその中の兄弟からしか使えなくなる。親モジュールの外へ見せたいサブパッケージは `@NamedInterface` で公開する。
- 指針としては、まず 1 階層目の業務でフラットに置き、クラスが増えて見通しが悪くなった業務だけ A の順序でサブ業務に分ける。B は既存のレイヤー別に慣れたチームの妥協案として現実に多いが、業務の中にレイヤー別を持ち込む形なので、新しく作るなら A を選ぶ。

### 何が主流か

- 規範：Spring Boot 公式（典型例が機能別、構造の強制には Spring Modulith）、Spring チーム（Drotbohm）、Simon Brown、Hombergs はそろって「1 階層目を業務で切る」側である。レイヤー別を推す一次資料は見つからなかった。
- 実態：観察した OSS のうち、Spring 公式と Spring Modulith 周辺はすべて 1 階層目が業務だった。大きな実プロダクトでは、業務ごとにパッケージや Maven モジュールを分け、内側でレイヤーを切る形（パターン 3・8）が目立つ。最上位レイヤー別は生成ツールの出力と、Service と Mapper が中心の管理画面・EC 系に残っている。これは「[Java のドメイン型は不変条件を持つのが流派を問わない合意で、分かれるのは振る舞いの置き場所だけ](./domain-types-carry-invariants-and-behavior.md)」で見た、データだけのエンティティと太い Service が集中していた層と重なる。
- 普及率の統計は見つからなかったので、実態は OSS の観察で代用している。

### 補足：同じ概念が業務ごとに別物になるときの置き場所

- EC の「配送先住所」と「請求先住所」のように、同じ名前でも業務によって付随する項目やルールが違う概念は、1 階層目を業務で切るパターン（2・3・6・7）なら置き場所が素直に決まる。`ShippingAddress` は `order/`、`BillingAddress` は `payment/` に置き、郵便番号や都道府県のような業務横断の値だけを小さな `shared/` に置く。
- 実際の EC（mall、ruoyi-vue-pro）も、会員の住所帳は会員側が持ち、注文には受取人と住所を値としてコピーしている。DDD ではこれを境界づけられたコンテキストごとに別のモデルを持つ例として扱う（Fowler「BoundedContext」）。

## 指針

1. 何も決まっていなければパターン 2（機能別フラット）で始める。メインクラスをルートパッケージに置き、1 階層目は「注文」「会員」「決済」のような業務の言葉で切る。`controller/` や `service/` を 1 階層目に作らない。
2. 機能が大きくなったら内側を分ける。ドメインが薄い機能はパターン 3（内側でレイヤー）、ドメインが厚い機能はパターン 6（内側でヘキサゴナル）にする。業務ごとに内部構造が違ってよい。
3. サブパッケージを切った時点で package-private の保護は効かなくなるので、パターン 7 の Spring Modulith を入れて `verify()` のテストを CI で回す。Spring Modulith を入れないなら ArchUnit で同じルールを書く。
4. ヘキサゴナルやクリーンを 1 階層目に置く（パターン 4・5）のは、業務が 1 つしかない小さなサービスに限る。複数業務を入れるとレイヤー別と同じ状態に戻る。
5. パターン 8 のマルチモジュールは、チーム分割・部分的な再利用・コンパイル時の強制が本当に要るようになってからにする。先にパッケージ（とテスト）で境界を固め、それをビルドモジュールに写すほうが手戻りが少ない。
6. 1 階層目に `common/` や `shared/` を作るなら、業務ロジックを入れず、業務横断の値型と技術的な設定だけにする。
7. 既存のレイヤー別アプリは、新しい機能から機能パッケージで作り、古い部分は Spring Modulith の Open モジュールで囲って段階的に移す。

## まとめ

フォルダ構造のパターンは多いが、違いは「1 階層目を技術で切るか業務で切るか」と「境界を何で守るか」の 2 つに集約される。公式・Spring チーム・設計書籍の著者はそろって業務で切る側で、実プロダクトもその内側をレイヤーや役割で分ける形が多い。

## 参考

- [Structuring Your Code（Spring Boot Reference）](https://docs.spring.io/spring-boot/reference/using/structuring-your-code.html)
- [Fundamentals（Spring Modulith Reference）](https://docs.spring.io/spring-modulith/reference/fundamentals.html)
- [Verifying Application Module Structure（Spring Modulith Reference）](https://docs.spring.io/spring-modulith/reference/verification.html)
- [Introducing Spring Modulith（spring.io blog, 2022）](https://spring.io/blog/2022/10/21/introducing-spring-modulith)
- [Whoops! Where did my architecture go（Oliver Drotbohm, 2013）](https://odrotbohm.github.io/2013/01/whoops-where-did-my-architecture-go)
- [Sliced Onion Architecture（Oliver Drotbohm, 2023）](https://odrotbohm.github.io/2023/07/sliced-onion-architecture)
- [Modular Monoliths（Simon Brown, GOTO Berlin 2018 スライド）](https://files.gotocon.com/uploads/slides/conference_12/515/original/gotoberlin2018-modular-monoliths.pdf)
- [Get Your Hands Dirty on Clean Architecture: Organizing by feature（Tom Hombergs）](https://packtpub.com/en-be/product/get-your-hands-dirty-on-clean-architecture-9781839211966/chapter/organizing-code-3/section/organizing-by-feature-ch03lvl1sec14)
- [Package by Feature（Philipp Hauer, 2020）](https://phauer.com/2020/package-by-feature/)
- [Hexagonal Architecture（Alistair Cockburn）](https://alistaircockburn.com/Articles/Hexagonal-Architecture)
- [The Onion Architecture: part 1（Jeffrey Palermo, 2008）](https://jeffreypalermo.com/2008/07/the-onion-architecture-part-1/)
- [The Clean Architecture（Robert C. Martin, 2012）](https://blog.cleancoder.com/uncle-bob/2012/08/13/the-clean-architecture.html)
- [BoundedContext（Martin Fowler, 2014）](https://martinfowler.com/bliki/BoundedContext.html)
- [spring-projects/spring-petclinic](https://github.com/spring-projects/spring-petclinic)
- [spring-projects/spring-modulith（examples）](https://github.com/spring-projects/spring-modulith/tree/main/spring-modulith-examples)
- [odrotbohm/spring-restbucks](https://github.com/odrotbohm/spring-restbucks)
- [sivaprasadreddy/spring-modular-monolith](https://github.com/sivaprasadreddy/spring-modular-monolith)
- [ddd-by-examples/library](https://github.com/ddd-by-examples/library)
- [thombergs/buckpal](https://github.com/thombergs/buckpal)
- [mattia-battiston/clean-architecture-example](https://github.com/mattia-battiston/clean-architecture-example)
- [gothinkster/spring-boot-realworld-example-app](https://github.com/gothinkster/spring-boot-realworld-example-app)
- [jhipster/jhipster-sample-app](https://github.com/jhipster/jhipster-sample-app)
- [macrozheng/mall](https://github.com/macrozheng/mall)
- [elunez/eladmin](https://github.com/elunez/eladmin)
- [YunaiV/ruoyi-vue-pro](https://github.com/YunaiV/ruoyi-vue-pro)
- [thingsboard/thingsboard](https://github.com/thingsboard/thingsboard)
- [microservices-patterns/ftgo-application](https://github.com/microservices-patterns/ftgo-application)
