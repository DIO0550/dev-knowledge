---
title: サニティテストは変更箇所と周辺の確認範囲を明示する
sidebar_label: サニティテスト
sidebar_position: 3
tags: [testing, smoke-testing, regression-testing]
---

## TL;DR

- サニティテスト（sanity testing）を変更周辺に絞った短い確認と呼ぶチームがある。
- 用語だけで依頼せず、どの変更をどこまで確かめ、通過後に何を始めるかを共有する。

## 概要・対象

「送料無料の修正が入ったので sanity をお願い」と言われた。チームがビルドの基本確認全般にこの語を使うか、変更部分に限定するかで、選ぶケースは変わる。ここでは BrowserStack の用例に沿って後者を採用する。

## 仕組み・仕様

送料は 5,000 円以上で無料、未満で 500 円。障害は 5,000 円ちょうどで送料が付くことだった。

| 目的 | 今回の実行内容 | 通過後の判断 |
| --- | --- | --- |
| ビルドのスモーク | 定価商品の注文を保存・参照 | 検証環境を使える |
| 修正の確認 | 元の注文を再現して送料 0 円 | 報告された失敗が消えた |
| 今回のサニティ | 上記の再現と前後 1 円、確認画面と請求明細 | 送料周辺の本検証に進む |
| 広い回帰 | 割引、地域別料金、返金を含む既存シナリオ | 周辺機能への意図しない影響を評価 |

依頼文なら「通常配送で 4,999 / 5,000 / 5,001 円の送料を確認画面と請求明細で比較。1 件でも不一致なら配布を保留」と書ける。

## 使いどころ・注意点

同じケースが確認テストとサニティの両方に含まれてもよい。工程名を増やすために同じ環境で二度走らせる必要はない。

修正が共通の金額型や税計算に及ぶ場合、画面周辺だけでは影響範囲を代表できない。変更された関数の呼び出し元をたどって回帰対象を広げる。

[テストの種類と使い分け一覧](./testing-guide.md) ｜ [スモークテスト](./smoke.md) ｜ [確認テスト（再テスト）](./confirmation.md) ｜ [回帰テスト](./regression.md)

## 参考

- [BrowserStack — What is Sanity Testing with Examples](https://www.browserstack.com/guide/sanity-testing)
- [ISTQB Glossary — Smoke testing](https://glossary.istqb.org/en_US/term/smoke-testing)
- [JSTQB Foundation Level v4.0.J02（第 2〜4 章、テストレベルと技法）](https://jstqb.jp/dl/JSTQB-SyllabusFoundation_VersionV40.J02.pdf)
