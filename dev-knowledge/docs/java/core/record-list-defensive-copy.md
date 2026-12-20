---
title: 確定時の明細を record に残すなら List.copyOf で固定する
tags: [java, best-practices, record, immutable-data-model, domain-type, collections]
---

## TL;DR

- record のフィールドが `final` でも、呼び出し元は渡した `ArrayList` の中身を変更できる。
- 注文確定時の明細を残すなら、コンパクトコンストラクタで `lines = List.copyOf(lines)` とし、保存するリストを検証する。
- 元のリストに追従する読み取り専用ビューが必要なら `Collections.unmodifiableList` を使う。
- コピーで固定できるのは要素の並びまでだ。数量を書き換えられる明細を入れると、その変更は注文にも見える。

## 遭遇した問題

カートに商品が 1 件以上あることを確認して注文を確定した。次の買い物のためにカートを空にすると、確定した注文の明細まで消えた。

JDK 21 で次を `OrderCopy.java` に保存し、`java OrderCopy.java` で実行する。カートを空にする操作は最後の `clear()` の 1 回だけだ。

```java
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;

class OrderCopy {
    record Line(String sku, int quantity) {}
    record SharedOrder(List<Line> lines) {}

    record Order(List<Line> lines) {
        Order {
            lines = List.copyOf(lines);
            if (lines.isEmpty()) {
                throw new IllegalArgumentException("注文には明細が必要");
            }
        }
    }

    public static void main(String[] args) {
        var cart = new ArrayList<>(List.of(new Line("A", 2)));
        var shared = new SharedOrder(cart);
        var view = new SharedOrder(Collections.unmodifiableList(cart));
        var order = new Order(cart);

        cart.clear();
        System.out.println(shared.lines());
        System.out.println(view.lines());
        System.out.println(order.lines());
    }
}
```

```text
[]
[]
[Line[sku=A, quantity=2]]
```

## 原因

`SharedOrder` が保持するのはリストへの参照だ。`final` が禁止するのはフィールドへの再代入で、`cart.clear()` はそのフィールドに触れずにリスト自体を変更する。

2 行目の `unmodifiableList` は、元のリストを読み取るビューを作る。注文を受け取った側からの変更は防げるが、カート側での変更はそのまま反映される。

| コンストラクタに渡す値 | 注文側で `lines().clear()` | カート側で `cart.clear()` |
| --- | --- | --- |
| `cart` | カートも空になる | 注文も空になる |
| `Collections.unmodifiableList(cart)` | `UnsupportedOperationException` | 注文も空になる |
| `List.copyOf(cart)` | `UnsupportedOperationException` | 注文に明細が残る |

## 解決

`Order` のコンパクトコンストラクタ内の `lines` は引数だ。コンストラクタの本体が正常に終わると、Java がその時点の引数をフィールドに代入する。先にコピーしてから空かどうかを調べれば、検証したリストがそのまま注文に残る。`List.copyOf` はリスト自体や要素が `null` の場合も受け付けない。

この例で数量まで固定できるのは、要素の `Line` が `String` と `int` だけを持つ record だからだ。カートの明細に `setQuantity` がある場合は、注文確定時に商品コードと数量を読み出して新しい `Line` を作る。リストだけをコピーしても、要素は共有される。

[ドメイン型で不変条件を守る](../design/domain-types-carry-invariants-and-behavior.md)には、生成時の検証に加えて、生成後に外から値を変えられる経路も確認する。

### 実務ではどこまでコピーするか

Java SE 25 の Record API は、コンストラクタを明示する理由の一つに、可変なコンポーネントの防御的コピーを挙げている。Oracle のコレクションガイドも、ある時点の内容を残す用途に `copyOf` を勧めている。

[Kafka の TopicAssignment](https://github.com/apache/kafka/blob/e5f1a3c4df985d4fce1c1ded4f96fab28b45a4e9/metadata/src/main/java/org/apache/kafka/metadata/placement/TopicAssignment.java#L23-L31) は割り当ての一覧を `List.copyOf` で固定する。[Trino の ExecutionFailureInfo](https://github.com/trinodb/trino/blob/26489e2b563818a35ad974ce83a0d7288f23349a/core/trino-main/src/main/java/io/trino/execution/ExecutionFailureInfo.java#L32-L50) は例外の一覧とスタック情報を Guava の `ImmutableList.copyOf` で固定する。どちらも、値を受け取った型自身が生成時の内容を守る設計だ。

一方、調べた 5 プロジェクトで `List` を持つ record は 275 型あり、コンパクトコンストラクタで `List.copyOf` を呼ぶものは 18 型だった。Trino では 119 型が `ImmutableList.copyOf` を使う。特定のメソッドの件数だけでは、ほかの型で可変リストが漏れているかは判断できない。

<details>
<summary>5 プロジェクトの内訳と集計方法（2026 年 12 月 12 日）</summary>

| 対象コミット | List を持つ型 | List.copyOf | ImmutableList.copyOf |
| --- | ---: | ---: | ---: |
| [Spring Boot](https://github.com/spring-projects/spring-boot/tree/1e2393bdd5d150bbc9b8defdcc8385f798785c3c) | 20 | 1 | 0 |
| [Keycloak](https://github.com/keycloak/keycloak/tree/8e7f0ca5fe7ff65e724d0ac5ce2cd1a0d2ecefdc) | 28 | 1 | 0 |
| [Apache Fineract](https://github.com/apache/fineract/tree/7b90ff0d09034946e5427ff4f3156261138edf37) | 17 | 0 | 0 |
| [Apache Kafka](https://github.com/apache/kafka/tree/e5f1a3c4df985d4fce1c1ded4f96fab28b45a4e9) | 29 | 6 | 0 |
| [Trino](https://github.com/trinodb/trino/tree/26489e2b563818a35ad974ce83a0d7288f23349a) | 181 | 10 | 119 |
| 合計 | 275 | 18 | 119 |

各リンク先の `src/main/java` 以下にある Java ファイル 28,883 件のうち、tree-sitter-java 0.23.5 で構文解析できた 28,791 件を集計した。解析エラーの 92 件は対象外。ビルド用やテスト支援用のモジュールも含む。結果はこの 5 件のコードに限られる。

型引数のある `List` または `java.util.List` を直接のコンポーネントに持つ record が対象。各メソッドをコンパクトコンストラクタ内で呼ぶ型を一度ずつ数えた。Trino の 1 型は両方に含む。通常のコンストラクタや呼び出し元でのコピーは数えていない。

</details>

## まとめ

注文のように履歴を残す値は、生成時にリストを固定する。変更を反映したい画面用のビューとは分け、要素の中に書き換え可能な状態がないかも確認する。

## 参考

- [Java SE 21 API — Record](https://docs.oracle.com/en/java/javase/21/docs/api/java.base/java/lang/Record.html)
- [Java 言語仕様 21 §8.10.4.2 — Compact Canonical Constructors](https://docs.oracle.com/javase/specs/jls/se21/html/jls-8.html#jls-8.10.4.2)
- [Java SE 21 API — List.copyOf](https://docs.oracle.com/en/java/javase/21/docs/api/java.base/java/util/List.html#copyOf(java.util.Collection))
- [Java SE 21 API — Collections.unmodifiableList](https://docs.oracle.com/en/java/javase/21/docs/api/java.base/java/util/Collections.html#unmodifiableList(java.util.List))
- [Java SE 25 API — Record のコンストラクタと防御的コピー](https://docs.oracle.com/en/java/javase/25/docs/api/java.base/java/lang/Record.html)
- [Oracle Java 25 — コレクションのスナップショットを作る](https://docs.oracle.com/en/java/javase/25/core/creating-immutable-lists-sets-and-maps.html)
