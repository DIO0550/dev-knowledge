---
title: 配送先住所と請求先住所は別の型にして各業務モジュールに置き、共有するのは住所の値だけにする
tags: [java, spring-boot, ddd, domain-modeling, project-structure, bounded-context]
---

## TL;DR

- 同じ「住所」でも、配送先は「荷物を誰にどこへ届けるか」、請求先は「誰の名義でどこに請求するか」で、付随する項目・ルール・変更のタイミングが違う。DDD ではこれを境界づけられたコンテキストごとに別のモデルにする典型例として扱う（Fowler は Customer や Product がこの混乱を繰り返し生むと書いている）。
- 実在の EC OSS では、会員の住所帳は会員モジュールが持ち、注文時に受取人・住所を注文側へ値としてコピーする（mall、ruoyi-vue-pro）。配送先と請求先を別の埋め込み型に分ける実装もある（Shopizer の `Delivery` と `Billing`）。1 つの `Address` エンティティを配送・請求の両方から参照する実装（Broadleaf）は、汎用プラットフォームとしての作りだ。
- 推奨形：`ShippingAddress` は注文（または配送）モジュール、`BillingAddress` は決済（請求）モジュールに置く。会員の住所帳エントリを他モジュールから参照せず、注文確定時に値をコピーする。
- 郵便番号の形式や都道府県のような、どの文脈でも意味が変わらない部分だけを `PostalAddress` のような不変の値型として小さな共有パッケージに置き、各モジュールの型はそれを部品として持つ。共有パッケージ（Shared Kernel）は小さく保ち、変更には全利用側の合意が要る前提で扱う。

## 背景・射程

- 対象：Java / Spring Boot のモジュラーモノリス（1 つのデプロイ単位の中で業務ごとにパッケージやモジュールを分ける構成）。パッケージ構成の全体は「[Spring Boot のパッケージは機能（業務のまとまり）で切り、レイヤーはその内側に置く](./spring-boot-package-by-feature-vs-layer.md)」で扱った。
- 問い：EC で「配送先住所」と「請求先住所」は同じ `Address` クラスで共有するのか、機能ごとに別の型を持つのか。共有するならどのパッケージに置くのか。

## 判断軸・比較

### 配送先と請求先で何が違うか

| 観点 | 配送先 | 請求先 |
| --- | --- | --- |
| 住所以外に要るもの | 受取人名、電話番号、配達希望日時、置き配指示 | 請求先名義、会社名・部署、請求書の送付先メール |
| 業務ルール | 配送可能地域か、離島料金がかかるか | カード会社の住所照合、インボイスの宛名 |
| 変わるタイミング | 出荷前なら変更可能、出荷後は確定 | 決済・請求書発行の時点で確定 |
| 関心を持つ業務 | 注文、配送、倉庫 | 決済、請求、経理 |

共通しているのは「郵便番号・都道府県・市区町村・番地」という住所の書式だけで、その意味と周辺の項目とルールは業務ごとに違う。

### DDD の考え方

- Fowler の「BoundedContext」（2014 年）は、大きなドメインを 1 つの統一モデルにするのは現実的でないとし、Customer や Product のような概念は複数のコンテキストに現れ、それぞれで別のモデルになると説明している。
- Evans の『DDD Reference』（2015 年）は、Shared Kernel を「ドメインモデルの一部を明示的な境界で区切って共有する」パターンとし、共有部分は小さく保ち、他チームと相談せずに変えてはいけない特別な部分として扱うよう書いている。共有しない選択肢として Separate Ways（つながりを持たない）も挙げている。
- 値オブジェクトは不変で同一性を持たないので、共有しても壊れにくい。共有してよいのは、どの文脈でも意味と不変条件が同じ値に限られる。

### 実在 OSS の住所の扱い

| リポジトリ | 住所の持ち方 |
| --- | --- |
| macrozheng/mall | 会員の住所帳は `UmsMemberReceiveAddress`。注文 `OmsOrder` は `receiverName` `receiverPhone` `receiverProvince` などを自分の列として持ち、注文生成時に住所帳から値をコピーする。請求書の受取人（`billReceiverPhone` など）も注文の別項目 |
| YunaiV/ruoyi-vue-pro | 会員モジュールが住所帳（`MemberAddressDO`）と公開 API（`MemberAddressApi` と DTO）を持つ。取引モジュールの注文（`TradeOrderDO`）は `receiverName` `receiverMobile` `receiverAreaId` `receiverDetailAddress` を自分で持つ |
| shopizer-ecommerce/shopizer | 共通パッケージに `Delivery` と `Billing` の 2 つの `@Embeddable` を置き、`Order` と `Customer` がそれぞれを埋め込む。項目はほぼ同じだが型と列名は別 |
| BroadleafCommerce/BroadleafCommerce | プロフィールモジュールの `Address` エンティティ 1 つを、配送（`FulfillmentGroup.address`）と決済（`OrderPayment.billingAddress`）の両方が `@ManyToOne` で参照する |
| microservices-patterns/ftgo-application | 共通ライブラリ `ftgo-common` に `Address` と `Money` を置き、注文・配達・レストランの各サービスが使う（Shared Kernel の例） |

- 注文に住所を値としてコピーするのは、購入後に会員が住所帳を書き換えても、過去の注文の届け先が変わってはいけないからだ。会員モジュールのエンティティを注文から参照すると、この性質が壊れるうえモジュール間の結合も強くなる。
- 書式だけを共有する形（FTGO の `Address`、Shopizer の共通パッケージ）と、役割ごとに型を分ける形（Shopizer の `Delivery` と `Billing`、mall の `receiver*` と `billReceiver*`）は両立する。

## 指針

1. 配送先と請求先は、それを使う業務モジュールの型にする。`ShippingAddress` は `order/`（配送が独立した業務なら `shipping/`）、`BillingAddress` は `payment/`（または `billing/`）に置く。名前を `Address` のまま 2 つ作るより、役割を型名にするほうが取り違えない。
2. どの文脈でも意味が変わらない部分だけを、不変の値型として小さな共有パッケージに置く。各モジュールの型はそれを部品として持ち、役割固有の項目と不変条件を足す。

    ```java
    // shared：業務の意味を持たない住所の書式だけ
    public record PostalAddress(PostalCode postalCode, Prefecture prefecture,
                                String city, String line1, String line2) { }

    // order：配送先としての意味と項目を足す
    public record ShippingAddress(RecipientName recipient, PhoneNumber phone,
                                  PostalAddress address) { }

    // payment：請求先としての意味と項目を足す
    public record BillingAddress(String billingName, PostalAddress address) { }
    ```

3. 会員の住所帳は会員モジュールが持つ。注文確定時に住所帳から値を読んで `ShippingAddress` を作り、注文に埋め込む（コピーする）。注文から住所帳のエンティティや ID を参照し続けない。
4. 共有パッケージは Shared Kernel として小さく保つ。業務ルール（配送可能地域の判定など）は入れず、変更するときは全利用モジュールへの影響を確認する。Spring Modulith を使うなら共有パッケージもモジュールとして検出されるので、どこから依存されているかを `verify()` やドキュメント生成で確認できる。
5. 業務ごとに項目がほとんど同じで、ルールの違いも当面ないなら、無理に部品化せず各モジュールに別の record を重複して持つのでもよい（Separate Ways）。共有して後から分けるより、重複から始めて共通部分が固まったら共有するほうが戻しやすい。

## 参考

- [BoundedContext（Martin Fowler, 2014）](https://martinfowler.com/bliki/BoundedContext.html)
- [Domain-Driven Design Reference（Eric Evans, 2015）](https://domainlanguage.com/wp-content/uploads/2016/05/DDD_Reference_2015-03.pdf)
- [Fundamentals（Spring Modulith Reference）](https://docs.spring.io/spring-modulith/reference/fundamentals.html)
- [macrozheng/mall](https://github.com/macrozheng/mall)
- [YunaiV/ruoyi-vue-pro](https://github.com/YunaiV/ruoyi-vue-pro)
- [shopizer-ecommerce/shopizer](https://github.com/shopizer-ecommerce/shopizer)
- [BroadleafCommerce/BroadleafCommerce](https://github.com/BroadleafCommerce/BroadleafCommerce)
- [microservices-patterns/ftgo-application](https://github.com/microservices-patterns/ftgo-application)
