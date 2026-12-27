---
title: 差分テストは同じ入力を複数の実装に渡して不一致を絞る
sidebar_label: 差分テスト
sidebar_position: 27
tags: [testing, differential-testing, regression-testing]
---

## TL;DR

- 差分テスト（differential testing）は、共通の仕様を持つ複数の実装に同じ入力を与え、結果を比較する。
- 不一致は調査の入口だ。旧版に誤りがある場合や、両方が誤る場合もある。

## 概要・対象

請求計算を別言語へ移植した。すべての注文で期待額を人が書く代わりに、匿名の合成注文を旧版と新版の両方に渡す。

## 仕組み・仕様

| 入力 | 旧版 | 新版 | 次に調べること |
| --- | --- | --- | --- |
| 100 円の商品 1 個 | 110 円 | 110 円 | 合意例とも一致するか |
| 15 円の商品 2 行、税率 10% | 32 円 | 33 円 | 行ごとか合計後か、切り捨ての単位 |
| 0 円の注文 | 0 円 | エラー | 無料注文を許すか |

2 行目は 1.5 円を各行で切り捨てれば税 2 円、合計 30 円から計算すれば税 3 円だ。仕様を確認した上で該当例を固定し、正しい側を決める。

## 使いどころ・注意点

時刻、乱数、料金表は固定する。採番 ID のような比較対象外の値は除いてよいが、同じ注文への参照関係まで消さない。比較で決済や発送を二重に起こさないよう副作用を切り離す。

旧版を毎回動かせないなら、先に承認済みの出力を保存して比較する手もある。

[テストの種類と使い分け一覧](./testing-guide.md) ｜ [メタモルフィックテスト](./metamorphic.md) ｜ [特性テスト](./characterization.md) ｜ [データ移行テスト](./migration.md)

## 参考

- [William M. McKeeman — Differential Testing for Software](https://www.cs.tufts.edu/comp/150FP/archive/bill-mckeeman/DifferentailTesting.pdf)
- [Michael Feathers — Characterization Testing](https://michaelfeathers.silvrback.com/characterization-testing)
