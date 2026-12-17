---
title: Collectors.toMap のキー重複は明細を合算するか残すかで対処を決める
tags: [java, best-practices, stream, collectors, collections, aggregate]
---

## TL;DR

- 2 引数の `Collectors.toMap` は同じキーが 2 回現れると `IllegalStateException` を投げる。重複がデータ異常なら、この挙動を利用できる。
- 商品別の合計数量は `toMap` と `Integer::sum` で求められる。グループごとに何を集計するかを強調するなら `groupingBy` と `summingInt` を組み合わせる。
- 同じ商品の明細を後で 1 件ずつ使うなら、`groupingBy` で商品別のリストを作る。

## 遭遇した問題

注文の明細を商品コードで引けるようにしたところ、同じ商品を別の配送先にも送る注文でだけ変換に失敗する。商品 A は東京に 2 個、札幌に 3 個。どちらも正しい明細だ。

JDK 21 で次を `OrderLines.java` に保存し、`java OrderLines.java` で実行する。比較のために最初の例外だけを捕捉している。

```java
import java.util.List;
import java.util.Map;
import java.util.stream.Collectors;

class OrderLines {
    record Line(String sku, String destination, int quantity) {}

    public static void main(String[] args) {
        var lines = List.of(new Line("A", "東京", 2), new Line("A", "札幌", 3));

        try {
            lines.stream().collect(Collectors.toMap(Line::sku, Line::quantity));
        } catch (IllegalStateException e) {
            System.out.println(e.getClass().getSimpleName());
        }

        Map<String, Integer> totals = lines.stream()
            .collect(Collectors.toMap(Line::sku, Line::quantity, Integer::sum));
        Map<String, Integer> bySku = lines.stream()
            .collect(Collectors.groupingBy(Line::sku, Collectors.summingInt(Line::quantity)));
        Map<String, List<Line>> shipments = lines.stream()
            .collect(Collectors.groupingBy(Line::sku));

        System.out.println("出庫数 " + totals.get("A"));
        System.out.println("集計結果は同じか " + totals.equals(bySku));
        for (var line : shipments.get("A")) {
            System.out.println(line.destination() + " " + line.quantity());
        }
    }
}
```

```text
IllegalStateException
出庫数 5
集計結果は同じか true
東京 2
札幌 3
```

## 原因

元の 2 行は配送先が違うが、`Line::sku` が取り出すキーは両方とも `"A"` だ。2 引数の `toMap` はキーごとに値が 1 件に決まることを前提にしている。数量が両方とも 2 だったとしても、同じキーの 2 件目で失敗する。

## 解決

先に、変換後のデータを何に使うのかを決める。

| 用途 | 商品 A に対して必要な情報 | 選ぶ処理 |
| --- | --- | --- |
| 商品マスターを取り込む | 商品コードごとに 1 件だけ | 2 引数の `toMap` で重複時に失敗させる |
| 倉庫から商品を取り出す | 合計 5 個 | 3 引数の `toMap` で 2 と 3 を足す |
| 送り状を作る | 東京 2 個と札幌 3 個 | `groupingBy` で両方の明細を残す |

例外を消すためだけに `(first, second) -> first` を指定すると、東京の 2 個だけが残り、出庫数が 3 個足りなくなる。逆に合計の 5 だけから配送先は復元できない。出庫と配送の両方に使うなら、元の明細を保持したまま出庫用の合計を別に作る。

### toMap と groupingBy のどちらでも合計を求められるとき

Java SE 25 の API は、キーが重複し得る場合の `toMap` にマージ関数を渡す方法と、`groupingBy` に集計用の Collector を渡す方法を示している。実行例の `totals` と `bySku` は同じ結果になる。違うのは、読み手が最初に目にするルールだ。

- **同じキーに二つの値が来たらどうするか** を示すなら `toMap` が読みやすい。[Keycloak の AcrUtils](https://github.com/keycloak/keycloak/blob/8e7f0ca5fe7ff65e724d0ac5ce2cd1a0d2ecefdc/services/src/main/java/org/keycloak/protocol/oidc/utils/AcrUtils.java#L168-L181) は同じ URI に複数のレベルが対応した場合、`Math.max` で高い方を残す。
- **グループごとに何を計算するか** を示すなら `groupingBy` が読みやすい。[Fineract の手数料別の税額集計](https://github.com/apache/fineract/blob/7b90ff0d09034946e5427ff4f3156261138edf37/fineract-accounting/src/main/java/org/apache/fineract/accounting/journalentry/service/LoanCommonAccountingHelper.java#L50-L60) は手数料 ID ごとに `reducing` と `BigDecimal::add` で税額を合算する。明細リストを作ってから別のループで足す必要はない。

5 プロジェクトでは `toMap` 450 件中 415 件が 2 引数版で、そのうち 260 件を Kafka が占める。`groupingBy` 66 件中 47 件は集計方法などを指定する 2・3 引数版だった。この件数にはキーが一意な入力も含まれる。重複し得る注文の実装を選ぶときは、変換後に必要な情報を優先する。

<details>
<summary>5 プロジェクトの内訳と集計方法（2026 年 12 月 12 日）</summary>

| 対象コミット | toMap（2 引数） | toMap（3・4 引数） | groupingBy（1 引数） | groupingBy（2・3 引数） |
| --- | ---: | ---: | ---: | ---: |
| [Spring Boot](https://github.com/spring-projects/spring-boot/tree/1e2393bdd5d150bbc9b8defdcc8385f798785c3c) | 13 | 2 | 0 | 0 |
| [Keycloak](https://github.com/keycloak/keycloak/tree/8e7f0ca5fe7ff65e724d0ac5ce2cd1a0d2ecefdc) | 75 | 13 | 0 | 8 |
| [Apache Fineract](https://github.com/apache/fineract/tree/7b90ff0d09034946e5427ff4f3156261138edf37) | 43 | 6 | 9 | 14 |
| [Apache Kafka](https://github.com/apache/kafka/tree/e5f1a3c4df985d4fce1c1ded4f96fab28b45a4e9) | 260 | 11 | 8 | 14 |
| [Trino](https://github.com/trinodb/trino/tree/26489e2b563818a35ad974ce83a0d7288f23349a) | 24 | 3 | 2 | 11 |
| 合計 | 415 | 35 | 19 | 47 |

各リンク先の `src/main/java` 以下にある Java ファイル 28,883 件のうち、tree-sitter-java 0.23.5 で構文解析できた 28,791 件を集計した。解析エラーの 92 件は対象外。ビルド用やテスト支援用のモジュールも含む。結果はこの 5 件のコードに限られる。

`Collectors` または `java.util.stream.Collectors` を明記した呼び出しと、同クラスから static import した呼び出しを引数の数で分類した。型解決はしていない。独自の Collector やループでの集計は含まない。

</details>

## まとめ

重複が不正なら失敗させる。正しい入力なら、まとめる規則を定義するか、後の処理に必要な明細をすべて残す。

## 参考

- [Java SE 21 API — Collectors.toMap と groupingBy](https://docs.oracle.com/en/java/javase/21/docs/api/java.base/java/util/stream/Collectors.html)
- [Java SE 25 API — Collectors のマージ関数とグループごとの集計](https://docs.oracle.com/en/java/javase/25/docs/api/java.base/java/util/stream/Collectors.html)
