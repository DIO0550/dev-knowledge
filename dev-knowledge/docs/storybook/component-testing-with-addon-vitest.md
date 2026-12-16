---
title: Storybook のコンポーネントテストは addon-vitest が標準
sidebar_label: addon-vitest によるテスト
tags: [storybook, vitest, testing, accessibility, visual-regression]
---

## TL;DR

- Storybook 9 で Vitest 連携が `@storybook/addon-vitest` として正式化され、Story がそのまま Vitest のブラウザモード（Playwright）でテストとして走るようになった。
- Storybook 11（2026-12-01）で Jest ＋ Playwright ベースの `@storybook/test-runner` はサポート終了・非互換になった。addon-vitest は Vitest 4 以上が必要。
- addon-vitest は Vite ベースのフレームワーク専用。webpack 構成（`@storybook/nextjs` など）は `nextjs-vite` などへの移行が前提になる。
- a11y は `parameters.a11y.test` を `'error'` にするとテスト失敗として扱われる。VRT（スナップショット）は addon-vitest の範囲外で、公式は Chromatic を案内する。
- 実務ブログでは「ロジック・hooks は通常のユニットテスト、UI の振る舞いは Story ＋ play、見た目は VRT、少数の E2E」という併用が多い。「全部 Story で書く」が多数派だという根拠は見つからなかった。

## 概要・対象

Storybook 9〜11 のテスト機能（Storybook Test）の仕組みと、test-runner からの移行で気をつける点をまとめる。数値・仕様は 2026-12 時点（Storybook 11.0.2、Vitest 5 系）のもの。

## 仕組み・仕様

### 変遷

| バージョン | 変化 |
| --- | --- |
| 8.3 | `@storybook/experimental-addon-test` として Vitest 連携が登場 |
| 9.0 | `@storybook/addon-vitest` に改名・正式化。`@storybook/test` は `storybook/test` としてコアに統合。テストウィジェット・watch・カバレッジ・a11y をまとめて Storybook Test と呼ぶ |
| 10.0 | ESM のみ。`sb.mock` によるモジュールモック、実験的な `.test` 構文を追加 |
| 10.6 | 実験的な Playwright CT 連携（`createPlaywrightTest`）を削除 |
| 11.0 | test-runner を非サポート化。addon-vitest は Vitest 4 以上必須。`storybook/test` が `@vitest/expect` / `@vitest/spy` 5 系ベースに |

### インタラクションテスト

```tsx
import { expect, fn } from 'storybook/test';

export const SubmitForm: Story = {
  args: { onSubmit: fn() },
  play: async ({ canvas, userEvent, args }) => {
    await userEvent.type(canvas.getByRole('textbox', { name: '氏名' }), '山田 太郎');
    await userEvent.click(canvas.getByRole('button', { name: '送信' }));
    await expect(args.onSubmit).toHaveBeenCalled();
  },
};
```

- play のコンテキストには `canvas`（Story にスコープされた Testing Library クエリ）、`userEvent`、`args`、`mount`、`step` が入る。`userEvent` と `expect` は必ず `await` する。
- `mount` を分割代入すると、レンダリング前に日付のモックなどを差し込める。

### addon-vitest の実行

- `npx storybook add @storybook/addon-vitest` で導入し、`vitest --project=storybook` で実行する。Storybook のサーバーを起動しておく必要はない。
- 既定では `test` タグが付いた Story だけが対象になる（全 Story に既定で付いている）。
- test-runner からの移行では、test-runner と `addon-coverage` を削除し、CI からビルド・serve・待機のステップを消す。test-runner の `preVisit` / `postVisit` フックやスナップショットテストには直接の代替がない。

### a11y・VRT・ポータブルストーリー

- `@storybook/addon-a11y`（axe-core）の `parameters.a11y.test` は `'off'`（自動実行しない）/ `'todo'`（警告のみ）/ `'error'`（失敗にする）の 3 値。自動チェックで見つかるのは WCAG 問題の「up to 57%」と公式自身が書いている。
- VRT の公式の道筋は Chromatic（`@chromatic-com/storybook`）。addon-vitest の移行ガイドは画像スナップショットの代替として `storybook-addon-vis` を挙げる。Argos も Vitest プラグインを出している。
- `composeStories` によるポータブルストーリーは、Jest や素の Vitest で Story を再利用する用途として残っている。ただし公式は addon-vitest でのテストを推奨している。

## 使いどころ・注意点

### どれくらい主流か

npm の週間ダウンロード（2026-11-30〜12-06）は次のとおり。`npm create storybook` の推奨セットアップがテスト系パッケージを含むため、実利用より多めに出ている点に注意する。

| パッケージ | 2026 年同週 | 2025 年同週 |
| --- | --- | --- |
| `@storybook/addon-vitest` | 11.54M | 0.84M |
| `@storybook/test-runner` | 2.82M | 1.64M |
| `@storybook/react-vite` | 30.3M | - |
| `@storybook/nextjs`（webpack） | 2.88M | - |

- 公式（Storybook ブログ）は「Story はコンポーネントテストを兼ねる」「純粋なロジックにはユニットテスト」という立場である。
- 採用例：PKSHA（Storybook 10.1 ＋ Vitest 4 で test-runner から移行し、Jest と Vitest の混在を解消）、レバテック LAB（Testing Trophy で役割分担）、Red Hat（959 Story を MSW 付きで CI 実行）。
- 慎重論：サイボウズ（Storybook 7 と test-runner の時代に、遅さと不安定さから結合テストを Jest ＋ Testing Library へ戻し、Storybook は VRT 専用にした。addon-vitest 以前の話である）。「1 Story に play は 1 つなので大規模なテストスイート向きではない」という指摘もある。

### ハマりどころ

- Vite 必須。`npx storybook automigrate nextjs-to-nextjs-vite` などで移行する。`nextjs-vite` では `webpackFinal` が使えず Babel もなく、Server Actions は非対応、RSC は実験的である。
- GitHub Actions で「Failed to fetch dynamically imported module」「Cannot connect to the iframe」やハングが起きる既知の不安定さがある（Issue #33347、2026-10 時点で未解決）。`optimizeDeps.include` への事前登録、`--no-file-parallelism`、`--shard`、`isolate: false` などが回避策として挙がっている。
- ルートの Vitest 設定に置いた `setupFiles` や `environment`（jsdom など）が Story 側に干渉することがある。ユニットテスト用の project 側に移す。
- Storybook 11 では Vitest の setup ファイル内で `setProjectAnnotations` を呼ぶとエラー（`SB_ADDON_VITEST_0002`）になる。ポータブルストーリーを素の Vitest / Jest で使う場合は従来どおり必要。
- 公式ドキュメント内でも最低バージョンの記述が食い違っている（addon ページは Vitest 3.0 以上、v11 の移行ガイドは 4.0 以上）。新しい方（移行ガイド）に合わせる。

## まとめ

Storybook でテストするなら addon-vitest 一択になった。ただし Story だけで全部をテストするのではなく、ロジックはユニットテスト、見た目は VRT と役割を分けるのが実務での多数派である。

## 参考

- [Storybook 9（Storybook blog）](https://storybook.js.org/blog/storybook-9/)
- [Storybook 11（Storybook blog）](https://storybook.js.org/blog/storybook-11/)
- [Interaction testing（Storybook docs）](https://storybook.js.org/docs/writing-tests/interaction-testing)
- [Vitest addon（Storybook docs）](https://storybook.js.org/docs/writing-tests/integrations/vitest-addon)
- [Migrating from test-runner（Storybook docs）](https://storybook.js.org/docs/writing-tests/integrations/vitest-addon/migration-guide)
- [Accessibility testing（Storybook docs）](https://storybook.js.org/docs/writing-tests/accessibility-testing)
- [MIGRATION.md（storybookjs/storybook）](https://github.com/storybookjs/storybook/blob/main/MIGRATION.md)
- [Remove test-runner support（PR #37518）](https://github.com/storybookjs/storybook/pull/37518)
- [Vitest addon flaky in CI（Issue #33347）](https://github.com/storybookjs/storybook/issues/33347)
- [Component testing: a practical guide（Storybook blog）](https://storybook.js.org/blog/component-testing-a-practical-guide-for-frontend-developers/)
- [PKSHA の Storybook ＋ Vitest 移行（Zenn）](https://zenn.dev/pksha/articles/299bd7d53ac9c5)
- [レバテック LAB の記事](https://levtech.jp/media/detail_856/)
- [サイボウズのフロントエンドテスト見直し](https://blog.cybozu.io/entry/2024/08/13/140000)
- [How we turned Storybook into a behavioral verification engine（Red Hat Developer）](https://developers.redhat.com/articles/2026/04/29/how-we-turned-storybook-behavioral-verification-engine)
