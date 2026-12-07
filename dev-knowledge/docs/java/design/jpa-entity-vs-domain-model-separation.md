---
title: JPA エンティティとドメインモデルを分けるかは単一モデルで始めて必要な集約だけ分ける
tags: [java, spring-boot, jpa, ddd, hexagonal-architecture, architecture]
---

## TL;DR

- 万能の正解はない。分けるとドメインが DB を知らずに済む代わりにマッピングのボイラープレートが最大になり、分けないと JPA の制約と都合がドメインに入り込む。
- Hombergs（『Get Your Hands Dirty on Clean Architecture』）自身も「It depends」とし、全体を一律に縛らず単純な戦略で始めて必要になったら移ることを勧めている。
- 実務の指針：CRUD 中心でルールが薄い部分は `@Entity` をそのままドメインとして使う。不変条件が複雑な集約や、テーブル構造とドメインの形が大きくずれる部分だけ、純 Java のドメインモデルと JPA 用クラスを分ける。
- どちらを選んでも、ドメインが何に依存してよいかは ArchUnit・jMolecules・Spring Modulith のテストで固定する。

## 背景・射程

- 対象：Spring Boot 3〜4 系 ＋ Spring Data JPA（Jakarta Persistence 3.x / Hibernate）。
- ドメイン型に不変条件と振る舞いを持たせる方針（「Java のドメイン型は不変条件を持つのが流派を問わない合意で、分かれるのは振る舞いの置き場所だけ」）を採ると、次に「そのドメインクラスは `@Entity` と同じでよいのか」が問題になる。

## 判断軸・比較

### 3 つのやり方

| やり方 | 中身 | 得るもの | 払うもの |
| --- | --- | --- | --- |
| 単一モデル（No Mapping） | `@Entity` に業務メソッドを書き、そのままドメインとして使う | 変換コードが要らない。クラスが 1 つで済む | JPA の制約・アノテーション・遅延ロードの都合がドメインに入る |
| 分離モデル（Two-Way Mapping） | 純 Java の `Account` と `AccountJpaEntity` を分け、永続化アダプタで相互変換する | ドメインが外向きの依存を一切持たない。スキーマ変更がドメインに波及しない | ほぼ重複したクラスとマッパーが集約ごとに増える |
| 技術中立アノテーション（jMolecules） | jMolecules の `AggregateRoot` などでドメインを書き、JPA の定型はビルド時に生成させる | ドメインのソースに JPA が出てこない。マッピング層も不要 | ByteBuddy プラグインというビルド時の仕組みに依存する |

- 分離モデルの代表例は reflectoring の「Hexagonal Architecture with Java and Spring」で、「Domain objects don't have any outward dependency. They're pure Java.」としている。
- 単一モデル派の主張は「アノテーションは永続化のヒントにすぎず、エンティティは単体テストもできる。分けるとほぼ重複したクラスとマッピングを抱える」というもの。
- 3 つ目は Spring Data リードの Drotbohm が示した道で、アノテーションで汚すこともマッピング層を足すことも避けたい、という問題意識から来ている。

### 単一モデルでドメインに入り込むもの

- Jakarta Persistence の仕様上、エンティティには public か protected の引数なしコンストラクタが必要で、クラス・メソッド・永続化フィールドを `final` にできない。値オブジェクトを不変に保つ書き方と衝突しやすい。
- 遅延ロードのプロキシが前提になり、`LazyInitializationException` がドメインの外（Controller など）まで漏れることがある。
- テーブル構造の変更がそのまま業務クラスの変更になる。

これらが気にならない程度のルールしかない部分では、分離のコストの方が大きい。

### Repository インターフェースの置き場所

- ヘキサゴナル流：ユースケース側が出力ポート（`LoadAccountPort` など）を持ち、アダプタが Spring Data の `JpaRepository` で実装する。Spring Data のインターフェースはアダプタ層に閉じる。
- Spring Data／DDD 流：Spring Data のリポジトリをそのまま集約単位の DDD リポジトリとして扱う。Spring Data JDBC はリファレンスで「集約ルートごとに 1 つのリポジトリ」を前提にしている。

## 指針

- まず単一モデルで始め、ドメインのメソッドに業務ルールを書く。ドメインから Spring の Bean は呼ばない（これは分離しなくても守れる）。
- 次の兆候が出た集約だけ分離モデルに移す。
  - 不変条件を守るために `final` や不変の値オブジェクトを使いたいが JPA の制約とぶつかる。
  - テーブルの正規化や既存スキーマの都合で、ドメインの形と大きくずれる。
  - 遅延ロードの扱いがドメインのテストや利用側を汚している。
- 依存の向きはテストで固定する。分離しない場合でも「ドメインが Spring の Bean やアプリケーション層に依存しない」は書ける。

```java
@AnalyzeClasses(packages = "com.example")
class ArchitectureTest {
    @ArchTest
    static final ArchRule onion = onionArchitecture()
        .domainModels("com.example.domain.model..")
        .domainServices("com.example.domain.service..")
        .applicationServices("com.example.application..")
        .adapter("persistence", "com.example.adapter.persistence..")
        .adapter("web", "com.example.adapter.web..");
}
```

- Spring Modulith を使っているなら `ApplicationModules.of(Application.class).verify()` でモジュール間の循環や内部パッケージ参照を検出でき、jMolecules の ArchUnit ルールがクラスパスにあればその DDD ルールも一緒に検証される。

## 参考（参照日: 2026-12-07）

- [Tom Hombergs「Hexagonal Architecture with Java and Spring」（reflectoring.io, 2019-11-03）](https://reflectoring.io/spring-hexagonal/)
- [Tom Hombergs『Get Your Hands Dirty on Clean Architecture』When to Use Which Mapping Strategy（Packt）](https://packtpub.com/en-gb/product/get-your-hands-dirty-on-clean-architecture-9781839211966/chapter/mapping-between-boundaries-8/section/when-to-use-which-mapping-strategy-ch08lvl1sec51)
- [Alistair Cockburn「Hexagonal Architecture」](https://alistaircockburn.com/Articles/Hexagonal-Architecture)
- [Domain Object Persistence（DZone, 2016-05-09）](https://dzone.com/articles/domain-object-persistence)
- [Rich Domain Model with Hibernate（dev.to）](https://dev.to/kirekov/rich-domain-model-with-hibernate-445k)
- [Oliver Drotbohm「Implementing DDD Building Blocks in Java」（2020-03）](https://odrotbohm.github.io/2020/03/Implementing-DDD-Building-Blocks-in-Java)
- [Oliver Drotbohm「Architecturally evident code with jMolecules」（2021-02）](https://odrotbohm.github.io/2021/02/Architecturally-evident-code-with-jMolecules)
- [Jakarta Persistence 3.1 Specification（§2.1 The Entity Class）](https://jakarta.ee/specifications/persistence/3.1/jakarta-persistence-spec-3.1)
- [Spring Data JDBC — Domain Driven Design and Relational Databases](https://docs.spring.io/spring-data/relational/reference/jdbc/domain-driven-design.html)
- [ArchUnit User Guide](https://archunit.org/userguide/html/000_Index.html)
- [Spring Modulith — Verifying Application Module Structure](https://docs.spring.io/spring-modulith/reference/verification.html)
- [xmolecules/jmolecules](https://github.com/xmolecules/jmolecules)
