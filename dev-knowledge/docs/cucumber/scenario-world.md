---
title: World にはシナリオ内で引き継ぐ値だけを置く
sidebar_label: World とテストデータの分離
sidebar_position: 5
tags: [cucumber, bdd, typescript, testing, e2e-testing]
---

## TL;DR

- Cucumber.js の World はシナリオごとに生成される。注文の受付キーや初回の応答など、後続のステップで使う値を保持する。
- 初回と再送を比較するなら `lastResponse` だけでは足りない。比較したい値に別々の名前を付ける。
- DB・キュー・テストユーザーは別途分離する。World の初期化だけでは外部の状態は戻らない。

## 概要・対象

Cucumber.js 13.3.0 と TypeScript を例に、注文 API に同じ内容を再送するシナリオを考える。初回に作られた注文と、再送で返った注文を比べる必要がある。

## 仕組み・仕様

### 値を使い終わるまでの期間で分ける

| 値 | 保存場所 | 理由 |
| --- | --- | --- |
| JSON への変換途中の値 | 関数のローカル変数 | 次のステップは読まない |
| 受付キー、数量、最初の注文番号 | `this.order.original` | 再送の入力と結果の照合に使う |
| 再送への応答 | `this.order.retry` | 初回の応答を消さずに比較する |
| API の接続先 | 設定から渡す | 実行環境ごとに決める |
| DB の行、送信済みイベント | テスト専用の環境または名前空間 | JavaScript のオブジェクトの外に残る |

### ステップ間で使う状態に型を付ける

[共通クライアント](./step-dependencies.md) の戻り値を参照する。初回の注文と再送結果は前提や操作が終わるまで存在しないので、未設定の状態を型に含める。

```typescript
// support/world.ts
import { setWorldConstructor, World } from '@cucumber/cucumber'
import type { placeOrder } from '../clients/orders'

type OriginalOrder = { key: string; quantity: number; id: string }

export class ShopWorld extends World {
  readonly baseURL = new URL(this.parameters.baseURL)
  readonly order: {
    original?: OriginalOrder
    retry?: Awaited<ReturnType<typeof placeOrder>>
  } = {}
}

setWorldConstructor(ShopWorld)
```

設定の `worldParameters.baseURL` にテスト対象の URL を渡し、起動時に `support/world.ts` を読み込む。ステップ側の `import type` は実行時に消えるため、型の参照だけでは登録処理は走らない。`this` で World を受け取るステップは [通常の function で定義する](./assertion-boundaries.md)。

### 増えた状態をどう整理するか

[Potentiel のルート World](https://github.com/MTES-MCT/potentiel/blob/c54e75df378cd263cf45ff005ed06ced52d6bc4a/packages/specifications/src/potentiel.world.ts#L98-L114) は業務ごとのオブジェクトを作る。[その中の株主変更用 World](https://github.com/MTES-MCT/potentiel/blob/c54e75df378cd263cf45ff005ed06ced52d6bc4a/packages/specifications/src/projet/laur%C3%A9at/laur%C3%A9at.world.ts#L92-L96) は [手続き別の fixture](https://github.com/MTES-MCT/potentiel/blob/c54e75df378cd263cf45ff005ed06ced52d6bc4a/packages/specifications/src/projet/laur%C3%A9at/actionnaire/actionnaire.world.ts#L12-L44) を持つ。最初から同じ階層を作る必要はない。注文と決済のように独立して変わる部分が現れたら、`order` と `payment` を分ける。

## 使いどころ・注意点

同じユーザーの注文履歴を 2 ワーカーで更新すると、両者が別の World を持っていても履歴に相手の注文が混ざる。受付キーを毎回変えても「履歴が 1 件」という検証は安定しない。ユーザーや DB を分けるか、仕様に合う範囲で対象を絞る。

| タイミング | 担当 |
| --- | --- |
| Before | 専用の DB・ユーザーや接続など、仕様の背景に出ない技術的な準備 |
| Given | 「すでに注文済み」など、読み手が知る必要のある業務上の前提 |
| After | 自分のテストが確保した資源を回収。途中までしか準備できなかった場合も考慮する |

[Gotenberg の開始処理](https://github.com/gotenberg/gotenberg/blob/d2fcc88c9be730033dbf9f7318b1fe42a761f805/test/integration/scenario/scenario.go#L112-L123) はシナリオ専用の作業ディレクトリを作り、[コンテナの確保](https://github.com/gotenberg/gotenberg/blob/d2fcc88c9be730033dbf9f7318b1fe42a761f805/test/integration/scenario/steps_request.go#L17-L35) は条件に応じてプールも使う。重い資源を再利用するときは、次のシナリオへ状態を持ち越さない条件を明確にする。

## 参考

- [Cucumber.js の World](https://github.com/cucumber/cucumber-js/blob/main/docs/support_files/world.md)
- [Cucumber.js の hooks](https://github.com/cucumber/cucumber-js/blob/main/docs/support_files/hooks.md)
- [Cucumber の状態管理](https://cucumber.io/docs/cucumber/state/)
