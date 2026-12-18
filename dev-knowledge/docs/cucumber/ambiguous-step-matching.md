---
title: Cucumber.js は別ファイルでも同じ文に重複一致する
sidebar_label: ステップの曖昧一致
sidebar_position: 3
tags: [cucumber, bdd, testing, javascript]
---

## TL;DR

- Cucumber.js は読み込み済みの定義から、キーワードを除いたステップ本文に一致する式を探す。
- 別ディレクトリに置いた Given と Then でも、同じ文に一致すれば曖昧になる。
- UI と API の実装を分けるなら、共通の定義から操作先を切り替えるか、プロファイルごとに登録先を限定する。

## 遭遇した問題

Node.js 24.24.0、Cucumber.js 13.3.0 で再現する。次の例では `features/steps/` 以下の 2 ファイルを両方読み込む。

```gherkin
# language: ja
機能: 注文履歴
  シナリオ: 注文の確認
    前提 注文が1件ある
    ならば 注文が1件ある
```

```javascript
// features/steps/setup.js
const { Given } = require('@cucumber/cucumber')
Given('注文が{int}件ある', function (count) {
  this.count = count
})
```

```javascript
// features/steps/check.js
const { Then } = require('@cucumber/cucumber')
const assert = require('node:assert/strict')
Then('注文が{int}件ある', function (count) {
  assert.equal(this.count, count)
})
```

```bash
npx cucumber-js --dry-run --require 'features/steps/**/*.js' features
```

`Multiple matching step definitions found` と表示され、前提から実行できない。上の例は照合だけを再現するもので、アプリの履歴を確認するコードは含めていない。

## 原因

[定義を登録する処理](https://github.com/cucumber/cucumber-js/blob/0369d75277c58194a269cc632ce7c87478e354ac/src/support_code_library_builder/index.ts#L106-L121) は各キーワードを同じ一覧に集める。[照合処理](https://github.com/cucumber/cucumber-js/blob/0369d75277c58194a269cc632ce7c87478e354ac/src/assemble/assemble_test_cases.ts#L98-L109) が [マッチ関数](https://github.com/cucumber/cucumber-js/blob/0369d75277c58194a269cc632ce7c87478e354ac/src/models/step_definition.ts#L45-L47) に渡すのはステップ本文だ。別のパターンでも、実際の本文が両方に一致すれば同じ問題が起きる。

実際に Cucumber.js 本体の [レポート送信の前提](https://github.com/cucumber/cucumber-js/blob/0369d75277c58194a269cc632ce7c87478e354ac/features/publish.feature#L5) に対して、[環境変数を設定する定義](https://github.com/cucumber/cucumber-js/blob/0369d75277c58194a269cc632ce7c87478e354ac/features/step_definitions/cli_steps.ts#L10-L12) は When として登録されている。

### 同じ 2 シナリオを 6 条件で試す

注文 API に同じ内容を再送する例と、受付キーを維持して数量を変える例を使った。各ケースは独立した SQLite と別プロセスの HTTP サーバーを使い、並列数は 2。各条件で読み込むファイル群を切り替えた。

| 登録方法 | 定義ファイル数 | 結果 |
| --- | ---: | --- |
| 注文の定義をまとめる | 1 | 2 件成功 |
| Given・When・Then で分ける | 3 | 2 件成功 |
| 注文ディレクトリ内で種別分割 | 3 | 2 件成功 |
| 1 定義 1 ファイル | 6 | 2 件成功 |
| 前提の登録を Given から When に置換 | 1 | 2 件成功 |
| 元の Given を残して別ファイルに同じ文の Then を追加 | 2 | 2 件とも曖昧一致 |

置換なら照合候補は 1 つだが、追加すると 2 つになる。この比較で分かるのは登録と照合の関係までで、保守コストの優劣までは分からない。

## 解決

前提の文を `購入者が商品を{int}個注文した`、確認の文を `注文履歴に{int}件表示される` とする。何を準備し、どこから結果を観測したかが文から分かる。[前提と結果の検証例](./assertion-boundaries.md) も参照。

UI と API で共通の文を別実装にする場合は、各プロファイルの `require` または `import` で対象を分ける。タグでシナリオだけを絞っても、読み込んだ定義は両方とも照合候補になる。

移動後は各プロファイルで dry-run を実行し、その後に実テストを行う。dry-run は実際に登場する文の照合を確認できるが、未使用の式同士の衝突や DB への書き込みまでは検証できない。

## 参考

- [Gherkin のステップ照合規則](https://cucumber.io/docs/gherkin/reference/#steps)
- [Cucumber.js の設定と読み込み対象](https://github.com/cucumber/cucumber-js/blob/main/docs/configuration.md)
- [Godog の Given はキーワードも照合する](https://pkg.go.dev/github.com/cucumber/godog#ScenarioContext.Given)
