---
title: テストピラミッドは検出したい故障と実行コストから組み立てる
sidebar_label: テストピラミッドと CI
sidebar_position: 49
tags: [testing, test-pyramid, ci-cd, testing-strategy]
---

## TL;DR

- テストピラミッドは、素早く原因を絞れる小さなテストを厚くし、広い経路も要所に残す考え方だ。
- 割合を先に決めず、どの故障をどこで止められるか、失敗したら誰が調べるかを確認する。

## 概要・対象

送料無料の仕様を変更した。ブラウザで全金額を入力してもよいが、失敗したときに金額計算、通信、表示のどこが原因か分かりにくい。

## 仕組み・仕様

| 発見したい故障 | 最初に置く検査 | さらに必要な範囲 |
| --- | --- | --- |
| 5,000 円で送料が付く | 単体で境界値を照合 | 割引後の額を渡す結合検査 |
| 金額が保存時に変わる | 実 DB へ保存して再取得 | API の応答形式 |
| 支払前後で表示額が変わる | 画面をまたいだ E2E | 代表的な端末と幅 |
| 配備先だけ設定が違う | 配備直後のスモーク | 失敗時の停止と切り戻し |

例として、PR で静的解析、単体、契約、重要な結合テストを回す。検証環境へ配備したらスモークを先に通し、主要 E2E を続ける。定期実行では長い探索や耐久試験を補う。性能変更の影響が大きい PR では負荷試験を前倒しする。

## 使いどころ・注意点

故障が E2E で初めて見つかったら、より狭い範囲で同じ原因を再現できるか試す。複数サービスを通さないと発生しない故障はその境界に残す。

カナリアリリースは一部に新版を配り旧版と指標を比べるリリース戦略だ。検証環境で行うスモークと目的が異なるため、実トラフィックでの異常を検知した場合の判断も別に定める。

[テストの種類と使い分け一覧](./testing-guide.md) ｜ [スモークテスト](./smoke.md) ｜ [不安定なテスト（flaky test）](./flaky.md) ｜ [単体テスト](./unit.md)

## 参考

- [Ham Vocke — The Practical Test Pyramid](https://martinfowler.com/articles/practical-test-pyramid.html)
- [Google Testing Blog — Just Say No to More End-to-End Tests](https://testing.googleblog.com/2015/04/just-say-no-to-more-end-to-end-tests.html)
- [Google SRE Workbook — Canarying Releases](https://sre.google/workbook/canarying-releases/)
