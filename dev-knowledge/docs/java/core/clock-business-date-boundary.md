---
title: 有効期限の判定は業務のタイムゾーンを指定し Clock.fixed で日付の境界を試す
tags: [java, best-practices, java-time, clock, testing, unit-testing]
---

## TL;DR

- 「12 月 31 日まで有効」の判定には、どの地域の 12 月 31 日かも必要だ。`LocalDate.now()` は実行環境のデフォルトタイムゾーンに依存する。
- 時計が必要な処理に `Clock` を渡し、店舗のタイムゾーンで日付に変換する。日付だけで判定できるドメイン型には `LocalDate` を渡す。
- `Clock.fixed` で現地の午前 0 時の直前とちょうどを再現し、日付が変わった瞬間の判定を確かめる。

## 遭遇した問題

注文で使えるクーポンは日本時間の 12 月 31 日いっぱいまで有効だ。ところが UTC で動くサーバーで `LocalDate.now()` を使うと、元日の朝にもクーポンを使えてしまう。

## 原因

現在の瞬間が同じでも、日付はタイムゾーンによって変わる。日本で年が明けた瞬間、UTC ではまだ 12 月 31 日の午後だ。

| 現在時刻（UTC） | 東京の時刻 | UTC の日付で判定 | 東京の日付で判定 |
| --- | --- | --- | --- |
| 2026-12-31 14:59:59 | 12 月 31 日 23:59:59 | 有効 | 有効 |
| 2026-12-31 15:00:00 | 1 月 1 日 00:00:00 | 有効 | 失効 |

`LocalDate` 自体はタイムゾーンを保持しない。UTC で一度 `12 月 31 日` に変換すると、元の時刻が表のどちらの行だったかを日付からは復元できない。

## 解決

JDK 21 で次を `CouponCheck.java` に保存し、`java CouponCheck.java` で実行する。時計を UTC に固定したまま、注文処理が日本の日付を取り出してクーポンに渡す。

```java
import java.time.Clock;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneId;
import java.time.ZoneOffset;

class CouponCheck {
    static final ZoneId SHOP_ZONE = ZoneId.of("Asia/Tokyo");

    record Coupon(LocalDate validThrough) {
        boolean isValidOn(LocalDate today) {
            return !today.isAfter(validThrough);
        }
    }

    static boolean canApply(Coupon coupon, Clock clock) {
        var today = LocalDate.now(clock.withZone(SHOP_ZONE));
        return coupon.isValidOn(today);
    }

    public static void main(String[] args) {
        var coupon = new Coupon(LocalDate.of(2026, 12, 31));
        var midnight = Instant.parse("2026-12-31T15:00:00Z");
        var before = Clock.fixed(midnight.minusSeconds(1), ZoneOffset.UTC);
        var at = Clock.fixed(midnight, ZoneOffset.UTC);

        System.out.println(coupon.isValidOn(LocalDate.now(at)));
        System.out.println(canApply(coupon, before));
        System.out.println(canApply(coupon, at));
    }
}
```

```text
true
true
false
```

1 行目と 3 行目は同じ `at` を使っている。1 行目では時計の UTC をそのまま使い、3 行目では `withZone` で東京の日付に変換した。2 行目と 3 行目を比べると、期限当日の最後の 1 秒は有効で、翌日の午前 0 時には失効している。

本番では `canApply` に `Clock.systemUTC()` を渡せる。処理中に日付を何度も取得すると、途中で日付が変わる可能性がある。複数のクーポンを同じ注文に適用するなら、注文ごとに一度だけ `today` を求めて各クーポンに渡す。

### 時計をどこまで渡すか

Java SE 25 の API は、現在の瞬間とタイムゾーンを必要とする処理には `Clock` を、瞬間だけを必要とする処理には `InstantSource` を渡すことを推奨している。`Clock` は `InstantSource` も実装している。テストで用意した `Clock.fixed` はどちらにも渡せる。

| 仕様 | 判定に渡すもの | 境界で確認すること |
| --- | --- | --- |
| 店舗の 12 月 31 日まで有効 | 店舗のタイムゾーンで求めた `LocalDate` | 現地の 1 月 1 日に失効するか |
| 発行から 24 時間で失効 | `InstantSource` から得た `Instant` | 発行時刻に 24 時間を足した瞬間に失効するか |
| 締め処理が終わるまで前日分として扱う | 締め処理が管理する業務日付 | 午前 0 時を過ぎても締め前なら前日扱いか |

### OSS での使い分け（2026 年 12 月 12 日確認）

- [Spring Framework のセッションストア](https://github.com/spring-projects/spring-framework/blob/c4ba29fd168efee91a5640c32604ee53363c071f/spring-web/src/main/java/org/springframework/web/server/session/InMemoryWebSessionStore.java#L93-L106) は時計を差し替えられる。[セッション失効のテスト](https://github.com/spring-projects/spring-framework/blob/c4ba29fd168efee91a5640c32604ee53363c071f/spring-web/src/test/java/org/springframework/web/server/session/InMemoryWebSessionStoreTests.java#L59-L75)では `Clock.offset` で 31 分進め、実際に待たずに失効を確かめる。時刻を 1 点に固定したい場合は `fixed`、動く時計を基準に一定時間ずらす場合は `offset` を使う。
- Apache Fineract は[テナントの現地日付](https://github.com/apache/fineract/blob/7b90ff0d09034946e5427ff4f3156261138edf37/fineract-core/src/main/java/org/apache/fineract/infrastructure/core/service/DateUtils.java#L67-L74)と、処理のコンテキストから取得する[業務日付](https://github.com/apache/fineract/blob/7b90ff0d09034946e5427ff4f3156261138edf37/fineract-core/src/main/java/org/apache/fineract/infrastructure/core/service/DateUtils.java#L238-L242)を別々に扱う。例えば、深夜に前日分の取引を処理するときは、タイムゾーンを合わせても業務日付は決まらない。

Spring のテスト全体で同じ時刻を使う方法は [固定の Clock を Bean として差し替える例](../testing/spring-boot-test-bean-override.md)を参照。

## まとめ

期限が現地の日付、経過時間、締め処理のどれで決まるかを先に確かめる。クーポンの例では注文処理で日付を一度決め、クーポンは渡された日付と期限だけを比較する。

## 参考

- [Java SE 21 API — Clock.fixed と withZone](https://docs.oracle.com/en/java/javase/21/docs/api/java.base/java/time/Clock.html)
- [Java SE 21 API — LocalDate.now と isAfter](https://docs.oracle.com/en/java/javase/21/docs/api/java.base/java/time/LocalDate.html)
- [Java SE 25 API — Clock を渡す設計と offset](https://docs.oracle.com/en/java/javase/25/docs/api/java.base/java/time/Clock.html)
- [Java SE 25 API — InstantSource の用途](https://docs.oracle.com/en/java/javase/25/docs/api/java.base/java/time/InstantSource.html)
