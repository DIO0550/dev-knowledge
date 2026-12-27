---
title: 負荷テストの合否は想定する到着率と応答時間と失敗率で決める
sidebar_label: 性能・負荷テスト
sidebar_position: 33
tags: [testing, performance-testing, load-testing, k6]
---

## TL;DR

- 性能テスト（performance testing）は時間や処理能力、資源効率を評価する総称だ。負荷テスト（load testing）では負荷を与えたときの挙動を測る。
- 通常負荷での検証は、要求の種類と量、継続時間、合否基準をセットにする。

## 概要・対象

夕方に注文照会が毎秒 50 件来る。検証環境でウォームアップ後の 10 分間、照会の p95 が 300 ms 未満、失敗率が 1% 未満という目標を仮定する。以下の数値は設計例だ。

## 仕組み・仕様

### 利用者数と到着率を分ける

- 固定の仮想ユーザーが応答後に次の操作をする方式では、応答が遅くなると新しい要求も減る。
- 一定の到着率を指定する方式では、応答の遅さにかかわらず新しい反復を開始しようとする。1 反復 1 要求なら毎秒 50 反復が毎秒 50 要求に対応する。

k6 で照会だけを測るときの閾値の抜粋を示す。`p(95)` は所要時間の 95 パーセンタイルで、最も遅い 5% の様子は別途調べる。

```js
export const options = {
  thresholds: {
    http_req_duration: ['p(95)<300'],
    http_req_failed: ['rate<0.01'],
  },
}
```

毎秒 50 件を 600 秒なら予定は 30,000 件だ。開始できなかった反復や負荷生成側の CPU 飽和があれば、閾値が緑でも目標を検証できていない。

## 使いどころ・注意点

200 でも注文内容が空なら業務上は失敗だ。HTTP の失敗率とは別に、期待した ID が返るかなどのチェックにも合否基準を設定する。複数の操作を混ぜるときは操作ごとに集計する。

許可された隔離環境で実施し、データ量、キャッシュの状態、実行版、負荷生成側の余力を記録する。平均だけで比較すると遅い一部の利用者を見落とす。

[テストの種類と使い分け一覧](./testing-guide.md) ｜ [ストレス・限界テスト](./stress.md) ｜ [スパイクテスト](./spike.md) ｜ [耐久・長時間テスト](./soak.md)

## 参考

- [Grafana k6 — Load test types](https://grafana.com/docs/k6/latest/testing-guides/test-types/)
- [Grafana k6 — Open and closed models](https://grafana.com/docs/k6/latest/using-k6/scenarios/concepts/open-vs-closed/)
- [Grafana k6 — Thresholds](https://grafana.com/docs/k6/latest/using-k6/thresholds/)
