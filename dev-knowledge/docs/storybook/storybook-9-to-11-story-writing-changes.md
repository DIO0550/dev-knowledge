---
title: Storybook 9 から 11 で Story の書き方に効く変更点
sidebar_label: Storybook 9 → 11 の書き方変更
tags: [storybook, migration, csf, breaking-changes]
---

## TL;DR

- 9.0（2025-06）：addon-essentials がコアに統合され、`@storybook/test` は `storybook/test`、`@storybook/addon-actions` は `storybook/actions` になった。addon-docs は別途インストールが必要。
- 10.0（2025-10）：ESM のみになった（破壊的変更はこれ 1 つ）。CSF Factories がプレビュー化し、`sb.mock` によるモジュールモックが入った。
- 11.0（2026-12）：CSF Factories は CSF 4 という名前で推奨フォーマットになった（CSF 3 も引き続き動く）。test-runner は廃止、argTypes まわりの API がいくつか削除された。
- ネット上の記事は 7〜8 系の書き方（`@storybook/addon-actions`、`argTypesRegex`、test-runner）のままのものが多い。読むときはバージョンを確認する。

## 概要・対象

Storybook 9.0 から 11.0 までの変更のうち、Story ファイルの書き方とテストに影響するものだけを拾う。ビルダーやフレームワーク個別の変更は省く。2026-12-07 時点の最新は 11.0.2。

## 仕組み・仕様

### 9.0

- `@storybook/addon-essentials` を削除し、viewport・controls・interactions・actions をコアへ移動。
- import パスの変更：`@storybook/test` → `storybook/test`、`@storybook/addon-actions` → `storybook/actions`。controls は個別 import 不要。
- tags によるサイドバーの絞り込み（`alpha`、`stable`、`deprecated` など）、Story 単位の `globals`（`globals: { theme: 'dark' }`）。
- Vitest 連携が `@storybook/addon-vitest` として正式化。

### 10.0〜10.x

- ESM のみ。Node 20.16 以上などの要件が上がった。
- CSF Factories が Experimental から Preview に。10.0 は React のみで、10.3 で Vue・Angular・Web Components に拡大。
- `sb.mock()`（`.storybook/preview.*` でのみ登録できる）。大半のケースでは `spy: true` の spy-only 登録が推奨。
- タグの除外、`defaultFilterSelection` による既定フィルタ。
- 10.3 で React 向け Storybook MCP、10.4 で MCP 向けの React Component Meta 解析（実験的）。
- 10.6 で実験的な Playwright CT 連携を削除。

### 11.0

- CSF 4（旧 CSF Next / CSF Factories）が推奨フォーマットに。`npx storybook automigrate csf-factories` でファイル単位・プロジェクト全体の移行ができる。

```tsx
// .storybook/preview.ts
import { definePreview } from '@storybook/react-vite';
export default definePreview({ addons: [] });

// Button.stories.tsx
import preview from '../.storybook/preview';
import { Button } from './Button';

const meta = preview.meta({ component: Button });
export const Primary = meta.story({ args: { primary: true, label: '保存' } });
```

- CSF 4 の型まわり：meta の args に `as const` が不要になった。`preview.meta({ args })` のキーは実在する arg でなければならず、props にない arg は `preview.type<{ args }>()` で宣言する。`fn()` を入れた arg にモック API を使うときは `mocked()` で包む。
- 削除された API：
  - `argTypes.<name>.defaultValue`（初期値は `args`、表示用は `table.defaultValue`）
  - story context の `argTypes`、`kind`、`story`（`args`、`title`、`name` を使う）
  - `parameters.componentSubtitle`（`parameters.docs.subtitle` を使う）
  - `features.disallowImplicitActionsInRenderV8`（暗黙アクションをレンダリング中に呼ぶと例外）
  - `@storybook/test-runner` のサポート
- 既定の変更：TypeScript 型からのサーバーサイド docgen が既定で有効（React は `propTypes` を読まない）、Docs の Code パネルが既定で表示（`parameters.docs.codePanel: false` で隠す）。
- タグ設定キーの改名：`excludeFromSidebar` → `hideFromSidebar`、`excludeFromDocsStories` → `hideFromAutodocs`。
- 最低要件：Node 22.12、TypeScript 5.9、Vite 6.3、Vitest 4。Yarn PnP は非サポート。
- AI 連携の主経路が MCP から公式スキル（`/component-docs`、`/write-stories`、`/test-stories`、`/ui-review`）へ。MCP も引き続き使える。

## 使いどころ・注意点

- CSF 4 は推奨だが、OSS での採用はまだ少ない。確認した 13 のデザインシステムのうち CSF 4 を使っていたのは Primer React（11.0 beta）だけで、8 つは CSF 2 系の関数 export ＋ `.args` のままだった。これは移行コストが理由とみられ、CSF 2 が推奨されているわけではない。
- 新規に書くなら CSF 3 か CSF 4。既存プロジェクトでは混在させず、codemod でまとめて移行する。
- ポータブルストーリーで CSF 1〜3 と CSF 4 を混在させる場合は setup ファイルを分ける必要がある。

## 参考

- [Storybook 9（Storybook blog）](https://storybook.js.org/blog/storybook-9/)
- [Storybook 10（Storybook blog）](https://storybook.js.org/blog/storybook-10/)
- [Storybook 10.3（Storybook blog）](https://storybook.js.org/blog/storybook-10-3/)
- [Storybook 10.4（Storybook blog）](https://storybook.js.org/blog/storybook-10-4/)
- [Storybook 11（Storybook blog）](https://storybook.js.org/blog/storybook-11/)
- [Migration guide（Storybook docs）](https://storybook.js.org/docs/releases/migration-guide)
- [CSF 4（Storybook docs）](https://storybook.js.org/docs/api/csf/csf-next)
- [Mocking modules（Storybook docs）](https://storybook.js.org/docs/writing-stories/mocking-data-and-modules/mocking-modules)
- [MIGRATION.md（storybookjs/storybook）](https://github.com/storybookjs/storybook/blob/main/MIGRATION.md)
