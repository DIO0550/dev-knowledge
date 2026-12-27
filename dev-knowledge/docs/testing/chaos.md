---
title: 障害注入の前に維持したい業務指標と中止条件を決める
sidebar_label: 障害注入とカオスエンジニアリング
sidebar_position: 42
tags: [testing, chaos-engineering, reliability, fault-injection]
---

## TL;DR

- 障害注入（fault injection）は意図的に失敗条件を作る手段だ。カオスエンジニアリングでは、障害下でも維持したい状態を仮説にして実験する。
- 影響を限定できる専用環境で、観測方法、上限、中止条件、復元方法を先に決める。

## 概要・対象

注文後の通知サービスが遅いとき、注文そのものは完了してほしい。通知をキューに分離したつもりでも、接続プールが共通なら影響が伝わる可能性がある。

## 仕組み・仕様

### 例として小さな実験を設計する

| 項目 | 今回の取り決め |
| --- | --- |
| 定常状態 | テスト注文の成功率、確定までの p95、未送信件数を記録 |
| 仮説 | 通知が遅くても注文の成功率を維持し、復帰後に通知が追いつく |
| 変化 | 隔離したテスト用の通知スタブだけが期間限定で遅れて応答 |
| 中止 | テスト用キューが上限に達する、観測不能、想定外の影響が出る |
| 復元と照合 | 遅延を解除し、注文 ID ごとに通知の欠落・重複を確認 |

同じ負荷の通常時と比較する。注文成功率は保てたのに待ち行列が減らないなら、受付の継続と復帰後の追いつきで仮説を分けて評価する。

## 使いどころ・注意点

スタブが 1 回失敗したときの再試行回数を調べるだけなら通常の結合テストでも足りる。複数サービスをまたぐ資源の競合や遅延の波及を調べたいときに、システム全体の指標が役立つ。

[テストの種類と使い分け一覧](./testing-guide.md) ｜ [障害復旧・フェイルオーバーテスト](./recovery.md) ｜ [性能・負荷テスト](./performance.md)

## 参考

- [Principles of Chaos Engineering](https://principlesofchaos.org/)
- [Microsoft Azure Well-Architected Framework — Reliability testing strategy](https://learn.microsoft.com/en-us/azure/well-architected/reliability/reliability-test)
