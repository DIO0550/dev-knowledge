---
title: Optional が空のときだけ検索するには orElseGet に処理を渡す
tags: [java, best-practices, optional, cache, lambda]
---

## TL;DR

- `cached.orElse(load())` はキャッシュに値があるときも `load()` を実行する。
- 固定値なら `orElse("未登録")` を使う。検索や保存を空のときだけ実行するなら、処理を `orElseGet` に渡す。
- 次の検索も `Optional<T>` を返すなら、`or` でつなぐと「どちらにもない」をそのまま表せる。

## 遭遇した問題

注文の配送先をキャッシュから取得できたのに、毎回 DB への問い合わせも発生する。返ってくる配送先は正しいので、戻り値だけを比較するテストでは見逃す。

JDK 21 で次を `AddressLookup.java` に保存し、`java AddressLookup.java` で実行する。DB に問い合わせる代わりに、呼び出しを 1 行出力する。

```java
import java.util.Optional;

class AddressLookup {
    static String loadAddress() {
        System.out.println("DB を検索");
        return "札幌";
    }

    public static void main(String[] args) {
        Optional<String> hit = Optional.of("東京");
        Optional<String> miss = Optional.empty();

        System.out.println("1. " + hit.orElse(loadAddress()));
        System.out.println("2. " + hit.orElseGet(AddressLookup::loadAddress));
        System.out.println("3. " + miss.orElseGet(AddressLookup::loadAddress));
    }
}
```

```text
DB を検索
1. 東京
2. 東京
DB を検索
3. 札幌
```

## 原因

1 回目の `orElse` が引数として受け取るのは `String` だ。Java はまず `loadAddress()` を呼び、その結果の `"札幌"` を `orElse` に渡す。そこで初めて `hit` の中の `"東京"` が選ばれる。仮に DB の検索で例外が出ると、キャッシュに値があっても `orElse` の呼び出しまで到達しない。

2 回目と 3 回目の `orElseGet` は、呼び出すと値を返す `Supplier<String>` を受け取る。`AddressLookup::loadAddress` はメソッド参照で、この時点では検索は走らない。2 回目はそのまま「東京」を返し、3 回目だけ `orElseGet` が検索を実行する。

## 解決

代替値をいつ作るかと、検索結果が欠けたままでもよいかで選ぶ。

| 要件 | 式 | 戻り値の型 |
| --- | --- | --- |
| 表示用の固定文言を出す | `cached.orElse("未登録")` | `String` |
| 未取得なら必ず値を返す処理を呼ぶ | `cached.orElseGet(() -> loadAddress())` | `String` |
| 見つからなければ別の検索先を試す | `cached.or(() -> repository.findAddress(id))` | `Optional<String>` |

`orElseGet` に直しても、手前で `var address = loadAddress();` と計算してから `() -> address` を渡すと毎回検索する。遅らせたい処理そのものをラムダの中に置く。

テストではキャッシュに値があるときの検索回数が 0 回、空のときが 1 回であることも確認する。[カートを必要なときだけ生成する例](../design/spring-bean-scope-lifetime-and-memory.md)も同じ考え方だ。

### orElse のほうが多いのに、検索では orElseGet を選ぶ理由

調べた 5 プロジェクトすべてで `orElse` の呼び出しのほうが多かった。ただし、合計 3,127 件のうち 1,168 件は `orElse(null)` だ。すでにある値を返す場合と、別の処理を起動する場合を区別して読む必要がある。

| 呼び出し元 | 値がないときの動作 | 選択 |
| --- | --- | --- |
| [Fineract の即時認識の判定](https://github.com/apache/fineract/blob/7b90ff0d09034946e5427ff4f3156261138edf37/fineract-investor/src/main/java/org/apache/fineract/investor/service/CapitalizedIncomeAmortizationStrategyServiceImpl.java#L40-L48) | 属性がなければ `false` を返す | `orElse(false)` |
| [Keycloak の getClientScopeByName](https://github.com/keycloak/keycloak/blob/8e7f0ca5fe7ff65e724d0ac5ce2cd1a0d2ecefdc/server-spi-private/src/main/java/org/keycloak/models/utils/KeycloakModelUtils.java#L1343-L1349) | スコープ名で見つからなければクライアント ID を検索する | `orElseGet` |
| [Fineract の findOrCreateId](https://github.com/apache/fineract/blob/7b90ff0d09034946e5427ff4f3156261138edf37/fineract-investor/src/main/java/org/apache/fineract/investor/service/ExternalAssetOwnerHelper.java#L38-L45) | 外部 ID に対応する行がなければ新しい所有者を保存する | `orElseGet` |

最後の例で、保存処理を `orElse(repository.saveAndFlush(owner).getId())` のように引数へ直接書くと、既存の ID を返せる場合にも保存を実行してしまう。ここでは結果が同じでも DB の状態が変わり得る。なお、遅延評価だけでは同時登録による重複は防げない。

Java SE 25 の API は、結果がないことを表現する必要があるメソッドの戻り値に `Optional` を使うことを主な用途としている。次の処理も欠損を扱うなら、途中で `orElse(null)` に戻すより `or` や `map` でつなぐと、欠損をどこで処理するかが明確になる。

<details>
<summary>5 プロジェクトの内訳と集計方法（2026 年 12 月 12 日）</summary>

| 対象コミット | orElse | うち引数が null | orElseGet |
| --- | ---: | ---: | ---: |
| [Spring Boot](https://github.com/spring-projects/spring-boot/tree/1e2393bdd5d150bbc9b8defdcc8385f798785c3c) | 104 | 42 | 13 |
| [Keycloak](https://github.com/keycloak/keycloak/tree/8e7f0ca5fe7ff65e724d0ac5ce2cd1a0d2ecefdc) | 735 | 326 | 50 |
| [Apache Fineract](https://github.com/apache/fineract/tree/7b90ff0d09034946e5427ff4f3156261138edf37) | 314 | 173 | 35 |
| [Apache Kafka](https://github.com/apache/kafka/tree/e5f1a3c4df985d4fce1c1ded4f96fab28b45a4e9) | 523 | 139 | 53 |
| [Trino](https://github.com/trinodb/trino/tree/26489e2b563818a35ad974ce83a0d7288f23349a) | 1,451 | 488 | 266 |
| 合計 | 3,127 | 1,168 | 417 |

各リンク先の `src/main/java` 以下にある Java ファイル 28,883 件のうち、tree-sitter-java 0.23.5 で構文解析できた 28,791 件を集計した。解析エラーの 92 件は対象外。ビルド用やテスト支援用のモジュールも含む。結果はこの 5 件のコードに限られる。

メソッド名が `orElse` または `orElseGet` の呼び出しを数えた。受け手の型は解決していないため、プリミティブ版の Optional や同名の別 API も含み得る。`null` の列は引数が null リテラルのものだけを示す。

</details>

## まとめ

レビューでは「値が見つかったときにも、右側の処理を実行してよいか」を確認する。固定値なら `orElse`、不要な検索や書き込みを避けるなら `orElseGet` を選ぶ。

## 参考

- [Java SE 21 API — Optional の orElse、orElseGet、or](https://docs.oracle.com/en/java/javase/21/docs/api/java.base/java/util/Optional.html)
- [Java 言語仕様 21 §15.12.4.2 — Evaluate Arguments](https://docs.oracle.com/javase/specs/jls/se21/html/jls-15.html#jls-15.12.4.2)
- [Java SE 25 API — Optional の用途と代替値の取得](https://docs.oracle.com/en/java/javase/25/docs/api/java.base/java/util/Optional.html)
