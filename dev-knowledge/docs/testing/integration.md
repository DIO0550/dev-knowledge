---
title: 結合テストでは接続を確かめたい相手を実際に動かす
sidebar_label: 結合・統合テスト
sidebar_position: 8
tags: [testing, integration-testing, testcontainers]
---

## TL;DR

- 結合テスト（integration testing、統合テスト）は、部品間のインターフェースや相互作用を調べる。
- 検証したい接続と、代役を使う接続を分けて記録すると、成功の意味が明確になる。

## 概要・対象

注文の重複を防ぐため、利用者 ID と再送キーの組に一意制約を設ける。メモリ上のリポジトリが正しく重複を防いでも、本番用の移行 SQL に制約があるかは分からない。

## 仕組み・仕様

### 境界ごとに観測を変える

| 接続 | 実際に動かすもの | 失敗例 |
| --- | --- | --- |
| 保存処理と DB | リポジトリ、移行 SQL、本番と同系の DB | 列の指定漏れ、制約違反の変換漏れ |
| 注文と配送の各システム | 双方の検証環境と通信設定 | 配送 API の認証や単位の不一致 |

前者はシステム内部のコンポーネント統合、後者は独立したシステム同士のシステム統合に対応する。どちらもテストの焦点は接続にある。

DB の例では、A と K を保存してコミットし、別トランザクションでもう一度 A と K を保存する。重複として処理され、さらに別の読み取りで 1 件だけ残ることを確認する。B と K なら保存できることも試す。

## 使いどころ・注意点

テスト用トランザクションが終了時にロールバックされる構成ではコミット後の処理を通らない場合がある。[Spring のロールバックで見逃す失敗](../java/transaction/transactional-test-rollback-false-positive.md)を参照。

実 DB を使っても配送側をスタブにしていれば、配送先の仕様変更や接続先 URL の誤りは検出できない。

[テストの種類と使い分け一覧](./testing-guide.md) ｜ [単体テスト](./unit.md) ｜ [システムテスト](./system.md) ｜ [契約テスト](./contract.md)

## 参考

- [JSTQB Foundation Level v4.0.J02（第 2〜4 章、テストレベルと技法）](https://jstqb.jp/dl/JSTQB-SyllabusFoundation_VersionV40.J02.pdf)
- [Martin Fowler — Integration Test](https://martinfowler.com/bliki/IntegrationTest.html)
- [PostgreSQL — Transaction Isolation](https://www.postgresql.org/docs/current/transaction-iso.html)
