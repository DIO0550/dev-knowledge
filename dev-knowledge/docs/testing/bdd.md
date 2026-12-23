---
title: TDD・BDD・ATDD は開発を何から始めるかで使い分ける
sidebar_label: TDD・BDD・ATDD
sidebar_position: 47
tags: [testing, bdd, tdd, acceptance-testing, cucumber]
---

## TL;DR

- TDD、BDD、ATDD はテストを使って設計や合意を進める開発の方法だ。単体や E2E と組み合わせられる。
- テスト駆動開発は短い実装サイクル、振る舞い駆動開発は具体例による共通理解、受け入れテスト駆動開発は受け入れ条件の具体化に注目する。

## 概要・対象

「再送時は二重注文にしない」という要望がある。再送と意図的な再購入をどう見分けるかを決めないままコードにすると、再購入まで拒否しかねない。

## 仕組み・仕様

### 同じ機能で組み合わせる例

1. BDD で業務担当者、開発者、テスト担当者が「同じキーの再送」と「別キーの再購入」を比較する。異なる内容に同じキーを使ったときの扱いも話し合う。
2. ATDD で、実装前に受け入れ可能な結果を履歴件数と在庫で定義する。
3. TDD で判定規則のテストを 1 件書き、意図した理由で失敗することを確認する。通るだけの実装を加え、通った状態で整理する。次の例へ進む。

```gherkin
Feature: Order submission
  Scenario: Retrying the same order
    Given a customer has placed an order with key "K"
    When the customer resubmits the same order with key "K"
    Then the customer has exactly one order
    And stock has decreased by one unit in total
```

## 使いどころ・注意点

この順番は組み合わせの一例で、3 工程が必須という意味ではない。Gherkin を書くだけでは議論の抜けは埋まらない。Cucumber を使う場合も、このシナリオを API 経由で検証するか UI 経由にするかは別に選べる。

[Given と Then で検証する内容の違い](../cucumber/assertion-boundaries.md)では、準備の失敗と業務上の失敗を分けている。

[テストの種類と使い分け一覧](./testing-guide.md) ｜ [受け入れテスト（UAT など）](./acceptance.md) ｜ [例示・パラメータ化テスト](./examples.md)

## 参考

- [Martin Fowler — Test Driven Development](https://martinfowler.com/bliki/TestDrivenDevelopment.html)
- [Cucumber — Behaviour-Driven Development](https://cucumber.io/docs/bdd/)
- [JSTQB Foundation Level v4.0.J02（第 2〜4 章、テストレベルと技法）](https://jstqb.jp/dl/JSTQB-SyllabusFoundation_VersionV40.J02.pdf)
