---
title: Storybook の Controls は argTypes と fn で意味ある項目に絞る
sidebar_label: Controls と argTypes の絞り込み
tags: [storybook, controls, arg-types, actions]
---

## TL;DR

- argTypes は基本的に型から自動推論される。手で書くのは推論を上書きしたいときだけでよい。
- union 型の props は `options` ＋ `control: 'select'`（または `'radio'`）にして、実装と一致する選択肢だけを出す。`options` を指定すると control の既定は select になる。
- 表示する props は `parameters.controls.include` / `exclude` で絞る。`control: false` は操作欄だけ隠して説明は残し、`table: { disable: true }` は行ごと消す。
- イベントハンドラは `args` に `fn()`（`storybook/test`）を入れるのが公式推奨。`actions.argTypesRegex` による暗黙のアクションは非推奨扱いで、Storybook 11 ではレンダリング中に呼ぶと例外になる。
- Storybook 11 で `argTypes.<name>.defaultValue` と story context の `argTypes` が削除された。初期値は `args`、表に出す既定値は `table.defaultValue` で書く。

## 概要・対象

Controls パネルは Story の args をその場で変える UI である。自由入力の text control が並ぶ、内部用 props や `children` に「Set object」と出る、関数 props が何も起きない、といった状態だと触っても意味がない。ここでは Storybook 11（9 / 10 でもほぼ同じ）の argTypes / Controls / Actions の仕様と使い方をまとめる。

## 仕組み・仕様

### argTypes の主なフィールド

| フィールド | 役割 |
| --- | --- |
| `control` | control の種類（`select` / `radio` / `inline-radio` / `check` / `multi-select` / `text` / `color` / `date` / `file` / `range` など）。`false` で操作欄を隠す |
| `options` | 選択肢。指定すると control の既定が select になる |
| `mapping` | 選択肢の文字列を実際の値（JSX など）へ変換する。JSX は manager 側へシリアライズできないため |
| `table` | 表示の調整。`category`（グループ分け）、`defaultValue`、`type.summary`、`disable` |
| `if` | 条件付き表示。`{ arg: 'errorUi', eq: 'general' }` のように書く。演算子を省くと `{ truthy: true }` と同じ |
| `description` | 説明文。通常は props の JSDoc から自動で入る |

自動マッチャーは `color`（既定は `/(background|color)$/i`）と `date`（`/Date$/`）の 2 つだけである。

### 表示を絞る・隠す

```tsx
const meta = {
  component: TextField,
  argTypes: {
    type: { control: 'select', options: ['text', 'number', 'password', 'email', 'tel'] },
    errorUi: { control: 'radio', options: ['tooltip', 'general'] },
    children: { control: false },         // 操作欄は隠すが説明は残す
    internalRef: { table: { disable: true } }, // 行ごと消す
  },
  parameters: {
    controls: { include: ['type', 'placeholder', 'unit', 'disabled', 'errorUi'] },
  },
} satisfies Meta<typeof TextField>;
```

- `include` / `exclude` は文字列配列か正規表現を受け取る。Carbon は `Default.parameters = { controls: { include: [...] } }` で、Story ごとに出す項目を絞っている。
- 値のグリッドを並べる Story では Controls 自体が意味を持たないので、GitLab UI のように `parameters.controls.disable = true` で無効化する例がある。

### イベントハンドラ

```tsx
import { fn } from 'storybook/test';

const meta = {
  component: Button,
  args: { onClick: fn() }, // Actions パネルにログが出て、play 関数でも spy として使える
} satisfies Meta<typeof Button>;
```

- Storybook 8 で暗黙のアクション（`onX` 命名や `argTypesRegex` からの推論）は spy でなくなった。Storybook 11 では `features.disallowImplicitActionsInRenderV8` の逃げ道も消え、レンダリング中や play 中に暗黙アクションが呼ばれると `ImplicitActionsDuringRendering` を投げる。
- Actions のドキュメントは `fn()` を「The recommended way」とし、`argTypesRegex` は「not the recommended way」としている。
- ただし OSS の実態はばらばらで、`fn()`（Adobe Spectrum S2）、`action('onClick')`（Carbon, Grafana）、`() => {}` の noop（Polaris, Khan）が混在している。新規に書くなら `fn()` に揃えるのがよい。

## 使いどころ・注意点

- argTypes を全部手書きしない。型から推論されたものを、選択肢の固定・非表示・グループ分けのために部分的に上書きする。Storybook 11 では TypeScript 型からの docgen（`docgenServer`）が既定で有効になり、React は `propTypes` を読まなくなった。
- 数が多いコンポーネントは Khan Wonder Blocks のように `table.category`（Visual style / Layout / Events など）でグループ化し、argTypes を別ファイルに切り出すと読みやすい。
- CSF 4 で `fn()` を入れた arg に `mockResolvedValue` などのモック API を使うときは、`storybook/test` の `mocked()` で包む（`expect(args.onSubmit).toHaveBeenCalled()` のような通常のアサーションはそのままでよい）。
- Storybook 10 から 11 への移行では、`argTypes.x.defaultValue` を `args` か `table.defaultValue` へ移し、render・decorator・play 内の `context.argTypes` 参照を `args` に置き換える必要がある。

## 参考

- [ArgTypes（Storybook docs）](https://storybook.js.org/docs/api/arg-types)
- [Controls（Storybook docs）](https://storybook.js.org/docs/essentials/controls)
- [Actions（Storybook docs）](https://storybook.js.org/docs/essentials/actions)
- [Args（Storybook docs）](https://storybook.js.org/docs/writing-stories/args)
- [MIGRATION.md（storybookjs/storybook）](https://github.com/storybookjs/storybook/blob/main/MIGRATION.md)
- [Carbon Button.stories.js](https://github.com/carbon-design-system/carbon/blob/main/packages/react/src/components/Button/Button.stories.js)
- [Adobe Spectrum S2 stories/utils.tsx](https://github.com/adobe/react-spectrum/blob/main/packages/@react-spectrum/s2/stories/utils.tsx)
