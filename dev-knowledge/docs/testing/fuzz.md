---
title: ファズテストでは入力を変化させて想定外の失敗を探す
sidebar_label: ファズテスト
sidebar_position: 25
tags: [testing, fuzz-testing, go, property-based-testing]
---

## TL;DR

- ファズテスト（fuzzing）は、多数の入力を自動で生成・変形して予想外の振る舞いを探す。
- Go の標準ファザーは実行時のカバレッジを手掛かりに入力を変化させる。失敗の条件はテスト側でも指定できる。

## 概要・対象

自作の注文番号表示関数は文字列の先頭に付く `ORD-` を一度だけ除く。空文字や途中までしかない接頭辞も受け取り、接頭辞がなければ元のまま返す。

## 仕組み・仕様

Go 1.18 以降のモジュール内で `label_test.go` として実行する。ここでは自作のごく小さな関数と、標準ライブラリで表した期待値を照合する。

```go
package label

import (
    "strings"
    "testing"
)

func label(s string) string {
    if len(s) >= 4 && s[:4] == "ORD-" {
        return s[4:]
    }
    return s
}

func FuzzLabel(f *testing.F) {
    f.Add("ORD-123")
    f.Add("")
    f.Add("ORD-ORD-7")
    f.Fuzz(func(t *testing.T, s string) {
        if label(s) != strings.TrimPrefix(s, "ORD-") {
            t.Errorf("unexpected label for %q", s)
        }
    })
}
```

`go test` はシードなどの固定例を実行する。`go test -fuzz=FuzzLabel -fuzztime=5s` で探索する。失敗時に保存された再現入力は次回以降の回帰に利用できる。

## 使いどころ・注意点

一般に、ファジングは入力の探索に、プロパティベーステストは成立すべき性質の記述に重点を置く。両者は重なる。異常終了だけを検出条件にすると、誤った表示を返して正常終了する例は検出できない。

実行時間の上限を決め、各入力の処理を独立させる。探索した秒数から入力の全網羅は主張できない。

[テストの種類と使い分け一覧](./testing-guide.md) ｜ [プロパティベーステスト](./property.md) ｜ [例示・パラメータ化テスト](./examples.md)

## 参考

- [Go — Go Fuzzing](https://go.dev/doc/security/fuzz/)
- [fast-check — What is Property-Based Testing?](https://fast-check.dev/docs/introduction/what-is-property-based-testing/)
