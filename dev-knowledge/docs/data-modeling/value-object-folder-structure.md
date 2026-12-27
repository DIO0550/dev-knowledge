---
title: 値オブジェクトは意味と変更理由が同じものを近くに置く
sidebar_label: 値オブジェクトのフォルダ分け
tags: [ddd, domain-modeling, value-object, folder-structure, typescript]
---

## TL;DR

- 注文だけで使う数量は `domains/order/` から始める。図形、選択範囲、ガイドが同じ図面座標を使うなら `domains/geometry/` にまとめる。
- 共有する前に、同じ入力を受け付けるか、同じ演算を許すか、一方の仕様変更をもう一方にも適用したいかを確認する。
- 型の形だけが同じなら別々に定義してよい。複数の型に共通する計算だけを関数として切り出す方法もある。

## 背景・射程

`Point`、`Money`、`DateRange`、`LineQuantity` はいずれも値オブジェクトになり得る。そこで全部を `domains/value-objects/` に入れると、注文の数量上限を変えるときに、注文と数量の実装を別々の場所から探すことになる。反対に、図形ごとに座標を作ると、図面の精度を変更するときに同じ修正を何度も繰り返すことになる。

この二つを見分けるために、三つの問いを順に考える。

| 問い | 例 | 決まること |
| --- | --- | --- |
| 同じ値なら取り替えてよいか | 同じ図面の同じ位置を表す 2 点は交換できる。同じ位置にある 2 枚の付箋は別々に削除できる | 値として比べるか、個体を追跡するか |
| 誰が条件を決めているか | 用紙内に収める条件は文書の仕様、ポインターの吸着距離は操作の仕様、座標の JSON キー名は保存仕様 | どこでルールを守るか |
| どの変更を一緒に反映したいか | 図面座標の精度は図形とガイドで揃える。画面上のカーソルの精度は独立して変えたい | 同じモジュールに置く範囲 |

値オブジェクトであることから直接分かるのは最初の問いだ。残りは製品の仕様を知らなければ決められない。

## 判断軸・比較

### まず、その型を必要とする最小の範囲に置く

| 状況 | 置き場所の例 | 判断の決め手 |
| --- | --- | --- |
| 1 機能の中だけで使う | `domains/order/LineQuantity.ts` | 受注明細の仕様を読むときに上限も見つかる |
| 関連する複数の概念が使う | `domains/geometry/Point.ts`、`Rect.ts` | 図面の座標系、精度、変換規則を一緒に管理できる |
| 機能をまたぐ同じ意味の値を共有する | `domains/money/Money.ts` | 注文と請求で通貨、最小単位、等価性、加算の条件を揃える合意がある |
| 製品の語彙がなくても仕様を書ける計算 | `lib/geometry/distance.ts` または既存ライブラリ | 数値から距離を求めるだけで、用紙や編集設定を知らずに済む |
| 画面や外部形式に固有の表現 | `editor/viewport/ScreenPoint.ts`、`infra/files/PointDto.ts` | ズームやファイル形式の変更が図面のルールに波及しない |

`domains/` はここでの命名例だ。既存の `domain/` や機能ごとの `features/order/domain/` に読み替えられる。小規模で型が数個なら、一つのファイルに関連する型と関数を並べるだけでも十分だ。

### 注文と在庫が同じ数値を使い始めたら

最初は注文だけで数量を使う。次に在庫機能を追加し、どちらにも個数の入力欄ができた。この時点で共通の `Quantity` を作るべきだろうか。

| 入力 | 注文明細の個数 | 在庫数 |
| --- | --- | --- |
| 0 | 不可。明細の削除は別操作 | 可。欠品を表す |
| 5 | 可 | 可 |
| 100 | 不可。1 明細 99 個まで | 可。倉庫に 100 個置ける |
| 1.5 | 不可。個売り | 不可。個単位で棚卸しする |

共通なのは整数判定だ。ここは `Number.isInteger` を両方から呼べば足りる。`Quantity.create(value, allowZero, max)` とすると、各呼び出し元が正しい引数の組み合わせを覚える必要がある。しかも作った後の型が同じなら、在庫 0 をそのまま注文明細へ渡せてしまう。

```text
domains/
  order/
    Order.ts
    LineQuantity.ts
    LineQuantity.test.ts
  inventory/
    Stock.ts
    StockCount.ts
    StockCount.test.ts
```

注文上限を 199 に緩和する変更では、`LineQuantity` とその仕様を表すテストを直す。在庫のテストを直す必要はない。引当時は、注文の要求数と在庫の残数を別の役割のまま比較する。実装例は [値オブジェクトが守るルール](./value-object-invariants.md) を参照。

### 図形ごとに同じ Point が現れたら

付箋だけの段階なら `domains/note/Point.ts` で足りる。ガイドと選択範囲でも同じ点を使い、三者の位置が厳密に揃う必要が出てきたとする。ガイドが付箋に依存すると、付箋機能を外したときにガイドの座標まで失う。ここで座標を独立した概念として取り出す。

```text
domains/
  geometry/
    Point.ts
    Point.test.ts
    Rect.ts
  note/
    Note.ts
  guide/
    Guide.ts
  selection/
    SelectionBounds.ts
  layout/
    canPlace.ts
editor/
  viewport/
    ScreenPoint.ts
    toDocument.ts
infra/
  files/
    PointDto.ts
    PointMapper.ts
```

依存の向きは、付箋、ガイド、選択範囲から `geometry` に向かう。`geometry` が `Note` や画面の設定を読み始めたら、その操作にどの知識が必要かを見直す。例えば「2 点の距離」は座標だけで計算できるが、「現在の倍率で選択しやすい距離」は表示側で決める。

`Point` に必要なのがライブラリの提供する単位付き座標と演算だけなら、その型をそのまま使える。製品固有の制約を追加する場合は、ライブラリの計算結果から図面用の点を作る箇所で制約を検査する。[座標と配置のコード例](./point-and-placement-rules.md) では変換と配置を分けている。

### 共有を途中までにする選択肢

- **金額**　通貨と最小単位を共有できても、単価と請求総額の上限が違うなら、共通の `Money` から `UnitPrice` と `BillingAmount` をそれぞれ生成する。負の返金額を扱い始めたら、非負の制約をどこに置くか見直す。
- **期間**　宿泊のチェックアウト日は宿泊に含めず、キャンペーンの終了日は対象に含めるとする。同じ 4 月 1 日から 4 月 2 日でも、前者は 1 泊、後者は 2 日間だ。`LocalDate` は共有できるが、終了日を含むかを隠した `DateRange.contains` の共有は危うい。
- **文字列**　氏名と商品名が両方 50 文字まででも、商品名だけ 100 文字に増やせるなら別の型にする。長さを数える処理は、文字の数え方が同じ範囲で共有できる。

### 公開コードでは何をまとめているか

| 実装 | 確認できる配置 | 自分の設計に取り入れるときの見方 |
| --- | --- | --- |
| Domain Modeling Made Functional の F# サンプル | `OrderTaking/Common.SimpleTypes.fs` に `String50`、`UnitQuantity`、`Price`、`BillingAmount` と対応するモジュールが並ぶ | 同じファイルでも型と生成条件は別にできる。`Common` が指すのはこの注文モデル内の共有範囲だ |
| Penpot | `common/src/app/common/geom/` で `point.cljc` と `rect.cljc` を分ける | 共通領域の中でも、関連する演算を幾何という名前で探せる |
| euclid 0.22.14 | ライブラリ側が点や矩形の汎用型を提供し、利用側が単位を指定できる | 演算を再利用しながら、画面と図面を別の型として扱える |

この 3 例からフォルダ名の普及率は分からない。共通する工夫は、同じ場所に置くことと、同じ型として交換できることを区別できる点だ。

## 指針

迷ったら、次の変更依頼を二つ書いてみる。

1. 「この仕様を変えたら、どの利用側も必ず追従してほしいか」。例えば、図面の精度を変えたら付箋とガイドが両方追従するよう、共通の座標型に置く。
2. 「どの利用側は今のままにしたいか」。例えば、画面の吸着距離だけを変えたいなら、図面の座標型にはその設定を持ち込まない。

`common/` や `value-objects/` を使う場合も、誰が参照してよいかを説明できる範囲に絞る。単に利用箇所が 2 か所に増えたことや、ファイルが長くなったことだけで共有範囲を広げる必要はない。

## まとめ

一つの機能で使う型はその機能の近くに置く。複数の機能を同じルールで揃える必要が出たときに、そのルールを表す名前でまとめる。

## 参考

- [Martin Fowler — Bounded Context](https://martinfowler.com/bliki/BoundedContext.html)
- [Martin Fowler — Presentation Domain Data Layering](https://martinfowler.com/bliki/PresentationDomainDataLayering.html)
- [Domain Modeling Made Functional — Common.SimpleTypes.fs](https://github.com/swlaschin/DomainModelingMadeFunctional/blob/8153616b1dc0d5a0bb9e965cbe14a46b0dd4f3cf/src/OrderTaking/Common.SimpleTypes.fs)
- [Penpot — geom ディレクトリ](https://github.com/penpot/penpot/tree/e5613dd5bbf72645c6eae7a45cc6e086578217f4/common/src/app/common/geom)
- [euclid 0.22.14 — 型と単位](https://docs.rs/euclid/0.22.14/euclid/)
