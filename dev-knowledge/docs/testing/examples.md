---
title: パラメータ化テストは入力と期待値の対応を表で残す
sidebar_label: 例示・パラメータ化テスト
sidebar_position: 16
tags: [testing, parameterized-testing, unit-testing, vitest]
---

## TL;DR

- 例示ベーステストは、決めた具体例の結果を照合する。繰り返す手順を共通化し、ケースをデータとして渡す方法がパラメータ化テストだ。
- ケースごとに何を保証するかが読めるようにする。入力の選び方は別途決める。

## 概要・対象

クーポンは小計を超えても請求額が負にならない。「同額」「1 円超過」「通常割引」の違いは具体額の方が説明しやすい。

## 仕組み・仕様

Vitest の `test.each` で行ごとにテストを作る。`payable` は割引後の金額を返す自分の関数とする。

```ts
import { test, expect } from 'vitest'
import { payable } from './payable'

test.each([
  { total: 800, off: 100, due: 700 },
  { total: 800, off: 800, due: 0 },
  { total: 800, off: 801, due: 0 },
])('小計 $total 円から $off 円引くと $due 円', ({ total, off, due }) => {
  expect(payable(total, off)).toBe(due)
})
```

`due` を本体と同じ計算式で作ると計算ミスまで複製する。仕様を決めた人が検算できる固定値にする。行単位で実行すればどの例が壊れたかも残る。

## 使いどころ・注意点

入力が増えたら全組み合わせを手で書く前に、守りたい規則を言葉にする。「割引を増やしても請求額は増えない」は生成した多数の組で検査できる。一方、過去の障害や契約上の代表値は表に残すと意図が消えにくい。

[テストの種類と使い分け一覧](./testing-guide.md) ｜ [プロパティベーステスト](./property.md) ｜ [境界値分析](./boundary.md)

## 参考

- [Vitest — test.each](https://vitest.dev/api/test)
- [fast-check — What is Property-Based Testing?](https://fast-check.dev/docs/introduction/what-is-property-based-testing/)
