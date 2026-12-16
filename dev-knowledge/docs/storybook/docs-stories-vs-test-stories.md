---
title: 大きいデザインシステムはドキュメント用 Story と VRT・テスト用 Story を分けている
sidebar_label: ドキュメント用とテスト用 Story 分離
tags: [storybook, story-design, visual-regression, design-system]
---

## TL;DR

- 全組み合わせのグリッドや再現用の Story は、読み手（人・AI）にとってはノイズだが、VRT やテストには必要になる。
- Primer React・Grafana・Adobe Spectrum S2・Fluent UI・Khan Wonder Blocks の 5 つは、ドキュメント用とテスト用の Story を別ファイル・別ディレクトリに分けていた。
- 分け方は「ファイル名規約＋本番ビルドから除外」「専用ディレクトリ」「別アプリ」の 3 通り。
- 同じファイル内で分けたいなら tags を使う。`['!dev', '!autodocs']` でサイドバーとドキュメントから隠し、`['!test']` でテストから外し、`['!manifest']` で AI 向け manifest から外す。

## 背景・射程

[状態ごとの Story と Playground を併用する](./story-split-by-state-with-playground.md) と、さらに VRT のために props の総当たりや RTL・ダークモード版も欲しくなる。これらを同じサイドバーに並べると、ドキュメントとしての見通しが悪くなる。公式の AI 向けガイドも、複数コンセプトを 1 Story に詰めたものは参照例として不適切としている。OSS がこの衝突をどう解いているかを整理する。

## 判断軸・比較

| 分け方 | 例 | 仕組み |
| --- | --- | --- |
| ファイル名規約＋本番ビルドから除外 | Primer React `*.dev.stories.tsx`、Grafana `*.story.internal.tsx` | Primer は `.storybook/main.ts` で `DEPLOY_ENV` が development 以外のとき `'!(*.dev).stories'` を指定して除外する |
| 専用ディレクトリ | Adobe Spectrum S2 `chromatic/` | `generatePowerset([{ isQuiet: true }, { isDisabled: true }, { size: [...] }, { variant: [...] }])` で全組み合わせを生成する |
| 別アプリ | Fluent UI `apps/vr-tests-react-components` | `getStoryVariant(Default, RTL / DARK_MODE / HIGH_CONTRAST)` で派生 Story を作る |
| 同じ Storybook 内で階層を分ける | Khan Wonder Blocks `Testing / Snapshots` | 状態×疑似状態の `StateSheet` と、長いラベル・RTL の `Scenarios` を置き、`!autodocs` でドキュメントから外す。`chromatic.disableSnapshot` には理由のコメントを必須にしている |
| tags で分ける（公式レシピ） | Storybook docs の Tags ページ | 組み合わせ用の Story を `['!dev', '!autodocs']` で隠し、まとめた combo Story を `['!test']` でテストから外す |

確認した 13 リポジトリのうち分離していたのは 5 つで、いずれもコンポーネント数の多い大規模デザインシステムである。小規模な構成（Mantine、Chakra UI など）は分けずに、グリッド Story をそのまま置いている。

### 組み込みタグ（Storybook 11）

| タグ | 既定 | 意味 |
| --- | --- | --- |
| `dev` | 付く | サイドバーに表示 |
| `test` | 付く | テスト（addon-vitest）の対象 |
| `manifest` | 付く | AI 向け components manifest に含める |
| `autodocs` | 付かない | docs ページを生成し、その Story を載せる |
| `play-fn` / `test-fn` | 付かない | play 関数・`.test` を持つ Story に自動で付く |

`!` を前に付けると外せる。Storybook 11 でタグ設定のキーが `excludeFromSidebar` → `hideFromSidebar`、`excludeFromDocsStories` → `hideFromAutodocs` に改名された。

## 指針

```tsx
/** VRT 専用：全 size × variant。ドキュメント・AI 参照には出さない */
export const AllVariantsMatrix: Story = {
  tags: ['!dev', '!autodocs', '!manifest'],
  render: () => <VariantMatrix />,
  parameters: { controls: { disable: true } },
};
```

- 小〜中規模なら、まずは同じファイル内でタグを使って隠す。サイドバーやドキュメントの見通しを保ったまま、テストと VRT には含められる。
- テスト用 Story が増えて同じファイルが読みにくくなったら、`*.test.stories.tsx` のような命名規約を決めて別ファイルに分ける。本番公開する Storybook から外したいなら `main.ts` の `stories` グロブで環境ごとに切り替える（Primer 方式）。
- 例外を作るとき（VRT から外すなど）は理由をコメントで残す（Khan 方式）。

## 参考

- [Tags（Storybook docs）](https://storybook.js.org/docs/writing-stories/tags)
- [Best practices for AI（Storybook docs）](https://storybook.js.org/docs/ai/best-practices)
- [Primer React .storybook/main.ts](https://github.com/primer/react/blob/main/packages/react/.storybook/main.ts)
- [Grafana Storybook style guide](https://github.com/grafana/grafana/blob/main/contribute/style-guides/storybook.md)
- [Adobe Spectrum S2 chromatic/Button.stories.tsx](https://github.com/adobe/react-spectrum/blob/main/packages/@react-spectrum/s2/chromatic/Button.stories.tsx)
- [Fluent UI vr-tests Button.stories.tsx](https://github.com/microsoft/fluentui/blob/master/apps/vr-tests-react-components/src/stories/Button/Button.stories.tsx)
- [Khan Wonder Blocks storybook skill](https://github.com/Khan/wonder-blocks/blob/main/.agents/skills/storybook/SKILL.md)
