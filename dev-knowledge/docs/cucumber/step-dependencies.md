---
title: Given と When の共通操作は登録ファイルから切り出す
sidebar_label: 共通操作と循環依存
sidebar_position: 4
tags: [cucumber, bdd, typescript, circular-dependency, testing]
---

## TL;DR

- 前提の「すでに注文した」と操作の「注文する」は、同じ API を使っても成功を判定するタイミングが違う。
- 共有するのは、注文内容を受け取って結果を返す通常の関数にする。
- 登録ファイル同士の import をなくすと、別のステップまで意図せず登録する危険も減る。

## 背景・射程

[ステップを種別ごとに分けた](./step-file-organization.md) 後で、キャンセルの Given に注文作成の処理が必要になった。注文用の When から関数を取り込むと、そのファイルのトップレベルにある `When(...)` も評価される。さらに入力データ生成を Given から読み込めば、ファイル間の依存が循環する。

## 判断軸・比較

### 公開コードでの相互参照

Potentiel の `packages/specifications/src/` 配下でステップ定義 97 ファイルの静的 import を調べた。参照先が `.given`・`.when`・`.then` のファイルである import を含むものは 28 ファイル。Given から When へ 15 文、逆方向へ 6 文あり、同じ 2 ファイルが直接参照し合う組は 2 組あった。

| 領域 | Given が When から使うもの | When が Given から使うもの |
| --- | --- | --- |
| 利用者 | [招待・無効化などの操作](https://github.com/MTES-MCT/potentiel/blob/c54e75df378cd263cf45ff005ed06ced52d6bc4a/packages/specifications/src/utilisateur/stepDefinitions/utilisateur.given.ts#L10) | [ロールに応じた入力の生成](https://github.com/MTES-MCT/potentiel/blob/c54e75df378cd263cf45ff005ed06ced52d6bc4a/packages/specifications/src/utilisateur/stepDefinitions/utilisateur.when.ts#L21) |
| 接続書類 | [書類を送る操作](https://github.com/MTES-MCT/potentiel/blob/c54e75df378cd263cf45ff005ed06ced52d6bc4a/packages/specifications/src/projet/laur%C3%A9at/raccordement/documentsRaccordement/stepDefinitions/documentRaccordement.given.ts#L7) | [書類種別の判定](https://github.com/MTES-MCT/potentiel/blob/c54e75df378cd263cf45ff005ed06ced52d6bc4a/packages/specifications/src/projet/laur%C3%A9at/raccordement/documentsRaccordement/stepDefinitions/documentRaccordement.when.ts#L18) |

ここで確認したのはソース上の依存関係だ。循環があるだけで実行時エラーとは断定できない。操作と入力生成に別の置き場を作ると、この両方向の依存を解消できる。

### 登録と操作を分離する例

同じ購入者が同じ受付キーで再送した結果を調べる。送信側は HTTP ステータスと本文を残し、初回と再送で異なる期待値は呼び出し側に置く。

```typescript
// clients/orders.ts
type OrderInput = { key: string; quantity: number }

export async function placeOrder(baseURL: URL, input: OrderInput) {
  const response = await fetch(new URL('/orders', baseURL), {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Idempotency-Key': input.key,
    },
    body: JSON.stringify({ quantity: input.quantity }),
  })
  return { status: response.status, body: await response.text() }
}
```

この例は認証不要のテスト用 API を想定する。初回作成用と再送用のファイルはどちらも `clients/orders.ts` を直接 import する。クライアント側は Cucumber の World を受け取らない。

```text
steps/orders/create.given.ts  → clients/orders.ts
steps/orders/retry.when.ts    → clients/orders.ts
steps/orders/history.then.ts  → assertions/order-history.ts
```

HTTP 409 も再送時の正しい応答になり得る。通信に失敗した場合は例外を伝え、返ってきた HTTP 応答の評価は [Given と Then が担当する](./assertion-boundaries.md)。

## 指針

1. 送信先・ヘッダー・本文の変換を共有するだけならクライアント関数から始める。
2. 複数 API を順に呼ぶ手続きが繰り返される場合は、その手続きを `actions/` に切り出す。単に 1 回転送するだけの層は増やさない。
3. 依存チェックを設けるなら、登録ファイル同士の import と、下位の関数から登録ファイルへの逆依存を先に検出する。登録を伴わない通常の関数は別ファイルに置く。

## 参考

- [Cucumber のステップ定義のアンチパターン](https://cucumber.io/docs/guides/anti-patterns/)
- [WebdriverIO の操作登録](https://github.com/webdriverio/cucumber-boilerplate/blob/48d85478b6f43d3142e5e520576d838794a0bf67/src/steps/when.ts#L1-L31) と [クリック操作の実装](https://github.com/webdriverio/cucumber-boilerplate/blob/48d85478b6f43d3142e5e520576d838794a0bf67/src/support/action/clickElement.ts)
