---
title: Storybook の説明は parameters ではなく JSDoc で「なぜ使うか」を書く
sidebar_label: Story 説明は JSDoc で書く
tags: [storybook, documentation, jsdoc, ai-agent]
---

## TL;DR

- Story・コンポーネントの説明は `parameters.docs.description` でも JSDoc コメントでも書けるが、公式の推奨は JSDoc である。parameters は JSDoc が書けないときや Storybook 上の文言を変えたいときの逃げ道。
- 両方あるときは `parameters.docs.description` が優先される。
- JSDoc の説明は autodocs だけでなく、AI エージェント向けの components manifest にもそのまま入る。「何をしているか」ではなく「なぜそれを使うのか」を書く。
- AI に渡るのは先頭 3 つの Story のコード全文と、各説明の `@summary`（なければ先頭 90 文字程度）。並び順と要約を意識する。
- 悪例・非推奨の Story は `tags: ['!manifest']` で AI 向け manifest から外せる。

## 概要・対象

Story 名だけでは伝わらない前提（フォームライブラリ経由でしか使わない、特定の親要素が必要など）をどこに書くかの話。対象は Storybook 11（Description ブロックの仕様は 9 / 10 も同じ。AI 向け manifest は 10.3 以降）。

## 仕組み・仕様

### 説明の取得元と優先順位

Description ドキュメントブロックは「Descriptions are pulled from the JSDoc comments or parameters, and they are rendered as markdown.」とし、次の順で探す。

| 対象 | 優先順位 |
| --- | --- |
| Story | `parameters.docs.description.story` → Story 直前の JSDoc |
| コンポーネント | `parameters.docs.description.component` → meta 直前の JSDoc → コンポーネント定義の JSDoc |

```tsx
/**
 * 送信時のバリデーションエラーをフィールド下に常時表示する。
 * ツールチップだと見落とされやすい、入力項目が多いフォームで使う。
 *
 * @summary 入力項目が多いフォーム向けのエラー表示
 */
export const WithErrorGeneral: Story = {
  args: { errorUi: 'general', error: '必須項目です' },
};
```

### AI エージェントへの渡り方

- Storybook 10.3 で React 向けに Storybook MCP が入り、Storybook 11 では公式スキル（`/component-docs`、`/write-stories`、`/test-stories`、`/ui-review`）が主経路になった。MCP も引き続きサポートされている。
- どちらも CSF ファイルと props の型を静的解析した components manifest（JSON）を参照する。manifest にはコンポーネント名・説明・props と、使用例としての Story（id・name・コードスニペット）が入る。
- Best practices の記述：
  - 「The agent sees the first three stories with a code snippet in full」
  - 「it receives the summary, if present, or the first 90 characters of the description」
  - 「Don't just repeat what the story is demonstrating; describe *why* you would use whatever is demonstrated.」
- Story には既定で `manifest` タグが付いており、`!manifest` で除外できる。

## 使いどころ・注意点

- 新規に書くなら JSDoc に寄せる。OSS では Fluent UI が `Size.parameters.docs.description.story = '...'` を、GitLab UI が README の Markdown を `docs.description.component` に入れているが、これは JSDoc 対応以前からの書き方を引き継いだもので、現在の推奨ではない。
- コンポーネント全体の使い分けガイドを MDX に書く流派もある。Grafana は MDX の見出しを「When to use / Never use for / Do's and don'ts / Usage / Accessibility / Props」に固定し、MDX の中では Story を定義しないと決めている。
- 先頭 3 つの Story が AI の参照例になるので、典型的な使い方を上に置き、バリエーションのグリッドや再現用 Story は後ろか manifest の外に置く。
- コンポーネントと props 自体の JSDoc も manifest に入る。公式は props への JSDoc を「highly recommend」としている。

## 参考

- [Description doc block（Storybook docs）](https://storybook.js.org/docs/api/doc-blocks/doc-block-description)
- [Best practices for AI（Storybook docs）](https://storybook.js.org/docs/ai/best-practices)
- [Manifests（Storybook docs）](https://storybook.js.org/docs/ai/reference/manifests)
- [MCP overview（Storybook docs）](https://storybook.js.org/docs/ai/mcp/overview)
- [Storybook 11（Storybook blog）](https://storybook.js.org/blog/storybook-11/)
- [Storybook MCP for React（Storybook blog）](https://storybook.js.org/blog/storybook-mcp-for-react/)
- [Grafana Storybook style guide](https://github.com/grafana/grafana/blob/main/contribute/style-guides/storybook.md)
