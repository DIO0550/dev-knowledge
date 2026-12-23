---
title: モデルベーステストは簡略化した仕様と実装を操作ごとに照合する
sidebar_label: モデルベーステスト
sidebar_position: 24
tags: [testing, model-based-testing, property-based-testing]
---

## TL;DR

- モデルベーステスト（MBT）は仕様を表すモデルからケースや期待結果を導く。ここではコマンド列を生成して実装と比べる方式を扱う。
- モデルを簡単な規則で書くと、実装と同じ誤りを再現するリスクを下げられる。

## 概要・対象

予約とキャンセルを繰り返した後に在庫がずれる。実装はイベントを差分集計する。テストでは有効な予約番号の集合だけを持ち、初期在庫 2 から集合の大きさを引けば残数を表せる。

## 仕組み・仕様

| 操作 | モデルの有効予約 | 期待する残数 |
| --- | --- | --- |
| A を予約 | A | 1 |
| B を予約 | A、B | 0 |
| A を取消 | B | 1 |
| A を再度取消 | B | 1 |

fast-check のコマンドで表すなら `check` がモデル上の実行前提を、`run` が実際の操作とモデル更新、照合を担当する。`fc.commands` で列を生成し、同期なら `fc.modelRun`、非同期なら `fc.asyncModelRun` を使う。

最後の行だけ実装が 2 を返せば、取消済みの予約まで加算したと分かる。開始時にモデルと実装をリセットし、操作ごとの残数を比較する。

## 使いどころ・注意点

`check` で「有効な予約の取消」だけを許すと、肝心の再取消が走らない。拒否や無変更を検証する操作も明示的に用意する。

単純な数個の遷移なら手書きの状態遷移表で十分なこともある。長い操作列で失敗したら seed、path、コマンド用の replayPath と失敗列を残す。

[テストの種類と使い分け一覧](./testing-guide.md) ｜ [状態遷移テスト](./state.md) ｜ [プロパティベーステスト](./property.md)

## 参考

- [fast-check — Model based testing](https://fast-check.dev/docs/guides/model-based-testing/)
- [JSTQB Foundation Level v4.0.J02（第 2〜4 章、テストレベルと技法）](https://jstqb.jp/dl/JSTQB-SyllabusFoundation_VersionV40.J02.pdf)
