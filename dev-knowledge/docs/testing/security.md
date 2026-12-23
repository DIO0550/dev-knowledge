---
title: セキュリティテストでは許可された操作と拒否すべき操作を対にする
sidebar_label: セキュリティテスト
sidebar_position: 40
tags: [testing, security, authorization, testing-strategy]
---

## TL;DR

- セキュリティテストは、守るべき情報や操作に対して保護要件が満たされているかを確認する。ここでは自作アプリの認可を例にする。
- 認証済みでも、すべての注文を扱ってよいとは限らない。主体、対象、操作の関係を表にする。

## 概要・対象

テスト環境の架空利用者 A と B、それぞれの専用注文を用意する。一般利用者は本人の注文だけ参照・取消可能、サポート担当者には参照だけ許すという仕様を例にする。

## 仕組み・仕様

| 主体 | 対象 | 参照 | 取消 |
| --- | --- | --- | --- |
| A | A の注文 | 許可 | 許可 |
| B | A の注文 | 拒否 | 拒否 |
| 担当者 | A の注文 | 許可 | 拒否 |
| 未認証 | A の注文 | 認証が必要 | 認証が必要 |

まず正当な操作が通ることを確認する。全員が拒否されている状態では、拒否ケースだけが緑になってしまう。拒否時は応答に注文情報が含まれず、状態や返金依頼が変わらないことも確かめる。

## 使いどころ・注意点

画面のボタン表示とサーバーの認可判定は別々に検証する。エラー応答は製品が定めた情報開示方針に合わせる。記録には架空の識別子だけを使う。

この表の範囲は注文の認可だ。セッション、保存データ、ログなどの保護要件は OWASP ASVS などから対象を選び、別途検証する。

[テストの種類と使い分け一覧](./testing-guide.md) ｜ [API テスト](./api.md) ｜ [デシジョンテーブルテスト](./decision.md)

## 参考

- [OWASP — Application Security Verification Standard](https://asvs.owasp.org/)
- [OWASP — Authorization Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Authorization_Cheat_Sheet.html)
