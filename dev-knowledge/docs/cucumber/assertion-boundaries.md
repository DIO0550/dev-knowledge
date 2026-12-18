---
title: Given で準備の成功を確かめ、Then で業務結果を判定する
sidebar_label: アサーションの置き場所
sidebar_position: 6
tags: [cucumber, bdd, e2e-testing, typescript, testing]
---

## TL;DR

- Given は前提が成立しなければそこで失敗させる。準備エラーが後続ステップの失敗に見えるのを防げる。
- When は 409 などの業務上あり得る応答を残す。予期しない通信エラーまで握りつぶさない。
- Then は利用者が観測できる結果を照合する。初回と再送の注文番号が同じでも、履歴が 2 件なら二重登録を見逃している。

## 背景・射程

同じ API 呼び出しでも、注文済みの状態を作るときと、再送の振る舞いを試すときで失敗の意味が変わる。

Nextcloud の WebDAV テストでは、[移動済みという Given](https://github.com/nextcloud/server/blob/61ad1e88e30248db9f46918def8e7c381176be96/build/integration/features/bootstrap/WebDav.php#L92-L98) は MOVE が 201 を返したことをすぐに確認する。一方、[移動を試す When](https://github.com/nextcloud/server/blob/61ad1e88e30248db9f46918def8e7c381176be96/build/integration/features/bootstrap/WebDav.php#L105-L115) は失敗応答も保存する。この違いを注文の API に当てはめる。

## 判断軸・比較

ここでは購入者ごとに一意な受付キーを使い、次の契約を仮定する。HTTP 全般の規則ではない。

| 入力 | 期待する応答 | 履歴 |
| --- | --- | --- |
| 初回、数量 3 | 201 と新しい注文番号 | 3 個の注文が 1 件 |
| 同じキー、数量 3 | 200 と初回の注文番号 | 同じ 1 件 |
| 同じキー、数量 5 | 409 | 元の 3 個のまま 1 件 |

### 再送の成功と拒否の両方を扱う

[クライアント](./step-dependencies.md) と [World](./scenario-world.md) を使った抜粋。初回の応答本文は `id` を持つ JSON とする。

```typescript
// steps/orders/retry.steps.ts
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { Given, When, Then } from '@cucumber/cucumber'
import { placeOrder } from '../../clients/orders'
import type { ShopWorld } from '../../support/world'

Given('購入者が商品を{int}個注文した', async function (this: ShopWorld, quantity: number) {
  const key = randomUUID()
  const created = await placeOrder(this.baseURL, { key, quantity })
  assert.equal(created.status, 201, '前提の注文を作成できない')
  const { id } = JSON.parse(created.body)
  assert.ok(typeof id === 'string' && id.length > 0)
  this.order.original = { key, quantity, id }
})

When('同じ受付キーで{int}個の注文を再送する', async function (this: ShopWorld, quantity: number) {
  const original = this.order.original
  assert.ok(original, '再送対象の注文が未準備')
  this.order.retry = await placeOrder(this.baseURL, { key: original.key, quantity })
})

Then('最初と同じ注文番号が返る', function (this: ShopWorld) {
  const { original, retry } = this.order
  assert.ok(original && retry)
  assert.equal(retry.status, 200)
  assert.equal(JSON.parse(retry.body).id, original.id)
})

Then('注文内容の変更は拒否される', function (this: ShopWorld) {
  const { retry } = this.order
  assert.ok(retry)
  assert.equal(retry.status, 409)
})
```

When で確認したのは再送に必要なキーの存在だけだ。ここで `response.ok` を必須にすると、正しい 409 まで失敗になり、拒否を確かめる Then に到達できない。

## 指針

上のコードだけで判定できるのは応答までだ。履歴も保証するなら、別の Then で専用ユーザーの履歴を再取得し、以下のように初回の期待値と配列全体を照合する。同じステップファイルに以下を追加する。履歴 API は注文番号と数量だけの配列を返す例である。

```typescript
Then('注文履歴には商品{int}個の注文が1件だけ残る', async function (this: ShopWorld, quantity: number) {
  const original = this.order.original
  assert.ok(original)
  const response = await fetch(new URL('/orders', this.baseURL))
  assert.equal(response.status, 200)
  const history = await response.json()
  assert.deepEqual(history, [{ id: original.id, quantity }])
})
```

これなら同じ注文番号を返しながら別の行を追加した場合と、元の数量を上書きした場合の両方を検出できる。非同期で履歴に反映される仕様なら、決めた期限内で読み取りを再試行する。再送操作自体を繰り返すと検証条件が変わる。

## 参考

- [Cucumber の Given・When・Then の役割](https://cucumber.io/docs/gherkin/reference/#steps)
- [Nextcloud の WebDAV テスト](https://github.com/nextcloud/server/blob/61ad1e88e30248db9f46918def8e7c381176be96/build/integration/features/bootstrap/WebDav.php#L92-L115)
- [Potentiel の照会結果の待機](https://github.com/MTES-MCT/potentiel/blob/c54e75df378cd263cf45ff005ed06ced52d6bc4a/packages/specifications/src/projet/laur%C3%A9at/actionnaire/stepDefinitions/actionnaire.then.ts#L12-L36)
