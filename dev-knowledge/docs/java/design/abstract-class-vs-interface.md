---
title: Java の型は interface で定義し abstract class は骨格実装の補助に使う
sidebar_label: interface と abstract class
tags: [java, interface, abstract-class, sealed-interface, api-design, polymorphism]
---

## TL;DR

- 型（契約）を定義するのは interface が第一候補だ。Effective Java Item 20 は「複数の実装を許す型を定義するには、一般に interface が最良」とし、sealed を設計した Brian Goetz も「abstract class はモデリングの道具ではなく実装補助のためのもの」と述べている。
- abstract class を選ぶのは、インスタンスフィールド（状態）・コンストラクタでの不変条件・`protected` / `final` メソッド・`equals` などの `Object` メソッドの共通実装が要るときだ。interface はどれも持てない。
- 両方が欲しいときは「interface で型を公開し、`AbstractXxx` の骨格実装（skeletal implementation）を abstract class で添える」。JDK の `List` / `AbstractList`、Spring の `ApplicationContext` / `AbstractApplicationContext` がこの形で、Spring の `Abstract*` クラス 267 個の約 95% が interface の下にいる。
- 状態を持たない共通処理や「空実装のアダプタ」は Java 8 以降 default メソッドで足りる。Spring は `WebMvcConfigurerAdapter` と `HandlerInterceptorAdapter` を非推奨にし、6.0 で削除した。
- 実装の種類が閉じている（自分で全部列挙できる）なら Java 17 以降は sealed interface + record が定石だ。JDK 24 の `java.lang.classfile` API は sealed interface 196 個・abstract class 0 個で組まれている。

## 背景・射程

- 対象：Java 17〜25（JLS SE 25 で確認）、Spring Framework 7.1 系（main ブランチ）、OpenJDK master（2026-12 時点）。
- Java 8 で interface に default / static メソッド、Java 9 で private メソッドが入り、「interface に実装を書けるなら abstract class は要らないのでは」という疑問が出る。さらに Java 17 で sealed が入り、閉じた階層の表現方法も増えた。
- この記事では、言語仕様上の差・一次資料の指針・JDK と Spring の実態から、どちらを選ぶかの判断軸を整理する。

## 判断軸・比較

### 言語仕様上の差

| 観点 | interface | abstract class |
| --- | --- | --- |
| インスタンスフィールド | 持てない（フィールドは暗黙に `public static final`、JLS §9.3） | 持てる |
| コンストラクタ | 持てない（文法上ない、JLS §9.1.5） | 持てる。不変条件をここで強制できる |
| メソッドの可視性 | `public` か `private` のみ（JLS §9.4） | `protected`・パッケージプライベートも可 |
| `final` メソッド | 書けない（default は常にオーバーライド可能） | 書ける。テンプレートメソッドの流れを固定できる |
| `equals` / `hashCode` / `toString` | default で提供できない（Effective Java Item 20） | 実装できる |
| 多重継承 | 型として何個でも実装できる | 1 つしか継承できない |
| 既存クラスへの後付け | `implements` を足すだけ | 既に別のクラスを継承していたら不可 |

Oracle の Java Tutorial も同じ軸で整理しており、abstract class を検討するのは「密接に関係するクラス間でコードを共有したい」「`protected` / `private` が要る」「static でも final でもないフィールドを宣言したい」とき、interface を検討するのは「無関係なクラスが実装する」「振る舞いだけを規定したい」「型の多重継承を使いたい」ときとしている。

### default メソッドは abstract class の代替として作られたわけではない

- default メソッドの第一の動機は、公開済み interface を互換性を保って拡張することだ（Goetz「State of the Lambda」§10）。`Collection` に `removeIf` や `stream` を足すために入った。
- Goetz は 2012 年の lambda-dev で「traits-lite にはなるが、目標は Java に traits を足すことではない」と述べ、2019 年の jdk-dev では「新しい interface で使う正当な理由もたくさんある」としつつ、default の振る舞いは `@implSpec` で仕様として書くよう求めている。
- default メソッドは他の interface メソッドの呼び出しでしか実装できない。状態に触れる共通処理は書けない。
- Effective Java Item 21 は、後から default を足すと既存実装の不変条件を壊しうると警告する。実例は `removeIf` で、ロックを取らない default 実装が Apache Commons の `SynchronizedCollection` で壊れ、JDK 自身も同期コレクションで `removeIf` をオーバーライドし直す羽目になった。

### 骨格実装パターン（interface + AbstractXxx）

Effective Java Item 20 は、interface と abstract class の長所を両取りする方法として骨格実装を勧めている。interface で型を定義し、その一部を実装した `AbstractInterface` という名前の abstract class を別に用意する。実装者は骨格を継承してもよいし、他のクラスを継承したいなら interface を直接実装してもよい。

```java
public interface Shape {
    double area();
    String name();
}

// 骨格実装：共通の状態と、プリミティブなメソッドを使った共通処理を持つ
public abstract class AbstractShape implements Shape {
    private final String name;

    protected AbstractShape(String name) {
        this.name = Objects.requireNonNull(name);
    }

    @Override
    public final String name() {
        return name;
    }

    @Override
    public String toString() {
        return name + "(area=" + area() + ")";
    }
}
```

JDK では `AbstractList` の Javadoc が「`List` interface の骨格実装を提供し、実装に必要な労力を最小化する」と明記している。`AbstractList` は fail-fast イテレータのために `protected transient int modCount` を、`AbstractMap` はキャッシュしたビューを `transient Set<K> keySet` として持つ。interface では持てない状態を持たせるために abstract class になっている。

### 閉じた階層は sealed interface + record

- JEP 409 は sealed と record の組み合わせを「代数的データ型」と呼び、JEP 441 の switch パターンマッチでは permits を全部覆えば `default` が不要になる（網羅性チェック）。
- record は暗黙に `java.lang.Record` を継承するため、abstract class を親にできない。record で閉じた階層を組むと必然的に sealed interface になる。
- Goetz の「Data Oriented Programming in Java」（2022）や inside.java の「DOP v1.1」（2024）はこの形を推している。ただし Goetz は DOP を「オブジェクト指向と対立するものではなく、道具箱への追加」と位置づけている。
- sealed abstract class を選ぶのは、サブクラス間で状態や実装を共有したい場合に限られる。

```java
public sealed interface PaymentResult permits Succeeded, Declined, Pending {}
public record Succeeded(String transactionId) implements PaymentResult {}
public record Declined(String reason) implements PaymentResult {}
public record Pending() implements PaymentResult {}

static String describe(PaymentResult r) {
    return switch (r) { // default 不要。permits を増やすとここがコンパイルエラーになる
        case Succeeded s -> "OK: " + s.transactionId();
        case Declined d -> "NG: " + d.reason();
        case Pending p -> "pending";
    };
}
```

### OSS の実態

OpenJDK master と Spring Framework main を shallow clone して数えた結果（2026-12-08）。

| 対象 | 観察 |
| --- | --- |
| JDK `java.util` | `AbstractCollection` / `AbstractList` / `AbstractMap` など 6 個の骨格実装が、必ず対応する interface を実装している |
| JDK のコレクション・関数型 interface | `Map` に default 11 個、`List` に 10 個、`Comparator` に 9 個。JDK 26 でも `Comparator` に default が追加されており、default での拡張は今も続いている |
| JDK 24 `java.lang.classfile` | sealed interface 196 個、abstract class 0 個。利用者が拡張する `ClassTransform` などの 4 個だけ non-sealed で、実装は内部パッケージに隠している |
| JDK の古い abstract class | `InputStream` / `OutputStream` / `Number` はインスタンスフィールドを持たない（Java 8 以前の設計の名残）。`Reader` / `Writer` は `protected Object lock` を持つので class である必然がある |
| Spring Framework | `public interface` 862 個に対し `public abstract class` 580 個。うち `Abstract*` 267 個の約 95% が直接・間接に interface を実装している |
| Spring のテンプレートメソッド | `AbstractApplicationContext` は Javadoc で「Template Method パターンを使う」と明言し、`refresh()` の流れの中で `refreshBeanFactory()` などの abstract メソッドや空のフックを呼ぶ |
| Spring のアダプタ廃止 | `WebMvcConfigurerAdapter` は 5.0 で「`WebMvcConfigurer` が default メソッドを持つので直接実装できる」として非推奨、`HandlerInterceptorAdapter` は 5.3 で非推奨、どちらも 6.0 で削除 |

まとめると、型は interface で公開し、状態を伴う共通実装だけを `Abstract*` に置くのが JDK・Spring 共通の形だ。状態のない「空実装を並べるだけ」の abstract class は default メソッドに置き換えられて消えた。最新の JDK API は sealed interface で閉じた階層を作り、実装クラスを公開しない方向に進んでいる。

### 世の中の主流

- 英語圏の権威ある資料（Effective Java、Goetz の sealed classes 解説）は interface 優先を明言している。Oracle Tutorial や Baeldung は「状況次第」として判断基準を並べるにとどまり、優先は述べていない。
- 日本語圏の解説記事は「abstract class は is-a の未完成な土台、interface は can-do の契約」という教科書的な整理が多い。「継承より委譲」を強く推す記事もあるが、継承と委譲を対立させるべきではないという反論もあり、abstract class を全否定する主張は主流ではない。
- 少数派として、default メソッドを trait のように使って abstract class をほぼ置き換えるべきだという主張（2012 年の Stephen Colebourne など）があったが、言語設計者は採らなかった。

## 指針

次の順に判断する。

1. 実装の種類を自分で全部列挙でき、外から増やさせないか → sealed interface + record（状態共有が要るときだけ sealed abstract class）。
2. 外部から実装を増やせる型を定義したいか → interface。共通処理が他の interface メソッドだけで書けるなら default メソッドにする。
3. 実装側で状態・コンストラクタでの検証・`protected` フック・`final` で固定した処理の流れ・`equals` などの共通実装が要るか → interface はそのまま残し、`AbstractXxx` の骨格実装を abstract class で添える。
4. 利用者に公開しない内部実装で、継承階層がその中で閉じているなら、interface を挟まず abstract class 単体でもよい。

避けるべきもの。

- 定数を置くためだけの interface（Effective Java Item 22 の定数 interface アンチパターン）。enum かインスタンス化できないユーティリティクラスにする。
- 空実装を並べただけの「アダプタ」abstract class。default メソッドで置き換えられる。
- 公開済み interface へ安易に default メソッドを足すこと。既存実装の不変条件を壊しうる（Item 21）。
- 継承向けに設計・文書化していないクラスを継承させること。継承させないなら `final` にする（Item 19）。

## まとめ

interface は型を定義する道具で、abstract class は状態や処理の骨格を共有する実装補助だ。迷ったら interface を公開し、状態が要るときだけ `AbstractXxx` を添え、閉じた階層は sealed interface + record で表す。

## 参考

- [The Java Language Specification, Java SE 25 Edition: Chapter 8. Classes](https://docs.oracle.com/javase/specs/jls/se25/html/jls-8.html)
- [The Java Language Specification, Java SE 25 Edition: Chapter 9. Interfaces](https://docs.oracle.com/javase/specs/jls/se25/html/jls-9.html)
- [The Java Tutorials: Abstract Methods and Classes](https://docs.oracle.com/javase/tutorial/java/IandI/abstract.html)
- [The Java Tutorials: Overriding and Hiding Methods](https://docs.oracle.com/javase/tutorial/java/IandI/override.html)
- [State of the Lambda (Brian Goetz)](https://cr.openjdk.org/~briangoetz/lambda/lambda-state-final.html)
- [JEP 213: Milling Project Coin](https://openjdk.org/jeps/213)
- [JEP 409: Sealed Classes](https://openjdk.org/jeps/409)
- [JEP 441: Pattern Matching for switch](https://openjdk.org/jeps/441)
- [lambda-dev: What should default interfaces be for? (2012)](https://mail.openjdk.org/pipermail/lambda-dev/2012-March/004670.html)
- [jdk-dev: default methods in new interfaces (Brian Goetz, 2019)](https://mail.openjdk.org/pipermail/jdk-dev/2019-February/002659.html)
- [Java Feature Spotlight: Sealed Classes (Brian Goetz, InfoQ, 2020)](https://www.infoq.com/articles/java-sealed-classes)
- [Data Oriented Programming in Java (Brian Goetz, InfoQ, 2022)](https://www.infoq.com/articles/data-oriented-programming-java)
- [Data-Oriented Programming in Java v1.1 (inside.java, 2024)](https://inside.java/2024/05/23/dop-v1-1-introduction/)
- [Effective Java 3rd Edition Item 20 本文（対訳リポジトリ）](https://github.com/ylfmsn/Effective-Java-3rd-edition-Chinese-English-bilingual/blob/dev/Chapter-4/Chapter-4-Item-20-Prefer-interfaces-to-abstract-classes.md)
- [Favor composition over inheritance (Joshua Bloch, Java Magazine)](https://blogs.oracle.com/javamagazine/post/java-inheritance-composition)
- [Baeldung: Using an Interface vs. Abstract Class in Java](https://www.baeldung.com/java-interface-vs-abstract-class)
- [継承としっかり向き合う（Zenn）](https://zenn.dev/spacehijackle/articles/761525e8b0190e)
- [openjdk/jdk](https://github.com/openjdk/jdk)
- [spring-projects/spring-framework](https://github.com/spring-projects/spring-framework)
