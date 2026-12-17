---
title: 決済額を表す record は通貨の単位に合わせて BigDecimal のスケールをそろえる
tags: [java, best-practices, big-decimal, record, domain-type, value-semantics]
---

## TL;DR

- `BigDecimal` の `compareTo` は数値を比較し、`equals` はスケールも比較する。`10.0` と `10.00` は前者で同値、後者で別の値になる。
- 確定した決済額には通貨ごとの単位を持たせる。計算途中の単価や税額には必要な精度を残し、丸める時点を決める。
- `setScale(2, RoundingMode.UNNECESSARY)` は、値を変えずに小数点以下 2 桁で表せる金額だけを受け付ける。

## 遭遇した問題

注文 API が返す金額は `10.0`、決済明細の金額は `10.00`。どちらも 10 ドルなのに、金額をそのまま record に入れて照合すると不一致になる。

JDK 21 で次を `PriceCheck.java` に保存し、`java PriceCheck.java` で実行する。

```java
import java.math.BigDecimal;
import java.math.RoundingMode;
import java.util.HashSet;
import java.util.List;

class PriceCheck {
    record RawPrice(BigDecimal amount) {}

    record Usd(BigDecimal amount) {
        Usd {
            amount = amount.setScale(2, RoundingMode.UNNECESSARY);
        }
    }

    public static void main(String[] args) {
        var order = new BigDecimal("10.0");
        var payment = new BigDecimal("10.00");

        System.out.println(order.compareTo(payment));
        System.out.println(new RawPrice(order).equals(new RawPrice(payment)));
        System.out.println(new HashSet<>(List.of(order, payment)).size());

        var prices = List.of(new Usd(order), new Usd(payment));
        System.out.println(prices.get(0).equals(prices.get(1)));
        System.out.println(new HashSet<>(prices).size());
    }
}
```

```text
0
false
2
true
1
```

## 原因

`BigDecimal` は整数とスケールの組で数を表す。`10.0` は整数 100 を 10 で割った値、`10.00` は整数 1000 を 100 で割った値だ。数値は等しくても、スケールはそれぞれ 1 と 2 になる。

record が自動生成する `equals` は参照型の各要素をその型の等価性に従って比較する。`RawPrice` の比較には `BigDecimal.equals` が使われる。照合処理の 1 か所を `compareTo` に直しても、`HashSet` に 2 件残る理由はここにある。

## 解決

同じ通貨の金額が数値として一致するかをその場で判定するなら `order.compareTo(payment) == 0` でよい。今回のように値の等価性を複数の場所で使う場合は、ドルをセント単位で扱うという決まりを `Usd` に置く。これで record の `equals` と `hashCode` を両方とも自動生成に任せられる。

| 入力 | `Usd` の生成結果 | 理由 |
| --- | --- | --- |
| `10.0` | `10.00` | 末尾に 0 を足せる |
| `10.000` | `10.00` | 末尾の 0 を取り除ける |
| `10.005` | `ArithmeticException` | セント単位にするには丸めが必要 |

請求額をセント単位に確定する処理と、入力された文字列の桁数を検査する処理は分ける。`10.000` という表記自体を禁止したいなら、入力時に桁数も検査する。税額計算などで丸めが必要なら、どの段階で何桁に丸めるかを計算側で決めてから `Usd` を作る。

### 通貨の単位と等価性をどこで決めるか

Java SE 25 でも `BigDecimal.equals` はスケールを区別する。次の 3 実装は通貨を考慮する点で共通しているが、桁数や等価性の扱いは異なる（2026 年 12 月 12 日確認）。

| 実装 | 金額の扱い | 向いている要件 |
| --- | --- | --- |
| [Joda-Money の Money.of](https://github.com/JodaOrg/joda-money/blob/39d5bbf91c01dcac8234cc2fb3ac167320df670c/src/main/java/org/joda/money/Money.java#L70-L98) | 2 引数版は通貨の桁数を超える入力を拒否する。丸め方法を渡せる 3 引数版は指定された方法で桁数をそろえる | 入力桁数の超過と、計算結果の丸めを区別する |
| [Apache Fineract の Money](https://github.com/apache/fineract/blob/7b90ff0d09034946e5427ff4f3156261138edf37/fineract-core/src/main/java/org/apache/fineract/organisation/monetary/domain/Money.java#L40-L54) | 生成時に通貨設定の桁数と丸め方法を適用する。整数単位の通貨には指定された倍数に丸める処理もある | 通貨別の運用ルールを金額型に集める |
| [Moneta の Money](https://github.com/JavaMoney/jsr354-ri/blob/dd0e4bf3b5ff60ce6c2db384711cd01bbcbd22a3/moneta-core/src/main/java/org/javamoney/moneta/Money.java#L676-L711) | 通貨が一致し、金額の `compareTo` が 0 なら同じ Money と判定する。`hashCode` では末尾の 0 を除いた数値を使う | 表現の桁数が異なる金額も同じキーとして扱う |

差が出るのは文字列 `"10.000"` から作ったドル額だ。この記事の `Usd` は `10.00` として受け入れる。Joda-Money の `Money.of(USD, amount)` はスケール 3 の時点で拒否する。要件を決めるときは、端数のある `10.005` と、余分な 0 だけの `10.000` を別々にテストするとよい。

## まとめ

この例の `Usd` はセント単位の確定額に使う。複数の通貨を扱うなら通貨も等価性に含め、計算途中の金額は確定時まで必要な精度を保つ。

## 参考

- [Java SE 21 API — BigDecimal の数値比較と等価性](https://docs.oracle.com/en/java/javase/21/docs/api/java.base/java/math/BigDecimal.html)
- [Java SE 21 API — BigDecimal.setScale](https://docs.oracle.com/en/java/javase/21/docs/api/java.base/java/math/BigDecimal.html#setScale(int,java.math.RoundingMode))
- [Java SE 21 API — Record.equals と hashCode](https://docs.oracle.com/en/java/javase/21/docs/api/java.base/java/lang/Record.html)
- [Java SE 25 API — BigDecimal の比較とスケール](https://docs.oracle.com/en/java/javase/25/docs/api/java.base/java/math/BigDecimal.html)
- [Joda-Money User Guide — Money と BigMoney](https://www.joda.org/joda-money/userguide.html)
