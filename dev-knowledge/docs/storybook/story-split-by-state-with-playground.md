---
title: Story は状態別の固定 Story と Controls 付き Playground を併用する
sidebar_label: 固定 Story と Playground の併用
tags: [storybook, story-design, controls, design-system]
---

## TL;DR

- 主要 OSS デザインシステムで最も多いのは「Controls で全 props を触れる Default / Playground 1 本 ＋ 見た目が変わる状態ごとの固定 Story」の併用で、Playground 1 本だけで済ませている例は見つからなかった。
- 通常・無効・エラー・ロード中・空・長文など、到達したい状態はサイドバーから 1 クリックで開ける固定 Story にする。Controls で手動切り替えさせない。
- prop の値違い（size・variant など）は「1 Story に複数の値を並べる」のが多数派（確認した 13 件中 10 件）で、値ごとに Story を分けるのは Primer・Carbon など少数。公式の AI 向けガイドが避けるべきとするのは「サイズとバリアントのように別コンセプトを 1 Story に詰めること」で、同じコンセプトの値を並べるのは問題ないとしている。
- 迷ったら「ドキュメントとして読ませる Story は 1 コンセプトずつ」「全組み合わせのグリッドはテスト用に別枠」と役割で分けると、両方の流派と矛盾しない。

## 背景・射程

Storybook のレビューでは「似た Story が並んで違いがわからない」「目的の状態に到達しにくい」といった、コードとしては正しいが使いにくい問題が起きやすい。どこまで Story を分け、どこから Controls に任せるかの判断軸を、公式ドキュメント（Storybook 11 時点）と OSS の実例から整理する。

対象は Storybook 9〜11（2026-12 時点の最新は 11.0）。CSF 3 / CSF 4 のどちらでも考え方は同じである。

## 判断軸・比較

### 公式の立場

- 一般向けの Writing stories ドキュメントは「A story captures the rendered state of a UI component.」と述べ、1 コンポーネントに複数 Story を持つことを前提にしている。ただし「状態ごとに 1 Story」という明示ルールはない。
- 明示ルールがあるのは AI 向けの Best practices と `/write-stories` スキルである。
  - 「they should demonstrate one concept or use case」（1 Story = 1 コンセプト）。
  - サイズとバリアントを 1 Story にまとめた例を「demonstrates too many concepts at once」として悪例に挙げる。一方で、同じコンセプト（例：disabled のボタン）を複数並べるのは問題ないとしている。
  - `/write-stories` は「到達可能な状態（variants, loading, empty, error, disabled）ごとに 1 Story、realistic な props で書く」と指示する。
- Controls / Args のドキュメントは「いつ Story を分け、いつ Controls に任せるか」については何も言っていない。

### OSS の実例（Button 等を中心に 13 リポジトリを確認）

| 構成 | 例 | 件数 |
| --- | --- | --- |
| Controls 付き Default/Playground ＋ 状態別の固定 Story | Primer React, Carbon, Grafana, GitLab UI, Adobe Spectrum S2, Khan Wonder Blocks ほか | 7 |
| 固定 Story のみ（Controls をほぼ使わない） | Mantine, Chakra UI v3, Twilio Paste, Shopify Polaris | 4 |
| Playground 1 本のみ | なし | 0 |

- Primer React は CONTRIBUTING でファイル構成を決めている。`Xxx.stories.tsx` に Default と Playground、`Xxx.features.stories.tsx` に機能・状態ごとの固定 Story、`Xxx.examples.stories.tsx` に実用例を置く。確認した 8 コンポーネントすべてがこの構成だった。
- GitLab UI は `Default.args = generateProps()` を基点にし、`LoadingButton` などは `generateProps({ loading: true })` と差分の args だけを渡す。
- Grafana のスタイルガイドは「props の値違いは Controls で足りるので新しい Story は不要」「バグは Story で再現せよ」としており、値違いを Controls 側に寄せる流派である。
- Khan Wonder Blocks のガイドラインは「Default は Controls で操作可能にする」「取りうる状態はすべて Story にする（VRT のため）」の両方を求める。

### 値の違いをどう見せるか

値だけが違う Story（`type` が text / number / password …）の扱いは流派が分かれる。

| 方針 | 例 | 向いている場面 |
| --- | --- | --- |
| 値ごとに Story を分ける | Primer features（Primary / Danger / Invisible）、Carbon（Secondary / Ghost …） | 値ごとに使いどころ（なぜ使うか）の説明がある。ドキュメント・AI の参照例にしたい |
| 1 Story にグリッドで並べる | Grafana `Examples`、GitLab UI `Sizes`、Fluent `Size`、Mantine `Sizes`、Chakra `Variants` など 10 件 | 違いを横並びで比較したい。VRT で全組み合わせを撮りたい |
| Controls の select で切り替える | Grafana のスタイルガイド、起点にした Zenn 記事 | 見た目がほぼ同じで、説明すべき差もない |

## 指針

```tsx
// CSF 3 での最小例（CSF 4 でも構成は同じ）
const meta = {
  component: TextField,
  args: { placeholder: '例：山田 太郎', onChange: fn() },
} satisfies Meta<typeof TextField>;
export default meta;
type Story = StoryObj<typeof meta>;

/** Controls で全 props を試すための入口 */
export const Playground: Story = {};

/** 送信前バリデーションで必須エラーになったとき */
export const WithError: Story = {
  args: { error: '必須項目です' },
};

/** 長い入力値が折り返さず省略されることを確認する */
export const WithLongValue: Story = {
  args: { value: '東京都千代田区丸の内一丁目九番二号 グラントウキョウサウスタワー 二十階' },
};

export const Disabled: Story = { args: { disabled: true } };
```

- 入口として Controls 付きの Playground（または Default）を 1 本置く。
- 見た目や構成が変わる状態（エラー、無効、ロード中、空、長文、データ多数）は固定 Story にする。サイドバーの名前だけで状態がわかるよう `With*` や状態名で命名する（`Story1` や `Test` は避ける）。
- 値違いは「比較したいなら 1 Story に並べる（多数派）」「値ごとに説明すべき使い分けがあるなら Story を分ける」「差がないなら Controls」で判断する。複数の軸（size × variant など）を総当たりしたグリッドは AI 参照例としては不向きなので、manifest から外す（`tags: ['!manifest']`）か、テスト用 Story として分ける（[ドキュメント用 Story とテスト用 Story を分ける](./docs-stories-vs-test-stories.md)）。
- ダミーデータは「テスト」「aaa」ではなく実際に出る文言・桁数・件数に寄せる。Primer の DataTable は実在しそうなリポジトリ名と相対時刻で行データを組み、`WithNoContent` / `WithLoading` / `WithNetworkError` を固定 Story にしている。

## 参考

- [今、Storybookのコードレビューでやっていること（Zenn）](https://zenn.dev/skiyaki_dev/articles/a24dc6513b735e)
- [Writing stories（Storybook docs）](https://storybook.js.org/docs/writing-stories)
- [Best practices for AI（Storybook docs）](https://storybook.js.org/docs/ai/best-practices)
- [write-stories skill（Storybook docs）](https://storybook.js.org/docs/ai/skills/write-stories)
- [Primer React CONTRIBUTING](https://github.com/primer/react/blob/main/contributor-docs/CONTRIBUTING.md)
- [Primer React Button.features.stories.tsx](https://github.com/primer/react/blob/main/packages/react/src/Button/Button.features.stories.tsx)
- [Grafana Storybook style guide](https://github.com/grafana/grafana/blob/main/contribute/style-guides/storybook.md)
- [GitLab UI button.stories.js](https://gitlab.com/gitlab-org/gitlab-ui/-/blob/main/src/components/base/button/button.stories.js)
- [Khan Wonder Blocks storybook skill](https://github.com/Khan/wonder-blocks/blob/main/.agents/skills/storybook/SKILL.md)
