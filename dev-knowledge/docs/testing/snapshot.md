---
title: スナップショットテストはレビューできる範囲だけを基準として保存する
sidebar_label: スナップショットテスト
sidebar_position: 28
tags: [testing, snapshot-testing, jest, regression-testing]
---

## TL;DR

- スナップショットテストは、値を比較可能な形にして保存し、以降の実行結果と照合する。
- 保存範囲を意味のある単位に絞る。初回の保存と差分更新には期待値のレビューが必要だ。

## 概要・対象

請求書の見出し、明細の順序、通貨表記をまとめて確認したい。発行時刻や採番 ID まで保存すると、関係のない差分が毎回発生する。

## 仕組み・仕様

Jest では比較対象を選び、期待する小さな構造をテスト内に記録できる。`invoice` は生成した請求書とする。

```ts
expect({
  heading: invoice.heading,
  rows: invoice.rows.map(row => row.label),
}).toMatchInlineSnapshot(`
{
  "heading": "請求明細",
  "rows": [
    "商品",
    "送料",
    "合計",
  ],
}
`)
expect(invoice.total).toBe(5500)
```

行の削除や入れ替えは差分で分かる。金額は別の明示的な検査を置き、書式変更と同時に誤って承認しにくくする。

## 使いどころ・注意点

初回に記録した出力が正しい保証はない。仕様変更時は意図した行だけ変わったか確認し、失敗を消すための一括更新は避ける。時刻が仕様なら除去せず時計を固定する。

この例では同じ文字列のまま起きる折り返しや重なりは拾えない。描画結果の差は画像比較で調べる。

[テストの種類と使い分け一覧](./testing-guide.md) ｜ [ビジュアルリグレッションテスト（VRT）](./visual.md) ｜ [特性テスト](./characterization.md)

## 参考

- [Jest — Snapshot Testing](https://jestjs.io/docs/snapshot-testing)
- [Michael Feathers — Characterization Testing](https://michaelfeathers.silvrback.com/characterization-testing)
