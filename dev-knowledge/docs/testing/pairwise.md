---
title: ペアワイズ法で任意の二因子の値の組を網羅する
sidebar_label: ペアワイズテスト
sidebar_position: 21
tags: [testing, pairwise, combinatorial-testing]
---

## TL;DR

- ペアワイズ法（pairwise、all-pairs）は任意の 2 因子について、可能な値のペアを少なくとも 1 回含める。
- 3 条件がそろったときだけ起こる不具合は見逃し得る。重要な組は個別に加える。

## 概要・対象

ブラウザ、会員区分、決済方法をそれぞれ 2 水準に絞る。全件は 2 × 2 × 2 で 8 通り。全組が利用可能な注文画面を想定する。

## 仕組み・仕様

| ケース | ブラウザ | 区分 | 決済 |
| --- | --- | --- | --- |
| 1 | Chromium | 会員 | カード |
| 2 | Chromium | ゲスト | 代引き |
| 3 | Firefox | 会員 | 代引き |
| 4 | Firefox | ゲスト | カード |

「ブラウザと区分」「ブラウザと決済」「区分と決済」のそれぞれで 4 組がすべて出る。各ケースでは注文番号、決済区分、金額を照合する。入力を減らす技法は期待値を決めてくれない。

Firefox・会員・カードの組は表にない。会員向けの保存済みカードが Firefox で使えない障害はこの 4 件では再現しない。

## 使いどころ・注意点

利用実績の多い組、過去の障害、重大な決済条件は固定ケースで加える。必要なら特定の 3 因子で全組を求める。

ゲストは代引き不可という制約があれば、該当行を消すだけでは Chromium と代引きのペアも消える。制約を生成時に渡し、許されるペアが残っているか再集計する。

[テストの種類と使い分け一覧](./testing-guide.md) ｜ [デシジョンテーブルテスト](./decision.md) ｜ [互換性・クロスブラウザテスト](./compatibility.md)

## 参考

- [NIST — Combinatorial Methods for Trust and Assurance FAQ](https://csrc.nist.gov/projects/automated-combinatorial-testing-for-software/faqs)
- [JSTQB Foundation Level v4.0.J02（第 2〜4 章、テストレベルと技法）](https://jstqb.jp/dl/JSTQB-SyllabusFoundation_VersionV40.J02.pdf)
