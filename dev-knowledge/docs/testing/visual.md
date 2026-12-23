---
title: VRT は描画条件を固定して画像の差をレビューする
sidebar_label: ビジュアルリグレッションテスト（VRT）
sidebar_position: 29
tags: [testing, visual-regression, playwright, storybook]
---

## TL;DR

- VRT（visual regression testing）は、同じ状態の画面を基準画像と比較し、見た目の変化を検出する。
- ブラウザ、OS、フォント、画面幅、表示データの差を減らしてから許容差を考える。

## 概要・対象

注文金額の桁数が増えた。文字列は正しいが、幅 375 ピクセルでは末尾が購入ボタンの下に隠れる。テキストの一致だけではこの重なりを判定できない。

## 仕組み・仕様

Playwright Test の例では長い金額を持つテスト専用画面を用意する。`page` と `expect` はテスト内で利用できるものとする。

```ts
await page.setViewportSize({ width: 375, height: 812 })
await page.goto('/fixtures/checkout-long-price')
const summary = page.getByRole('region', { name: '注文内容' })
await expect(summary.getByText('1,234,567 円')).toBeVisible()
await expect(summary).toHaveScreenshot('long-price.png')
```

初回の基準画像は文字の欠けがないことを人が確認する。次回以降は基準、実際の画像、差分の 3 枚を見比べる。隣のパネルとの重なりを疑うなら、両方が入る範囲を撮影する。

## 使いどころ・注意点

時計や広告が変わるなら値を固定し、対象外の領域だけをマスクする。差分の閾値を大きくすると小さな欠けも消え得る。意図したデザイン変更であれば、変更理由と基準画像を同じレビューに載せる。

画像からクリック可能性や読み上げ順までは分からない。[Storybook で比較用の状態を分ける例](../storybook/docs-stories-vs-test-stories.md)も参照。

[テストの種類と使い分け一覧](./testing-guide.md) ｜ [スナップショットテスト](./snapshot.md) ｜ [UI コンポーネントテスト](./component.md) ｜ [互換性・クロスブラウザテスト](./compatibility.md)

## 参考

- [Playwright — Visual comparisons](https://playwright.dev/docs/test-snapshots)
- [Playwright — Best Practices](https://playwright.dev/docs/best-practices)
