---
title: ミューテーションテストで誤った実装を見抜けるか調べる
sidebar_label: ミューテーションテスト
sidebar_position: 45
tags: [testing, mutation-testing, code-coverage]
---

## TL;DR

- ミューテーションテストは実装に小さな変更を加え、既存のテストがその違いを検出できるかを調べる。
- 生き残った変更は、入力不足・検証不足・振る舞いが同じ変更に分けて考える。

## 概要・対象

正しい式は `subtotal >= 5000` だ。テストでは 4,000 円と 6,000 円で送料を確認しており、分岐カバレッジは十分に見える。

## 仕組み・仕様

まず元のテストが通ることを確認する。ツールが作る変更版をミュータントと呼ぶ。ここでは次の 3 通りを手で考える。

| 変更内容 | 既存のテスト | 判断 |
| --- | --- | --- |
| `>=` を `>` にする | 両方成功 | 生存。5,000 円を加える |
| 無料時の送料を 1 円にする | 6,000 円で失敗 | 検出済み（killed） |
| `>= 5000` を `> 4999` にする | 両方成功 | 整数だけなら等価 |

5,000 円を追加しても「負でない」としか確認しなければ 500 円でも通る。送料 0 円という期待値まで検証する。

## 使いどころ・注意点

Stryker では対象行が実行されない NoCoverage と、実行されても検出されない Survived を区別できる。まず実行の有無、次に入力と期待値を見る。等価な変更を無理に落とすために内部実装へ依存しない。

変更版ごとに検証するコストがある。料金・権限・在庫など判断を誤る影響が大きい部分から始める。

[テストの種類と使い分け一覧](./testing-guide.md) ｜ [ブラックボックス・ホワイトボックスとカバレッジ](./coverage.md) ｜ [境界値分析](./boundary.md)

## 参考

- [Stryker — What is mutation testing?](https://stryker-mutator.io/docs/)
- [Stryker — Mutant states and metrics](https://stryker-mutator.io/docs/mutation-testing-elements/mutant-states-and-metrics/)
