---
title: データ移行テストは件数に加えて対応関係と業務上の意味を照合する
sidebar_label: データ移行テスト
sidebar_position: 39
tags: [testing, data-migration, integration-testing, database]
---

## TL;DR

- データ移行テストは、変換前後の対応ルールを定めて欠損・重複・誤変換を調べる。
- 同じ時点のデータを比較する。書き込みが続く移行では未反映の差分と変換ミスを区別する。

## 概要・対象

旧システムでは注文ごとに合計金額を持ち、新システムでは複数の明細に分ける。旧 2 行が新 5 行になっても正しい場合がある。逆に全体の総額が一致しても注文間で取り違えた可能性がある。

## 仕組み・仕様

次は PostgreSQL で注文別に比較する例だ。旧 ID は一意、金額は同一通貨の整数、各注文には最低 1 行の明細が必要とする。

```sql
WITH totals AS (
  SELECT order_id, sum(amount) AS total
  FROM new_lines
  GROUP BY order_id
)
SELECT o.id, t.order_id, o.total, t.total
FROM old_orders AS o
FULL OUTER JOIN totals AS t ON o.id = t.order_id
WHERE o.id IS NULL OR t.order_id IS NULL
   OR o.total IS DISTINCT FROM t.total;
```

差分 0 行が期待値だ。片側だけの ID も検出する。さらに明細 ID の重複、通貨、日時変換、利用者とのひも付けを別に検証する。同じ額の商品を入れ替えた誤りは上の比較を通る。

## 使いどころ・注意点

移行前の複製でリハーサルし、中断後に再実行して二重取り込みがないかも確認する。切り替え時は比較基準となる時刻や処理済み位置を合わせ、差分の許容条件と切り戻し判断を残す。

[テストの種類と使い分け一覧](./testing-guide.md) ｜ [差分テスト](./differential.md) ｜ [障害復旧・フェイルオーバーテスト](./recovery.md)

## 参考

- [AWS DMS — Data validation](https://docs.aws.amazon.com/dms/latest/userguide/CHAP_Validating.html)
- [PostgreSQL — Modifying Tables](https://www.postgresql.org/docs/current/ddl-alter.html)
