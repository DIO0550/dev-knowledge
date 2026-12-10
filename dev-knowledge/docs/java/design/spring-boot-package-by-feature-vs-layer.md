---
title: Spring Boot のパッケージは機能（業務のまとまり）で切り、レイヤーはその内側に置く
tags: [java, spring-boot, project-structure, architecture, spring-modulith, ddd]
---

## TL;DR

- Spring Boot 公式リファレンスの典型例は機能別（`customer/`、`order/` の中に Controller・Service・Repository・エンティティを同居させる）で、ドメイン単位の構造を強制したいなら Spring Modulith を使えと案内している。Spring チームのサンプルも機能別で、`controller/` `service/` `repository/` を最上位に並べる例は公式側にない。
- Oliver Drotbohm（Spring Data／Spring Modulith のリード）は 2013 年から「業務のスライスで切り、レイヤーは実装の詳細にする」と言い続けており、2023 年の Sliced Onion Architecture でも「ドメインで切ってから、その内側をオニオンにする」としている。
- 実在 OSS では「最上位を機能・業務で切り、内側で `web/` `domain/` `persistence/`（または controller/service/dal）に分ける」ハイブリッドが最も多い。最上位がレイヤー別のままなのはコード生成ツールの出力や、単一モジュールの管理画面・EC 系に残っている。
- 推奨形は「アプリケーションクラス直下の 1 階層目 = 業務のまとまり（モジュール）、2 階層目 = 必要になったら内部の分割」。サブパッケージを切ると Java の package-private で隠せなくなるので、境界は Spring Modulith の `verify()` か ArchUnit のテストで守る。
- ヘキサゴナル／クリーンアーキテクチャは「1 階層目の業務の内側」に適用するものだ。`adapter/` `application/` `domain/` を最上位に置くのは、業務のまとまりが 1 つしかない小さなアプリでだけ成り立つ。

## 背景・射程

- 対象：Spring Boot 4.2.0 / Spring Modulith 2.2.0（2026-12-10 時点の最新リリース）。OSS の観察も同日時点の各リポジトリのデフォルトブランチ。
- 問い：Spring Boot アプリのパッケージを `controller/` `service/` `repository/` のようにレイヤーで横に切るか、`order/` `customer/` のように機能で縦に切ってネストするか。今の主流はどちらで、どこまでネストするか。
- 同じ「住所」でも配送先と請求先で意味が違うようなとき、その型をどのパッケージに置くかは別記事「[配送先住所と請求先住所は別の型にして各業務モジュールに置き、共有するのは住所の値だけにする](./shipping-and-billing-address-per-context.md)」で扱う。
- `@Configuration` の置き場所は「[Spring Boot の Bean 定義は自作クラスをスキャンに任せ @Configuration は機能ごとに小さく分けてメインクラスに設定を書かない](../config/spring-boot-configuration-class-placement.md)」、JPA エンティティとドメインモデルを分けるかは「[JPA エンティティとドメインモデルを分けるかは単一モデルで始めて必要な集約だけ分ける](./jpa-entity-vs-domain-model-separation.md)」で扱った。

## 判断軸・比較

### 3 つの切り方

| 切り方 | 最上位のパッケージ | 得るもの | 払うもの |
| --- | --- | --- | --- |
| レイヤー別（package by layer） | `controller/` `service/` `repository/` `entity/` | 誰でも置き場所に迷わない。生成ツールと相性がよい | 1 機能の変更が全パッケージに散る。他レイヤーから呼ばれるので全クラスが `public` になり、どの機能がどれに依存してよいかをコンパイラが守れない |
| 機能別（package by feature） | `order/` `customer/` `catalog/` | 1 機能のコードが 1 か所に集まる。機能の外に出さないクラスを package-private にできる | 機能が大きくなると 1 パッケージに数十クラスが並ぶ。何をどの機能に入れるかの判断が要る |
| 機能別 ＋ 内部レイヤー（ハイブリッド） | `order/` の下に `web/` `domain/` `persistence/` など | 大きな機能でも内部が整理される。ヘキサゴナルなどの内部構造も表せる | サブパッケージ間の参照のために `public` が増え、package-private の保護が効かなくなる。別の手段で境界を守る必要がある |

### 一次資料の立場

- Spring Boot Reference「Structuring Your Code」は、Spring Boot は特定のレイアウトを要求しないとしたうえで、ルートパッケージにメインクラスを置き、その下に `customer/`（`Customer`・`CustomerController`・`CustomerService`・`CustomerRepository`）と `order/` を並べる例を「典型的なレイアウト」として載せている。冒頭の TIP では、ドメインに基づく構造を強制したいなら Spring Modulith を見るよう案内している。
- Spring Modulith のリファレンスは、メインクラスのパッケージの直下のサブパッケージをそれぞれ「アプリケーションモジュール」とみなす。モジュール直下のパッケージが公開 API で、その下のサブパッケージ（`order.internal` など）は他モジュールから参照してはいけない内部扱いになる。`ApplicationModules.of(Application.class).verify()` は、モジュール間の循環と内部パッケージへの参照を検出して失敗させる。
- Spring Modulith の紹介記事（2022 年）は、`@Controller` `@Service` `@Repository` のような技術的な抽象で構造を示すやり方から、コード構造をドメインに合わせる方向へ移ることで理解しやすく保守しやすいアプリになると書いている。
- Drotbohm は 2013 年の「Whoops! Where did my architecture go」でレイヤーのパッケージを取り除いてスライスで切り、レイヤーは実装の詳細にするよう勧め、スライスの公開 API はできるだけ小さくし、リポジトリなどは package-private で隠すとしている。2023 年の「Sliced Onion Architecture」では、オニオンやヘキサゴナルはドメインを 1 つの不透明な塊として扱っていると批判し、ドメインごとにオニオンを持たせてモジュールにする形（モジュリス）を出発点として勧めている。
- Simon Brown（『Clean Architecture』34 章「The Missing Chapter」の著者）は、全型が `public` だとレイヤー別・機能別・ポートとアダプター・コンポーネント別のどれも構文上同じになり、意図しない依存を作れてしまうと指摘する。アクセス修飾子やモジュール機構やツールで境界を強制せよ、というのが主張の核だ。
- Tom Hombergs（『Get Your Hands Dirty on Clean Architecture』）は、機能別に切るとアーキテクチャが見えにくくなると指摘する。サンプル BuckPal の第 1 版向けコード（2021 年）は `account/adapter/in/web`、`account/application/port/in`、`account/domain` のように「業務（`account`）→ ヘキサゴナルの役割」の順にネストしていた。第 2 版（2023 年）のコードは業務が 1 つしかないため `account/` を外し、`adapter/` `application/` を最上位に置いている。

### 実在 OSS の構成

| リポジトリ | 種別 | 最上位の切り方 | 内側の切り方 |
| --- | --- | --- | --- |
| spring-projects/spring-petclinic | Spring 公式サンプル | 機能（`owner/` `vet/`）＋ 共通基底クラス（`model/`）＋ 横断（`system/`） | なし（機能パッケージ内にフラット） |
| spring-modulith の example-full | Spring 公式サンプル | 機能（`order/` `inventory/`） | 必要なモジュールだけ `internal/` |
| odrotbohm/spring-restbucks | Drotbohm のサンプル（Spring Modulith 使用） | 機能（`order/` `payment/` `drinks/`）＋ 共通（`core/`） | `order/web/` `payment/web/` のように Web だけ分離 |
| sivaprasadreddy/spring-modular-monolith | Spring Modulith のサンプル | 機能（`catalog/` `orders/` `inventory/`）＋ `common/` | `domain/` `web/`、公開する型は `@NamedInterface` |
| ddd-by-examples/library | DDD サンプル | 境界づけられたコンテキスト（`catalogue/` `lending/`）＋ `commons/` | `lending/patron/{model,application,infrastructure}` のように集約 → 役割 |
| thombergs/buckpal | ヘキサゴナルのサンプル | 第 1 版：業務（`account/`）、第 2 版：役割（`adapter/` `application/`） | ポートとアダプター |
| YunaiV/ruoyi-vue-pro | 大規模な管理画面・EC 基盤 | 業務ごとの Maven モジュール（`member` `trade` `pay` など） | 各モジュール内で `controller/` `service/` `dal/` |
| elunez/eladmin | 管理画面基盤 | `modules/<業務>/` | `rest/` `service/` `repository/` `domain/` |
| gothinkster/spring-boot-realworld-example-app | RealWorld 実装 | 役割（`api/` `application/` `core/` `infrastructure/`） | 役割の中で業務（`core/article/` など） |
| jhipster/jhipster-sample-app | コード生成ツールの出力 | レイヤー（`domain/` `repository/` `service/` `web/rest/`） | なし |
| macrozheng/mall | EC（単一モジュール内） | Maven モジュール（管理・店舗・検索）の中でレイヤー（`controller/` `dao/` `service/`） | なし |

- Spring 公式と Spring Modulith 周辺は、例外なく最上位を機能で切っている。
- 大きな実プロダクトでも、業務ごとに Maven モジュールやパッケージを分け、内側でレイヤーを切る形が目立つ。
- 純粋なレイヤー別は、生成ツールの出力（JHipster）と、業務ロジックが薄く Service と Mapper が主役の管理画面・EC 系に残っている。「[Java のドメイン型は不変条件を持つのが流派を問わない合意で、分かれるのは振る舞いの置き場所だけ](./domain-types-carry-invariants-and-behavior.md)」で見た、データだけのエンティティと太い Service が集中していた層と重なる。

### 何が主流か

- 規範（公式・Spring チーム・設計書籍の著者）は機能別でほぼ一致している。レイヤー別を推す一次資料は見つからなかった。
- 実態は「機能 → 内部でレイヤー」のハイブリッドが多い。最上位レイヤー別は今も実務で見かけるが、新しく推奨される形ではない。
- 普及率の統計は見つからなかったので、実態は上の OSS 観察で代用している。

## 指針

1. メインクラスをルートパッケージに置き、1 階層目を業務のまとまりで切る。「EC の注文」「会員」「決済」「カタログ」のように、業務の言葉で名前を付ける。`controller/` や `service/` を 1 階層目に作らない。

    ```text
    com.example.shop
    ├─ ShopApplication.java
    ├─ catalog/
    ├─ customer/
    ├─ order/
    │  ├─ Order.java              // 他モジュールに見せる型はここ
    │  ├─ OrderManagement.java    // 他モジュールから呼ばれる入口
    │  ├─ OrderController.java    // 小さいうちは同居でよい
    │  └─ OrderRepository.java    // package-private にできる
    ├─ payment/
    └─ shared/                    // 業務の意味を持たない値だけを小さく
    ```

2. 機能パッケージが小さいうちはフラットに置き、公開しないクラスは package-private にする。これがコンパイラで境界を守れる唯一の形だ。
3. 機能が大きくなったら内側を分ける。分け方は `web/` `domain/` `persistence/` でも、ヘキサゴナルの `adapter/in/web` `application/port` でもよい。他モジュールに見せない部分は `internal/` などにまとめる。
4. サブパッケージを切った時点で package-private の保護は効かなくなる。Spring Modulith の `ApplicationModules.of(...).verify()` か ArchUnit のテストを入れて、モジュール間の循環と内部への参照を CI で落とす。他モジュールに公開したいサブパッケージは `@NamedInterface` で明示する。
5. 1 階層目に `common/` や `shared/` を作るなら、業務ロジックを入れない。入れてよいのは `Money` や郵便番号のような業務横断の値型と技術的な設定だけで、Rule of Three（3 か所で要るようになってから移す）を目安にする。
6. ヘキサゴナル／クリーンアーキテクチャを採るなら、業務のまとまりの内側に適用する。業務が 1 つしかない小さなアプリ以外で `adapter/` `application/` `domain/` を最上位に置くと、結局すべての業務がレイヤーで横に切られた状態に戻る。
7. 既存のレイヤー別アプリを移すときは、新しい機能から機能パッケージで作り、古い部分は Spring Modulith の Open モジュール（`@ApplicationModule(type = Type.OPEN)`）で段階的に囲う。Open モジュールは移行用で、完全にモジュール化されたアプリで使うのは分割がうまくいっていない兆候だと公式は書いている。

## まとめ

Spring 公式・Spring チーム・設計書籍の著者はそろって「業務で縦に切り、レイヤーは内側の詳細にする」としており、実プロダクトでもその形（内部レイヤー付き）が多い。1 階層目は業務の言葉で切り、ネストしたら Spring Modulith か ArchUnit で境界をテストする。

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
- [spring-projects/spring-petclinic](https://github.com/spring-projects/spring-petclinic)
- [odrotbohm/spring-restbucks](https://github.com/odrotbohm/spring-restbucks)
- [sivaprasadreddy/spring-modular-monolith](https://github.com/sivaprasadreddy/spring-modular-monolith)
- [ddd-by-examples/library](https://github.com/ddd-by-examples/library)
- [thombergs/buckpal](https://github.com/thombergs/buckpal)
- [YunaiV/ruoyi-vue-pro](https://github.com/YunaiV/ruoyi-vue-pro)
- [jhipster/jhipster-sample-app](https://github.com/jhipster/jhipster-sample-app)
- [macrozheng/mall](https://github.com/macrozheng/mall)
