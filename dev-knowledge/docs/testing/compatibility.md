---
title: 互換性テストは対応を約束した環境ごとに同じ業務結果を確かめる
sidebar_label: 互換性・クロスブラウザテスト
sidebar_position: 32
tags: [testing, compatibility, playwright, cross-browser-testing]
---

## TL;DR

- 互換性テストでは、サポート対象の環境や組み合わせで製品が期待どおりに動くかを調べる。
- Web ではブラウザのエンジン、OS、入力方法、実機でしか分からない制約を分けて選ぶ。

## 概要・対象

注文の備考欄に日本語を入力し、確認画面から戻って再編集する。PC のマウス操作で成功しても、スマートフォンのキーボードが確定ボタンを隠すかもしれない。

## 仕組み・仕様

| 検証手段 | 観測すること | 残るリスク |
| --- | --- | --- |
| Playwright で Chromium、Firefox、WebKit | 入力保持、再編集、送信内容 | 製品版ブラウザ固有の差 |
| モバイル設定での再現 | 狭い幅、タッチ向けレイアウト | 実 OS のソフトキーボード |
| 対応表に載せた実機 | IME の変換確定、スクロール、フォーカス | 他の OS バージョンとの差 |

Playwright の WebKit で通っても、特定の iOS Safari 実機を確認した記録にはならない。問い合わせの多い環境は製品名と OS 版まで記す。

## 使いどころ・注意点

全環境で全業務を回す前に、主要な注文経路はサポート対象ごと、幅や言語との掛け合わせはペアワイズなどで選ぶ。環境により見た目が違っても、入力値と注文結果が同じなら許容できるかを先に決める。

[テストの種類と使い分け一覧](./testing-guide.md) ｜ [ペアワイズテスト](./pairwise.md) ｜ [ビジュアルリグレッションテスト（VRT）](./visual.md)

## 参考

- [Playwright — Browsers](https://playwright.dev/docs/browsers)
- [NIST — Combinatorial Methods for Trust and Assurance FAQ](https://csrc.nist.gov/projects/automated-combinatorial-testing-for-software/faqs)
