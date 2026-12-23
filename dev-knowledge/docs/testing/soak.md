---
title: 耐久テストは一定負荷で時間とともに進む劣化を捉える
sidebar_label: 耐久・長時間テスト
sidebar_position: 36
tags: [testing, performance-testing, soak-testing]
---

## TL;DR

- 耐久テスト（soak testing、endurance testing）は一定の負荷を長時間維持し、短時間では見えない劣化を調べる。
- 持続時間は疑っている現象に合わせる。キャッシュの期限や接続更新周期をまたぐ設計にする。

## 概要・対象

注文照会が開始直後は速いのに、数時間後にタイムアウトする。接続の返却漏れが疑わしい。最大処理数の測定より、同じ要求量で利用中の接続が増え続けるかが重要だ。

## 仕組み・仕様

| 期間 | 例として見る指標 | 切り分け |
| --- | --- | --- |
| ウォームアップ | キャッシュ件数とメモリ | 初期の増加を定常状態と分ける |
| 定常負荷 | 時間帯別 p95、使用中接続数、処理完了数 | 負荷が同じでも遅くなるか |
| 負荷停止後 | 接続の返却、キュー、回収後のメモリ | 残り続ける資源があるか |

例えば接続更新が 1 時間ごとなら、更新を複数回含めて前後を比較する。更新のたびに利用中接続が階段状に増え、処理終了後も戻らなければ解放箇所を調べる。

## 使いどころ・注意点

メモリの増加だけでリークとは断定できない。キャッシュ上限に達してから安定するか、データ件数やログ容量が増え続けていないかも確認する。試験用の保存容量と停止条件を先に決める。

[テストの種類と使い分け一覧](./testing-guide.md) ｜ [性能・負荷テスト](./performance.md) ｜ [ストレス・限界テスト](./stress.md)

## 参考

- [Grafana k6 — Soak testing](https://grafana.com/docs/k6/latest/testing-guides/test-types/soak-testing/)
- [Grafana k6 — Load test types](https://grafana.com/docs/k6/latest/testing-guides/test-types/)
