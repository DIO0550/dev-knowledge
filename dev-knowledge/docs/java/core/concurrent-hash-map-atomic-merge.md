---
title: ConcurrentHashMap でキーごとの加算を一度に行うには merge を使う
tags: [java, best-practices, concurrency, thread-safety, race-condition, hashmap]
---

## TL;DR

- `ConcurrentHashMap` の `get` と `put` はそれぞれ安全に呼べるが、読み取りから書き戻しまでの間に別のスレッドが更新できる。
- 1 つのキーへの加算は `merge(key, 1, Integer::sum)` にまとめる。初回は 1 が入り、次からは現在値に 1 が足される。
- 同じキーに更新が集中する統計には `LongAdder` も使える。並行更新中の `sum()` は、その時点の正確な合計を保証しない。
- `merge` が一度に更新できるのは同じマップの 1 キーだ。複数商品の在庫確保や複数サーバーにまたがる整合性は別に考える。

## 遭遇した問題

同じ商品 A への注文を 2 件受け付けたのに、アプリ内の集計では注文数が 1 件しか増えない。集計用のマップは `ConcurrentHashMap` にしてある。

JDK 21 で次を `OrderCount.java` に保存し、`java OrderCount.java` で実行する。競合が起きるのを待つ代わりに、2 つのリクエストが両方とも先に読む順序を 1 スレッドで再現する。

```java
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.atomic.LongAdder;

class OrderCount {
    public static void main(String[] args) {
        var counts = new ConcurrentHashMap<String, Integer>();
        int first = counts.getOrDefault("A", 0);
        int second = counts.getOrDefault("A", 0);
        counts.put("A", first + 1);
        counts.put("A", second + 1);
        System.out.println(counts.get("A"));

        var atomicCounts = new ConcurrentHashMap<String, Integer>();
        atomicCounts.merge("A", 1, Integer::sum);
        int updated = atomicCounts.merge("A", 1, Integer::sum);
        System.out.println(updated);

        var metrics = new ConcurrentHashMap<String, LongAdder>();
        for (int i = 0; i < 2; i++) {
            metrics.computeIfAbsent("A", key -> new LongAdder()).increment();
        }
        System.out.println(metrics.get("A").sum());
    }
}
```

```text
1
2
2
```

## 原因

| 順番 | リクエスト 1 | リクエスト 2 | マップ内の A |
| --- | --- | --- | --- |
| 1 | 0 を読む | | 未登録 |
| 2 | | 0 を読む | 未登録 |
| 3 | 0 に 1 を足して書く | | 1 |
| 4 | | **手元の 0** に 1 を足して書く | 1 |

4 行目の時点でマップにはすでに 1 が入っている。ところがリクエスト 2 が使うのは 2 行目の時点の値だ。`put` はその後に他のリクエストが書いた値も上書きする。

## 解決

`ConcurrentHashMap.merge` は、対象キーの現在値を使って更新する一連の操作を不可分に行う。最初の呼び出しではキーがないので引数の 1 を登録する。次の呼び出しでは `Integer.sum(1, 1)` の結果である 2 を登録する。

2 行目では `merge` の戻り値を表示した。直後に `get` で取り直すと、別のスレッドがさらに加算した値を読むことがある。3 行目も 2 になるのは、すべての加算が終わってから `sum()` を読んだからだ。

### マップの外にも状態がある場合

- 値が可変の `Cart` なら、`computeIfAbsent(key, ...).add(item)` の `add` はマップ操作が終わった後に走る。カート自体の同時更新には別の対処が要る。
- 商品 A と B を同時に確保する場合、`merge` を 2 回呼ぶと A だけ更新された状態が見える。両方の確保を一緒に確定する仕組みが要る。
- サーバーごとにマップを持つと、各サーバーが集計できるのは自分が受けた注文だけだ。[Spring の singleton にカートを保持する例](../design/spring-bean-scope-lifetime-and-memory.md)では、データの寿命と共有範囲も扱っている。

手元に全明細がそろっていて一度だけ集計する場合は、[Collectors.toMap で数量を合算する方法](./collectors-tomap-duplicate-keys.md)も使える。

### 更新した値を使う処理と、頻度を測る処理

Java SE 25 の API は、更新が集中する頻度集計に `ConcurrentHashMap<K, LongAdder>` と `computeIfAbsent` の組み合わせを例示している。前の `Cart` と同じく `increment()` はマップ操作の外で走るが、`LongAdder` 自身が並行加算に対応している。

| 必要な性質 | 選択 | OSS での使い方（2026 年 12 月 12 日確認） |
| --- | --- | --- |
| キーごとに加算を確定したい | `merge` で更新する。今回の更新結果も必要なら戻り値を使う | [Fineract の通知キャッシュ](https://github.com/apache/fineract/blob/7b90ff0d09034946e5427ff4f3156261138edf37/fineract-provider/src/main/java/org/apache/fineract/notification/service/NotificationReadPlatformServiceImpl.java#L103-L106)はユーザーごとの世代番号を `merge` で進める |
| 更新が集中しても計測を続けたい | 統計用の `LongAdder` を試す。負荷を測って採用を決める | [Micrometer の CumulativeTimer](https://github.com/micrometer-metrics/micrometer/blob/5d56f62ee21e63d83fb83265fba7c86e23d9e5d0/micrometer-core/src/main/java/io/micrometer/core/instrument/cumulative/CumulativeTimer.java#L62-L80)は回数と累積時間を別々の `LongAdder` に加算する |

`LongAdder.sum()` は並行更新中のある一瞬の合計を保証しない。さらに、合計を読んでから加算するまでの間に別のスレッドが値を更新できる。最後の 1 個を売ってよいか判定するなら、在庫の確認と減算を一緒に行う。例えば 1 JVM 内の同じマップだけが在庫を持つ場合は `compute` の中で判定と更新を行い、複数サーバーが同じ DB を使う場合は DB 側で条件付き更新を行う。

## まとめ

キーごとに単純に足すなら `merge`、現在値によって更新を変えるなら `compute` を使う。更新が集中する統計には `LongAdder` も検討する。

## 参考

- [Java SE 21 API — ConcurrentHashMap.merge](https://docs.oracle.com/en/java/javase/21/docs/api/java.base/java/util/concurrent/ConcurrentHashMap.html#merge(K,V,java.util.function.BiFunction))
- [Java SE 21 API — ConcurrentHashMap.computeIfAbsent](https://docs.oracle.com/en/java/javase/21/docs/api/java.base/java/util/concurrent/ConcurrentHashMap.html#computeIfAbsent(K,java.util.function.Function))
- [Java SE 25 API — ConcurrentHashMap の頻度集計と compute](https://docs.oracle.com/en/java/javase/25/docs/api/java.base/java/util/concurrent/ConcurrentHashMap.html)
- [Java SE 25 API — LongAdder と sum の保証範囲](https://docs.oracle.com/en/java/javase/25/docs/api/java.base/java/util/concurrent/atomic/LongAdder.html)
