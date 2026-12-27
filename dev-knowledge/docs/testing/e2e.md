---
title: E2E テストは利用者の目的が完了する地点まで追う
sidebar_label: E2E テスト
sidebar_position: 11
tags: [testing, e2e-testing, playwright, test-pyramid]
---

## TL;DR

- E2E（end-to-end）テストは、選んだ業務の入口から最終結果までをつないで試す。
- ブラウザを使うかに加え、終点・実際に動かすサービス・代役の範囲を記載する。

## 概要・対象

購入ボタンが押せて「受付済み」と表示された。しかし再ログインすると履歴にない。購入者にとって必要な結果を「確定した注文を後から参照できる」と置けば、どこまで検証するかが決まる。

## 仕組み・仕様

### 同じ購入でも入口を選べる

| 入口 | 通す経路 | 拾える故障 |
| --- | --- | --- |
| ブラウザ | カート、確認、注文 API、履歴画面 | ボタンの無反応、画面の送信漏れ |
| 公開 API | 注文 API、キュー、保存、履歴 API | イベント未達、保存後の検索漏れ |

専用の利用者と商品を作り、注文番号を記録し、別画面でその番号と金額と確定状態を照合する。最新行だけを見ると並列テストの注文でも成功し得る。非同期反映は上限時間を決めて状態を待つ。

「発送まで」が目的なら履歴表示で終えると短すぎる。配送の代役に依頼が届いた所までなら、その範囲をテスト名に含める。

## 使いどころ・注意点

全割引パターンをブラウザで再現すると失敗の切り分けに手間がかかる。割引の組み合わせは計算側で検証し、画面をまたぐ代表例を残す。

[Java の API E2E とブラウザ E2E の構成](../java/testing/java-e2e-test-scope-and-pyramid.md)では、アプリ境界を実際にどこに置くか比較できる。

[テストの種類と使い分け一覧](./testing-guide.md) ｜ [システムテスト](./system.md) ｜ [API テスト](./api.md) ｜ [スモークテスト](./smoke.md)

## 参考

- [Ham Vocke — The Practical Test Pyramid](https://martinfowler.com/articles/practical-test-pyramid.html)
- [Google Testing Blog — Just Say No to More End-to-End Tests](https://testing.googleblog.com/2015/04/just-say-no-to-more-end-to-end-tests.html)
- [Playwright — Best Practices](https://playwright.dev/docs/best-practices)
