---
title: UI コンポーネントテストは操作後に利用者が観測できる変化を確かめる
sidebar_label: UI コンポーネントテスト
sidebar_position: 14
tags: [testing, component-testing, storybook, testing-library]
---

## TL;DR

- UI コンポーネントテストは、画面部品を独立して描画し、操作と表示の関係を調べる。
- 依存先の返答を制御すると、通信中や失敗直後といった短い状態を安定して観測できる。

## 概要・対象

注文ボタンを押すと通信が終わるまで無効になる。即座に成功するスタブでは、通信中の二重押しを防げるか判断しづらい。

## 仕組み・仕様

### 通信の完了をテストから制御する

| 段階 | テストの操作 | 利用者からの観測 |
| --- | --- | --- |
| 初期 | 商品を選ぶ | 「注文する」が有効 |
| 処理中 | 押して応答を保留 | ボタンが無効、送信中と表示 |
| 失敗 | 保留した処理を失敗させる | エラー内容を表示し、再試行可能 |
| 再試行 | 次の送信を成功させる | 完了と注文番号が見える |

ボタンは役割と名前で探す。内部の `isLoading` が true でも、ボタンの無効化に結び付いていなければ二重送信を防げない。処理中に再操作を試し、送信依頼が 1 件のままかも観測する。

## 使いどころ・注意点

テストごとに未完了の通信を片付ける。通信時間を固定して待つと、速い環境では処理中を通り過ぎ、遅い環境では結果が出る前に検査してしまう。

[Storybook の実装例](../storybook/component-testing-with-addon-vitest.md)で状態を個別に再現できる。画面を再読み込みした後の注文の永続化は別の境界で検証する。

[テストの種類と使い分け一覧](./testing-guide.md) ｜ [ビジュアルリグレッションテスト（VRT）](./visual.md) ｜ [アクセシビリティテスト](./accessibility.md) ｜ [E2E テスト](./e2e.md)

## 参考

- [Testing Library — Guiding Principles](https://testing-library.com/docs/guiding-principles/)
- [Playwright — Best Practices](https://playwright.dev/docs/best-practices)
