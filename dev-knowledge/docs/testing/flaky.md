---
title: 不安定なテストでは再試行前の失敗を残して原因を絞る
sidebar_label: 不安定なテスト（flaky test）
sidebar_position: 48
tags: [testing, flaky-tests, ci-cd, playwright]
---

## TL;DR

- flaky test は、同じ版を同じ条件で試しているつもりでも成功と失敗が入れ替わるテストだ。
- 再試行は切り分け材料になる。再実行で通ったことだけから製品の競合を除外できない。

## 概要・対象

注文後に履歴を開く E2E が並列実行時だけ失敗する。再試行では成功する。読み込みの遅延、別のテストによる上書き、実装の競合のどれも考えられる。

## 仕組み・仕様

| 一つだけ変える条件 | 観察 | 次の確認 |
| --- | --- | --- |
| 単独で実行 | 単独なら安定 | 共用の利用者・注文データを分離 |
| 並列数を戻し、注文 ID で特定 | 安定する | 最新行を前提にしていないか |
| ID で特定しても失敗 | 後から反映される | 仕様の反映期限と実測を比較 |
| 期限後にも欠落 | イベントに抜け | 製品側の失敗として追跡 |

初回のトレース、注文 ID、時刻、ワーカー番号、データ作成と破棄の順序を保存する。一定秒数眠る処理は、対象の状態を期限付きで待つ検査に置き換える。

## 使いどころ・注意点

Playwright は再試行で通ったものを flaky として区別できる。失敗率は初回と再試行後を分ける。隔離する場合は担当者と復帰条件を記録し、重要な検証が無期限に外れないようにする。

[Java の E2E での計測と再試行](../java/testing/java-e2e-ci-speed-and-flaky-tests.md)も参照。

[テストの種類と使い分け一覧](./testing-guide.md) ｜ [E2E テスト](./e2e.md) ｜ [並行性テスト](./concurrency.md)

## 参考

- [Playwright — Retries](https://playwright.dev/docs/test-retries)
- [Playwright — Best Practices](https://playwright.dev/docs/best-practices)
