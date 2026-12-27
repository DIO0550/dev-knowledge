---
title: メタモルフィックテストは入力を変えた前後の出力関係を検査する
sidebar_label: メタモルフィックテスト
sidebar_position: 26
tags: [testing, metamorphic-testing, property-based-testing]
---

## TL;DR

- メタモルフィックテストは、入力に決まった変換を施し、前後の出力が満たすべき関係を検査する。
- 変換してもその関係が成り立つ条件を先に定義する。誤った関係は正常な実装を失敗させる。

## 概要・対象

複雑なキャンペーンを含む請求額を手で計算しづらい。ただし、同じ明細の表示順は料金に影響しないと仕様で決まっている。

## 仕組み・仕様

元の注文と、行だけを反転した注文を同じ料金表・日時で見積もる。`quote` は入力を変更しない関数とする。

```ts
const lines = [{ sku: 'A', qty: 1 }, { sku: 'B', qty: 2 }]
const first = quote(lines)
const second = quote([...lines].reverse())
assert.equal(first.total, second.total)
```

1 行目だけに割引を適用する誤りなら商品順によって金額が変わり得る。価格の違う商品を含めて試す。1 行だけの注文や同じ行の反転では実質同じ入力になる。

## 使いどころ・注意点

先着順に割引する仕様にはこの関係を使えない。また常に 0 円を返す実装も通るため、正解が分かる例を併用する。

この方法が決めるのは合否の判定方法だ。元の明細をプロパティベーステストで生成することもできる。別の実装と同じ入力の出力を比べる方法は差分テストに当たる。

[テストの種類と使い分け一覧](./testing-guide.md) ｜ [プロパティベーステスト](./property.md) ｜ [差分テスト](./differential.md)

## 参考

- [Segura ほか — A Survey on Metamorphic Testing](https://idus.us.es/items/a8835a99-987a-4841-8f14-a4a824507ebd)
- [fast-check — What is Property-Based Testing?](https://fast-check.dev/docs/introduction/what-is-property-based-testing/)
