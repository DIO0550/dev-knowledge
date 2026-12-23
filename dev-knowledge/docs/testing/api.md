---
title: API テストは応答と処理後の状態を対で確かめる
sidebar_label: API テスト
sidebar_position: 12
tags: [testing, api, integration-testing, playwright]
---

## TL;DR

- API テストは公開された操作を通して入力と結果を確かめる。ここでは HTTP API を扱う。
- 同じ URL でも、制御層だけで試すか実サーバーと DB を通すかで対象範囲が変わる。

## 概要・対象

数量は整数 1〜10。無効な数量なら 422 とエラーコードを返し、注文を作らない仕様とする。ステータスが正しくても、先に在庫を引いていたら不具合だ。

## 仕組み・仕様

| 入力 | 応答の契約 | 独立した観測 |
| --- | --- | --- |
| 数量 1 | 201 と注文 ID | その ID の数量が 1 |
| 数量 0 | 422 と `INVALID_QUANTITY` | 履歴と在庫が変わらない |
| 必須項目なし | 400 と項目名 | 注文イベントなし |

テスト専用の利用者で実行前の履歴を読み、リクエスト後の履歴と比べる。無効な入力に対する一般的な 4xx だけを許すと、認証設定が壊れた 401 も成功扱いになる。

同期的な保存は再取得で確かめられる。イベントが非同期なら、処理完了の観測点を用意してから件数を確認する。

## 使いどころ・注意点

Spring で Web 層に限定するスライステストなら、入力の変換や検証エラーを安く試せる。実際の保存まで含めたい場合は[実ポートと Testcontainers の例](../java/testing/spring-boot-api-e2e-random-port-testcontainers.md)が参考になる。

400 と 422 の割り当てはこの API の取り決めだ。利用側が依存する部分をサービス間で継続的に照合したい場合は契約テストを加える。

[テストの種類と使い分け一覧](./testing-guide.md) ｜ [契約テスト](./contract.md) ｜ [結合・統合テスト](./integration.md) ｜ [E2E テスト](./e2e.md)

## 参考

- [Playwright — API testing](https://playwright.dev/docs/api-testing)
- [Spring Boot — Testing Spring Boot Applications](https://docs.spring.io/spring-boot/reference/testing/spring-boot-applications.html)
