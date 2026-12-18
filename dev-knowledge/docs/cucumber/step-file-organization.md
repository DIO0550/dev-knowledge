---
title: ステップ定義は業務領域でまとめ、必要な部分だけ分ける
sidebar_label: Given・When・Then のファイル分割
sidebar_position: 1
tags: [cucumber, bdd, testing, e2e-testing, typescript]
---

## TL;DR

- 最初は注文・決済・配送など、同じ変更で一緒に直すステップを同じファイルに置く。
- 準備や検証が独立して増えてきたら、領域の中で必要な部分だけ `*.given.ts` や `*.then.ts` に分ける。
- 1 ステップが複雑になったときは、文の登録と操作の実装を先に分ける。

## 背景・射程

Cucumber.js で注文の再送をテストする。Gherkin で書く `.feature` は仕様を読む人のための単位で、ステップ定義はその文を実行する関数だ。両者を同じ粒度で分ける必要はない。

```gherkin
# language: ja
機能: 注文の再送
  シナリオ: 送信結果が分からず同じ注文を送り直す
    前提 購入者が商品を3個注文した
    もし 同じ受付キーで3個の注文を再送する
    ならば 最初と同じ注文番号が返る
    かつ 注文履歴には商品3個の注文が1件だけ残る
```

この例では「同じ注文」を同じ購入者・受付キー・数量の組とする。前提でキーを作り、操作で再利用し、結果で注文番号と履歴を照合する。この仕様が変わるたびに 3 ファイルを開くなら、まず 1 つにまとめておくと追いやすい。

## 判断軸・比較

| 分割方法 | 向く場面 | 注意点 |
| --- | --- | --- |
| `orders/retry.steps.ts` | 再送に使う文を一緒に変更する | キャンセルでも使う「注文済み」の定義を複製しない |
| `orders/order.given.ts` など | 注文の前提だけで複数の状態や権限を扱う | 空の When・Then を先回りして作らない |
| 全体の `given.ts`・`when.ts`・`then.ts` | 共通の UI 操作を薄い登録一覧として提供する | 認証・注文・決済の実装まで集めると変更理由が混ざる |
| 1 ステップ 1 ファイル | 個々の操作に独立した処理・テストがある | 文と関数を結ぶ数行だけを大量に分けると追跡箇所が増える |

### 再送とキャンセルで前提を共有する例

```text
e2e/
  features/orders/
    retry.feature
    cancel.feature
  steps/orders/
    order.given.ts    # 両方で使う注文済みの前提
    retry.steps.ts    # 再送の When と Then
    cancel.steps.ts   # キャンセルの When と Then
  clients/orders.ts   # HTTP 送信
  support/world.ts    # シナリオ内の注文番号・受付キー
```

同じ文を別の feature から使えるようにするには、両方の実行で共通の定義を読み込む。ファイル移動時に古い定義を残すと [別のフォルダでも曖昧一致になる](./ambiguous-step-matching.md)。

## 指針

- 文言の重複を減らしたいときは、同じ業務概念を表す文を 1 か所に登録する。処理だけ同じなら [通常の関数を共有する](./step-dependencies.md)。
- 履歴の照合だけが複雑になったら、先に `assertions/order-history.ts` を切り出す。登録ファイルを 3 分割しても照合ロジック自体は短くならない。
- 判断に迷う場合は [公開プロジェクトの分割例](./step-layout-case-studies.md) で、ファイル名と実装先の両方を比べる。

## 参考

- [Cucumber 公式のステップ整理指針](https://cucumber.io/docs/gherkin/step-organization/)
- [Cucumber 公式のアンチパターン](https://cucumber.io/docs/guides/anti-patterns/)
