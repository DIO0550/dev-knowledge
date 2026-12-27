---
title: 値オブジェクトにはその値が常に守るルールを持たせる
sidebar_label: 値オブジェクトが守るルール
tags: [ddd, domain-modeling, value-object, invariant, typescript]
---

## TL;DR

- 値オブジェクトは値の等しさで区別する。生成を拒否したり、計算して新しい値を返したりするドメインロジックも持てる。
- 同じ値が状況によって許されたり禁止されたりするなら、判断に必要な情報を持つ側にルールを置く。明細の数量が正しくても、注文全体が上限を超えることはある。
- 生成時と計算後に同じ条件を通す。入力画面、ファイル読み込み、複製のどこから来ても、確定した値の意味を揃えられる。

## 背景・射程

注文の明細に「2 個」と入力したとする。別の明細の「2 個」と取り替えても数量の意味は変わらない。どの明細を変更したかは重要なので、明細には ID が要る。このとき数量は値オブジェクトで、明細はエンティティとして扱える。

では「個数が多すぎる」というエラーはどちらが返すのか。次の三つの仕様は、同じ入力欄でエラーになっても、変更するコードが異なる。

## 判断軸・比較

| この例での仕様 | 判定に要るもの | ルールを置く先 | そこに置く理由 |
| --- | --- | --- | --- |
| 1 明細の個数は 1〜99 の整数 | 個数だけ | `LineQuantity.create` | どの明細でも 100 個という値は作れない |
| 注文全体で 120 個まで | 変更対象と他の明細 | `Order.changeQuantity` | 80 個は単独なら有効でも、他に 50 個あれば変更できない |
| 出荷時に引当可能な在庫が必要 | 商品、倉庫、要求数、最新の在庫 | 在庫を管理する側の引当処理 | 数量の生成後にも在庫は変わる。確保と一緒に判定する |

### 生成時だけ正しくても、足した後に壊れる

明細をまとめる操作を考える。片方が 60 個、もう片方が 50 個なら、どちらも正しい。まとめた結果の 110 個は 1 明細に収まらない。ここでは勝手に 99 個に切り詰めると注文内容が変わるので、操作を失敗させる。

```ts
declare const lineQuantity: unique symbol
type LineQuantity = number & { readonly [lineQuantity]: true }

type Result<T> =
  | { ok: true; value: T }
  | { ok: false; error: "invalid-line-quantity" }

function create(value: number): Result<LineQuantity> {
  if (!Number.isInteger(value) || value < 1 || value > 99) {
    return { ok: false, error: "invalid-line-quantity" }
  }
  return { ok: true, value: value as LineQuantity }
}

const LineQuantity = {
  create,
  add(a: LineQuantity, b: LineQuantity): Result<LineQuantity> {
    return create(a + b)
  },
}
```

TypeScript では型と同名のオブジェクトに生成関数と演算をまとめられる。ここでは実行時の値が数値なので、同じ個数は `===` で等しい。型の印はコンパイル時にしか効かない。型アサーションは検証を終えた箇所に限り、外部入力の型と形式は境界で確認する。

### 110 個を拒否するのはどこか

次の二つは両立する。どの単位に上限を課すかが違うためだ。

| 操作 | 明細の判定 | 注文の判定 | 結果 |
| --- | --- | --- | --- |
| 60 個と 50 個を別々に注文する | 両方とも 99 以下 | 合計 110 は 120 以下 | 2 明細で受理 |
| それを 1 明細にまとめる | 110 は 99 を超える | 合計は変わらない | 明細の結合を拒否 |
| 60 個の明細を 80 個に変更する | 80 は 99 以下 | 80 + 50 は 120 を超える | 注文の変更を拒否 |

合計を `LineQuantity` で表すと、最初の注文まで拒否してしまう。注文内では例えば次の純粋関数で変更後の明細一覧を検査する。注文は追加、変更、複製の各操作で、結果を確定する前にこれを呼ぶ。

```ts
function withinOrderLimit(next: readonly LineQuantity[]): boolean {
  const total = next.reduce<number>((sum, quantity) => sum + quantity, 0)
  return total <= 120
}
```

ここでいう集約は、一緒に整合性を保つ範囲を指す。注文が明細を管理するなら、外から明細を直接書き換えられないようにする。合計にも固有の計算が増えたら `OrderTotalQuantity` に切り出せる。全明細から正しく集計して渡す責任は注文に残る。

### 金額でも同じことが起きる

Scott Wlaschin の F# の注文サンプルでは、`Price.create` の範囲は 0〜1,000、`BillingAmount.create` は 0〜10,000 だ。`Price.multiply` は積を再び `Price.create` に通し、`BillingAmount.sumPrices` は合計を `BillingAmount.create` に通す。例えば 600 と 600 の合計は請求額として成立する。合計に個々の価格の上限を適用すると失敗する。

ここで着目するのは、演算の結果が何を表すかである。同じ数値表現を使えても、演算の戻り値に選ぶ型で、次に検査する条件が決まる。

## 指針

1. ルールを「何の、どの単位で、いつ守るか」の文にする。「最大 99」だけでは明細、注文、商品別のどれか分からない。
2. 同じ入力で結論が逆になる例を探す。特定の商品だけ 5 個までなら、全商品共通の数量型に 5 を書くと他の商品まで制限する。商品別の購入制限として判定する。
3. 値が正しくても操作が禁止される場合を分ける。確定済み注文の編集禁止は注文の状態で決まり、`LineQuantity.create(2)` は引き続き成功する。
4. テストは「値を作れない」「値は作れるが変更できない」「変更できる」を区別する。失敗した変更で元の注文が保たれることも確かめる。

[座標と図形の例](./point-and-placement-rules.md)では、正しい値でも用途によって採用できないケースを扱う。[フォルダの分け方](./value-object-folder-structure.md)では、この数量型と注文をどこに置くかを扱う。

## 参考

- [Martin Fowler — Value Object](https://martinfowler.com/bliki/ValueObject.html)
- [Microsoft — Design validations in the domain model layer](https://learn.microsoft.com/en-us/dotnet/architecture/microservices/microservice-ddd-cqrs-patterns/domain-model-layer-validations)
- [Domain Modeling Made Functional — Common.SimpleTypes.fs の Price と BillingAmount](https://github.com/swlaschin/DomainModelingMadeFunctional/blob/8153616b1dc0d5a0bb9e965cbe14a46b0dd4f3cf/src/OrderTaking/Common.SimpleTypes.fs#L289-L328)
