---
title: スモークテストで後続の検証に進めるかを判断する
sidebar_label: スモークテスト
sidebar_position: 2
tags: [testing, smoke-testing, ci-cd, api]
---

## TL;DR

- スモークテスト（smoke testing）は、予定したテストを始められる状態かを短時間で判定する。
- 失敗したら何を止めるかを決め、後続の検証がまとめて無意味になる故障を優先する。

## 概要・対象

新しい注文サービスを検証環境に配備した。ヘルスチェックは緑だが、注文テーブルの移行が漏れている。全ブラウザで数百件のテストを走らせる前に、この故障を 1 件で発見したい。

## 仕組み・仕様

### どこまで通せば十分か

| 確認 | 分かること | まだ分からないこと |
| --- | --- | --- |
| `GET /health` が 200 | この例ではプロセスが応答する | 注文用 DB に書けるか |
| テスト用アカウントで注文し ID を受け取る | 認証と作成の入口が動く | 取得側から見えるか |
| 別のリクエストで同じ ID と金額を読む | 作成から参照まで通る | 全割引条件、同時購入、ピーク時の性能 |

次は同期反映を前提とする検証環境用の Playwright 例だ。`baseURL` と認証は設定済み、専用の商品は 1 個 800 円、外部決済や発送は無効とする。

```ts
import { test, expect } from '@playwright/test'

test('注文を作って読み返せる @smoke', async ({ request }) => {
  const created = await request.post('/orders', {
    data: { sku: 'fixture-800', quantity: 1 },
  })
  expect(created.status()).toBe(201)
  const { id } = await created.json()
  expect(id).toEqual(expect.any(String))
  const read = await request.get('/orders/' + encodeURIComponent(id))
  expect(read.status()).toBe(200)
  expect(await read.json()).toMatchObject({ id, total: 800 })
})
```

### 失敗時の判断を先に書く

1. 401 ならテスト資格情報と配備先を調べる。全件を流す前に前提を回復する。
2. 作成時に 500 ならリクエスト ID と移行履歴を残し、後続ジョブを止める。
3. 成功したら回帰テストを開始する。業務部門の受け入れ判定は別に行う。

## 使いどころ・注意点

作成した注文は実行単位で隔離し、失敗時も破棄できるようにする。本番で同じ書き込みを行う場合は課金・通知・在庫への影響を解消できることが前提になる。

k6 の資料では、ごく小さな負荷でスクリプトと対象の動作を確かめる段階も smoke と呼ぶ。どちらも次に進むための事前確認だ。所要時間や本数に共通の規定はない。

[テストの種類と使い分け一覧](./testing-guide.md) ｜ [サニティテスト](./sanity.md) ｜ [回帰テスト](./regression.md) ｜ [E2E テスト](./e2e.md)

## 参考

- [ISTQB Glossary — Smoke testing](https://glossary.istqb.org/en_US/term/smoke-testing)
- [BrowserStack — What is Sanity Testing with Examples](https://www.browserstack.com/guide/sanity-testing)
- [Grafana k6 — Load test types](https://grafana.com/docs/k6/latest/testing-guides/test-types/)
- [Playwright — API testing](https://playwright.dev/docs/api-testing)
