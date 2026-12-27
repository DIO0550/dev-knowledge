---
title: 単体テストの単位は独立して確かめたい振る舞いで決める
sidebar_label: 単体テスト
sidebar_position: 7
tags: [testing, unit-testing, typescript]
---

## TL;DR

- 単体テスト（unit test）は、選んだ小さな単位の振る舞いを周囲から切り離して調べる。
- 1 クラスに限定する必要はない。どの依存が実行結果や速度を不安定にするかで境界を決める。

## 概要・対象

注文金額が 5,000 円以上なら送料無料、それ以外は 500 円とする。ここで知りたいのは配送料の規則だ。ログインや配送会社との通信が失敗しても、この規則の正誤を判断できるようにしたい。

## 仕組み・仕様

```ts
import { test } from 'node:test'
import assert from 'node:assert/strict'

function shipping(subtotal: number) {
  return subtotal >= 5000 ? 0 : 500
}

test('送料無料になる最初の金額は 5000 円', () => {
  assert.equal(shipping(4999), 500)
  assert.equal(shipping(5000), 0)
})
```

金額を値オブジェクトに置き換えても、メモリ内で決定的に計算できるなら、一緒に動かす選択がある。逆に現在時刻で料金が変わるなら、判定時刻を引数で固定する。

関数の内側で比較を何回行ったかを検証すると、利用者に同じ送料が返ってもリファクタリングで壊れる。金額やエラーといった境界の出力を優先する。

## 使いどころ・注意点

JSTQB のコンポーネントテストはこのレベルを指す。画面開発では UI 部品を描画するテストもコンポーネントテストと呼ぶため、対象名を添える。

割引前と割引後のどちらを呼び出し元が渡すかは、関数単体の成功からは分からない。[Spring のサービスを単体で試す例](../java/testing/spring-boot-classicist-fast-service-test.md)も参照。

[テストの種類と使い分け一覧](./testing-guide.md) ｜ [結合・統合テスト](./integration.md) ｜ [テストダブル](./doubles.md) ｜ [プロパティベーステスト](./property.md)

## 参考

- [JSTQB Foundation Level v4.0.J02（第 2〜4 章、テストレベルと技法）](https://jstqb.jp/dl/JSTQB-SyllabusFoundation_VersionV40.J02.pdf)
- [Martin Fowler — Unit Test](https://martinfowler.com/bliki/UnitTest.html)
