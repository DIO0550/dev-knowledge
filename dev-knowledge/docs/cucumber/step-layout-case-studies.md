---
title: ステップの分割方針は登録と実装の両方から読み取る
sidebar_label: 公開プロジェクトの分割例
sidebar_position: 2
tags: [cucumber, bdd, e2e-testing, typescript, testing]
---

## TL;DR

- 同じ TypeScript と Cucumber.js でも、業務ごとにまとめる例と、業務の中で Given・When・Then を分ける例がある。
- 登録ファイルが 3 つでも、操作と検証が数十ファイルに分かれていることがある。登録先から実装先まで追う。

## 背景・射程

2026 年 12 月 18 日に公開リポジトリ 18 件の構成を比較した。うち 17 件から選んだ 228 ファイルで登録箇所を集計し、[ownCloud Web](https://github.com/owncloud/web/blob/b16a34fdf5569d2fd63b1ff3c575c1a4ee569ad3/tests/e2e/specs/file-action/rename.spec.ts#L1-L18) は通常の Playwright 関数を使う対照例とした。以下では配置の違いが分かりやすい例を取り上げる。製品、SDK、自己テスト、雛形、公開サンプルを含み、採用率を推定できる標本ではない。

TypeScript の 176 ファイルは構文解析で import の別名を解決し、呼び出し位置を行単位の集計と照合した。G・W・T はそれぞれ Given・When・Then の静的な登録箇所数。動的に増える定義やシナリオの実行回数は含めない。

## 判断軸・比較

### Potentiel は業務の中で種別を分ける

[フランスの行政サービス Potentiel](https://github.com/MTES-MCT/potentiel/blob/c54e75df378cd263cf45ff005ed06ced52d6bc4a/README.md#L1-L6) の `packages/specifications/src/` には feature が 123 ファイルある。`stepDefinitions/` 以下の 97 ファイルはすべて名前の種別と中の登録が一致した。フランス語の関数名は Cucumber.js からの import 別名だ。

| ファイルの末尾 | ファイル数 | 登録箇所数 |
| --- | ---: | ---: |
| `.given.ts` | 26 | 108 |
| `.when.ts` | 33 | 220 |
| `.then.ts` | 38 | 164 |

39 ディレクトリのうち 3 種類揃うのは 22、2 種類が 12、1 種類が 5。例えば [株主変更の申請](https://github.com/MTES-MCT/potentiel/blob/c54e75df378cd263cf45ff005ed06ced52d6bc4a/packages/specifications/src/projet/laur%C3%A9at/actionnaire/demanderChangementActionnaire.feature#L12-L16) では [前提の作成](https://github.com/MTES-MCT/potentiel/blob/c54e75df378cd263cf45ff005ed06ced52d6bc4a/packages/specifications/src/projet/laur%C3%A9at/actionnaire/stepDefinitions/actionnaire.given.ts#L11-L20)、[申請処理](https://github.com/MTES-MCT/potentiel/blob/c54e75df378cd263cf45ff005ed06ced52d6bc4a/packages/specifications/src/projet/laur%C3%A9at/actionnaire/stepDefinitions/actionnaire.when.ts#L162-L190)、[照会結果の検証](https://github.com/MTES-MCT/potentiel/blob/c54e75df378cd263cf45ff005ed06ced52d6bc4a/packages/specifications/src/projet/laur%C3%A9at/actionnaire/stepDefinitions/actionnaire.then.ts#L12-L36) が別々にある。申請はアプリ内のユースケースを呼ぶ。ファイル名だけでは実 HTTP を通すかは分からない。

### Bark CMS は対象の近くに複数の種別を置く

[読み込み対象](https://github.com/barkhalla/bark-cms/blob/0b5cd4fb329c5ffc2fe93ded94e6258582e13593/cucumber.mjs#L1-L15) の `features/steps/` 全 51 ファイルのうち 44 ファイルで複数の種別が同居し、26 ファイルで 3 種類すべてが登録されていた。

| ファイル | G | W | T |
| --- | ---: | ---: | ---: |
| [given.steps.ts](https://github.com/barkhalla/bark-cms/blob/0b5cd4fb329c5ffc2fe93ded94e6258582e13593/features/steps/given.steps.ts#L21-L54) | 5 | 0 | 0 |
| [bucket.steps.ts](https://github.com/barkhalla/bark-cms/blob/0b5cd4fb329c5ffc2fe93ded94e6258582e13593/features/steps/bucket.steps.ts#L20-L42) | 2 | 4 | 7 |
| [entries.steps.ts](https://github.com/barkhalla/bark-cms/blob/0b5cd4fb329c5ffc2fe93ded94e6258582e13593/features/steps/entries.steps.ts#L8-L60) | 0 | 5 | 10 |
| [cli.steps.ts](https://github.com/barkhalla/bark-cms/blob/0b5cd4fb329c5ffc2fe93ded94e6258582e13593/features/steps/cli.steps.ts) | 9 | 7 | 25 |

`given.steps.ts` は設定に関する前提を扱う。ほかにも 30 ファイルに Given がある。保存先の挙動を変更するときは `bucket.steps.ts` で準備から確認まで追える。

### 登録と実装を別の単位にする例

| プロジェクト | 登録先 | 実装の分け方 |
| --- | --- | --- |
| WebdriverIO の雛形 | [Given](https://github.com/webdriverio/cucumber-boilerplate/blob/48d85478b6f43d3142e5e520576d838794a0bf67/src/steps/given.ts#L21-L33)・[When](https://github.com/webdriverio/cucumber-boilerplate/blob/48d85478b6f43d3142e5e520576d838794a0bf67/src/steps/when.ts#L1-L31)・[Then](https://github.com/webdriverio/cucumber-boilerplate/blob/48d85478b6f43d3142e5e520576d838794a0bf67/src/steps/then.ts#L1-L46) | `src/support/action/` に 22 ファイル、`check/` に 28 ファイル。[クリック操作](https://github.com/webdriverio/cucumber-boilerplate/blob/48d85478b6f43d3142e5e520576d838794a0bf67/src/support/action/clickElement.ts) などを別関数で実装 |
| Gotenberg | [scenario.go](https://github.com/gotenberg/gotenberg/blob/d2fcc88c9be730033dbf9f7318b1fe42a761f805/test/integration/scenario/scenario.go#L112-L140) に G 3・W 7・T 50 | [前提と送信](https://github.com/gotenberg/gotenberg/blob/d2fcc88c9be730033dbf9f7318b1fe42a761f805/test/integration/scenario/steps_request.go#L17-L55) を同じファイルに置き、[応答検証](https://github.com/gotenberg/gotenberg/blob/d2fcc88c9be730033dbf9f7318b1fe42a761f805/test/integration/scenario/steps_assert.go#L256-L275) を分離 |
| Sylius | [カートの仕様](https://github.com/Sylius/Sylius/blob/78d961deb6053046e9859a35ff8a84595a3ae169/features/shop/cart/shopping_cart/adding_product_to_cart.feature#L12-L21) に API・UI のタグ | [準備](https://github.com/Sylius/Sylius/blob/78d961deb6053046e9859a35ff8a84595a3ae169/src/Sylius/Behat/Context/Setup/CartContext.php#L98-L110) と [画面](https://github.com/Sylius/Sylius/blob/78d961deb6053046e9859a35ff8a84595a3ae169/src/Sylius/Behat/Context/Ui/Shop/CartContext.php#L344-L356) と [API](https://github.com/Sylius/Sylius/blob/78d961deb6053046e9859a35ff8a84595a3ae169/src/Sylius/Behat/Context/Api/Shop/CartContext.php#L446-L466) の実装を分離 |
| Datadog TypeScript SDK | [リクエスト関連](https://github.com/DataDog/datadog-api-client-typescript/blob/056d74ef8197f38ec6b849480f3d61ddbca9aee3/features/step_definitions/request_steps.ts#L34-L104) に複数種別 | [データから Given を登録する処理](https://github.com/DataDog/datadog-api-client-typescript/blob/056d74ef8197f38ec6b849480f3d61ddbca9aee3/features/support/given.ts#L33-L45) もある。呼び出し 1 か所から実行時に複数の定義が生まれる |

## 指針

[MarkVim の整理記録](https://github.com/alexanderop/MarkVim/blob/d70095f38115830d731d93840062ce2034e5ab09/tests/STEP_CONSOLIDATION_SUMMARY.md#L8-L29) は重複解消のために 7 ファイルを 3 つに集約したと説明する。調査したコミットでは [読み込み対象](https://github.com/alexanderop/MarkVim/blob/d70095f38115830d731d93840062ce2034e5ab09/cucumber.cjs#L5-L9) は 5 ファイルで、[文書の永続化](https://github.com/alexanderop/MarkVim/blob/d70095f38115830d731d93840062ce2034e5ab09/tests/steps/document-persistence.steps.ts#L7-L60) は When と Then が同居している。設計時の意図と現在の配置は両方確認したい。

規約に落とすときは [業務単位の分割基準](./step-file-organization.md) と [ステップ間の依存方向](./step-dependencies.md) を分けて考える。

## 参考

- [Cucumber.js 本体のファイル操作](https://github.com/cucumber/cucumber-js/blob/0369d75277c58194a269cc632ce7c87478e354ac/features/step_definitions/file_steps.ts#L11-L55)
- [Cucumber.js 本体の CLI 操作と検証](https://github.com/cucumber/cucumber-js/blob/0369d75277c58194a269cc632ce7c87478e354ac/features/step_definitions/cli_steps.ts#L44-L84)
- [Cucumber 公式のステップ整理指針](https://cucumber.io/docs/gherkin/step-organization/)
