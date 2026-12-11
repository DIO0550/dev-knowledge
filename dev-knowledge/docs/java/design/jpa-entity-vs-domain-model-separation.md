---
title: DB エンティティとドメインモデルは概念として別物だがクラスを分けるのは必要な集約だけでよい
tags: [java, spring-boot, jpa, ddd, hexagonal-architecture, architecture]
---

## TL;DR

- 概念としては別物である。DDD のエンティティは「同一性で追跡される業務上の存在」、JPA の `@Entity` は「テーブルへのマッピング単位」で、問いも責務も違う。
- ただし「だから常にクラスを分ける」は主流ではない。Evans は「データモデルとオブジェクトモデルを大きく乖離させるな」と書き、Evans の公式サンプル（dddsample）・Vernon の IDDD サンプル・Spring 公式ガイド・PetClinic・JHipster・ftgo（Richardson）はいずれもドメインクラスを直接マッピングしている。
- 分離モデル（`Account` と `AccountJpaEntity` を分ける）は buckpal（Hombergs）や ddd-by-examples/library が採る有名な少数派で、得るものは大きいが集約ごとにマッパーと重複クラスを抱える。
- 実務の指針：単一モデルで始め、JPA の制約が不変条件を壊す・テーブルとドメインの形が大きくずれる・スキーマを別チームが握っている、のどれかに当たる集約だけ分ける。

## 背景・射程

- 対象：Spring Boot 3〜4 系 ＋ Spring Data JPA（Jakarta Persistence 3.x / Hibernate）。比較のため .NET（EF Core）の公式ガイドも参照する。
- 「DB のエンティティとドメインモデルは別物か」には 2 つの問いが混ざっている。
  1. 概念として別物か（何を表しているか）
  2. コード上でクラスを分けるべきか（実装方針）
- 1 は「別物」で議論の余地はほぼない。この記事の主題は 2 の方で、一次資料と OSS の実態から主流と判断軸を整理する。

## 判断軸・比較

### 概念としての違い

| 観点 | DDD のエンティティ | JPA の `@Entity` |
| --- | --- | --- |
| 何を表すか | ライフサイクルを通じて同一性で追跡される業務上の存在 | テーブル（の行）にマッピングされる永続化単位 |
| 同一性 | 業務上の ID（注文番号など） | 主キー（サロゲートキーのことが多い） |
| 境界 | 集約単位で不変条件を守る | テーブルと関連（`@OneToMany` など）単位 |
| 守るべきもの | 不変条件・業務ルール | 引数なしコンストラクタ・非 `final`・遅延ロード用プロキシなど仕様上の要件 |

DDD の値オブジェクトが JPA では `@Embeddable` になったり、1 つの集約が複数テーブルに分かれたりするので、1 対 1 に対応する保証もない。ここまでは「別物」と言い切ってよい。

### 一次資料の立場

| 出典 | 立場 |
| --- | --- |
| Evans『Domain-Driven Design』6 章 | DB をオブジェクトの格納先として使うなら、マッピングツールの力に関係なくデータモデルとオブジェクトモデルを大きく乖離させるな、と述べる。乖離すると透明性が失われるからである。オブジェクト関係の豊かさを多少犠牲にしてでもリレーショナルモデルに寄せよ、とまで書いている |
| Evans の公式サンプル dddsample | ドメインクラス（`Cargo` など）に直接 `@Entity` を付けている。元は Hibernate の XML マッピングで、アノテーション化の是非は Discussion #82 で議論されたが、ドメインと永続化を 1 クラスで扱う構造自体は当初から変わっていない |
| Vernon の IDDD サンプル（Java） | ドメインクラスを Hibernate の `.hbm.xml` で直接マッピングする単一モデル。アノテーションは使わない |
| Vernon「Modeling Aggregates with DDD and Entity Framework」（2014） | O/R マッピングはできるだけ少なくせよとし、EF の制約を避けるためにドメインオブジェクトが状態オブジェクトを包む方式を提案する。EF の機能不足への対処で、ORM 一般に分離を勧める文脈ではない |
| Fowler「OrmHate」（2012） | O/R マッピングは本質的に難しい問題で、ORM はその 8〜9 割を解くと評価する。PoEAA の Data Mapper は「ドメインオブジェクトが DB を知らずに済む」ための仕組みで、JPA 自体がこれに当たる |
| Microsoft .NET マイクロサービスガイド | ドメインエンティティを EF Core で直接マッピングする単一モデル。マッピングはインフラ層の Fluent API に置き、ドメインはアノテーションなしの POCO に保つ |
| Khorikov「Having the domain model separated from the persistence model」（2016） | 別の永続化モデルを作ることに反対。関連のマッピングや変更追跡を自前で再実装することになり、結局どこかで手を抜くと指摘する。例外はスキーマを別チームが握っていて別々に進化する場合だけとする |

DDD の原典側に「永続化用クラスを別に作れ」という主張は見当たらない。原典が求めているのは「ドメインが永続化の都合に振り回されないこと」で、その手段としてマッピングを外出し（XML・Fluent API）する例はあっても、クラスを二重にする例は主流ではない。

### OSS の実態

各リポジトリを 2026-12-11 時点の default ブランチで確認した。

| リポジトリ | 方式 | 中身 |
| --- | --- | --- |
| spring-guides/gs-accessing-data-jpa（Spring 公式ガイド） | 単一 | `Customer` に `@Entity` |
| spring-projects/spring-petclinic | 単一 | `Owner`・`Pet` などに `@Entity` |
| jhipster/jhipster-sample-app | 単一 | `domain` パッケージのクラスが `@Entity`。API 境界は DTO とマッパーで分ける |
| microservices-patterns/ftgo-application（Richardson） | 単一 | `domain` パッケージの `Order`・`Ticket` などが `@Entity` |
| citerus/dddsample-core（Evans のサンプル） | 単一 | `domain/model` 配下の `Cargo` などが `@Entity` |
| VaughnVernon/IDDD_Samples | 単一（XML マッピング） | ドメインクラスを `.hbm.xml` 14 ファイルでマッピング |
| odrotbohm/spring-restbucks（Spring Data リード） | 単一（jMolecules） | ドメインは jMolecules の `AggregateRoot` を実装し、JPA の定型はビルド時に ByteBuddy で付与 |
| thombergs/buckpal（Hombergs） | 分離 | `adapter/out/persistence` に `AccountJpaEntity` と `AccountMapper` |
| ddd-by-examples/library | 分離 | `PatronDatabaseEntity` などを infrastructure に置き、Spring Data JDBC と `JdbcTemplate` で永続化。README で「遅延ロードも変更追跡も要らない小さな集約」を理由に挙げている |

利用統計のような定量データは存在しないため「何割」とは言えない。ただ、フレームワーク公式・DDD 原典の著者のサンプル・大手ジェネレータがそろって単一モデルであり、分離モデルはヘキサゴナル／クリーンアーキテクチャの教材で目立つ少数派、というのが実態である。

### 3 つの実装方式

| 方式 | 中身 | 得るもの | 払うもの |
| --- | --- | --- | --- |
| 単一モデル | `@Entity` に業務メソッドを書き、そのままドメインとして使う | 変換コードが要らない。ORM の変更追跡・遅延ロードをそのまま使える | JPA の制約・アノテーション・遅延ロードの都合がドメインに入る |
| 単一モデル ＋ マッピング外出し | `orm.xml`（JPA 標準）や jMolecules でドメインのソースから JPA を消す | ソースは純 Java に見え、クラスは 1 つで済む | 仕様上の制約（引数なしコンストラクタ・非 `final`）自体は残る。XML は保守されにくい |
| 分離モデル | 純 Java の `Account` と `AccountJpaEntity` を分け、永続化アダプタで相互変換する | ドメインが外向きの依存を持たない。スキーマ変更がドメインに波及しない | 集約ごとに重複クラスとマッパーが増える。関連・差分更新・楽観ロックのバージョンを自前で引き回す |

### 単一モデルでドメインに入り込むもの

- Jakarta Persistence の仕様上、エンティティには public か protected の引数なしコンストラクタが必要で、クラス・メソッド・永続化フィールドを `final` にできない。不変オブジェクトで不変条件を守る書き方と衝突しやすい。
- 遅延ロードのプロキシが前提になり、`LazyInitializationException` がドメインの外まで漏れることがある。
- テーブル構造の変更がそのまま業務クラスの変更になる。

逆に分離モデルでは、ORM が肩代わりしていたもの（関連の差分反映、変更追跡、楽観ロックの `@Version`、ドメインイベントの発行タイミング）をマッパー側で扱う必要がある。Khorikov が「手を抜く」と指摘するのはこの部分である。

## 指針

- 「概念として別物」という認識は正しい。そのうえで、クラスを分けるかは集約ごとのコスト判断として扱う。
- 既定は単一モデルにする。ドメインのメソッドに業務ルールを書き、ドメインから Spring の Bean やアプリケーション層には依存させない（これは分離しなくても守れる）。
- 次のどれかに当たる集約だけ分離モデルに移す。
  - 不変条件を守るために不変オブジェクトや `final` を使いたいが、JPA の制約とぶつかる。
  - 既存スキーマや正規化の都合で、テーブルの形とドメインの形が大きくずれる（Evans の言う「乖離」が避けられない）。
  - スキーマを別チームや他システムが握っていて、ドメインと別々に変わる。
- 分離するなら永続化側を Spring Data JDBC にする選択肢もある。集約単位の永続化が前提で遅延ロードがなく、ddd-by-examples/library はこの組み合わせを採っている。
- どちらを選んでも、依存の向きはテストで固定する。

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
- Repository の置き場所は流派で分かれる。ヘキサゴナル流はユースケース側の出力ポートをアダプタが `JpaRepository` で実装し、Spring Data／DDD 流は Spring Data のリポジトリを集約ルートごとの DDD リポジトリとしてそのまま使う。

## まとめ

DB エンティティとドメインモデルは概念上は別物だが、DDD の原典も Spring の公式・主要 OSS も、既定ではドメインクラスを直接マッピングしている。分離は「JPA の制約やスキーマの乖離が業務ルールを歪める集約」に限って払うコストと考える。

## 参考（参照日: 2026-12-11）

- [Eric Evans『Domain-Driven Design』6 章の要約（Fuel Your Dev）](https://www.fuelyour.dev/2020/06/domain-driven-design-chapter-6-summary.html)
- [citerus/dddsample-core](https://github.com/citerus/dddsample-core)
- [Should domain objects be free of JPA annotations?（dddsample-core Discussion #82）](https://github.com/citerus/dddsample-core/discussions/82)
- [VaughnVernon/IDDD_Samples](https://github.com/VaughnVernon/IDDD_Samples)
- [Vaughn Vernon「Modeling Aggregates with DDD and Entity Framework」（2014-10）](https://www.goodreads.com/author_blog_posts/15187783-modeling-aggregates-with-ddd-and-entity-framework)
- [Martin Fowler「OrmHate」（2012-05-08）](https://www.martinfowler.com/bliki/OrmHate.html)
- [Martin Fowler「Data Mapper」（PoEAA Catalog）](https://martinfowler.com/eaaCatalog/dataMapper.html)
- [Microsoft「Implement the infrastructure persistence layer with Entity Framework Core」](https://learn.microsoft.com/en-us/dotnet/architecture/microservices/microservice-ddd-cqrs-patterns/infrastructure-persistence-layer-implementation-entity-framework-core)
- [Vladimir Khorikov「Having the domain model separated from the persistence model」（2016-04-05）](https://enterprisecraftsmanship.com/posts/having-the-domain-model-separate-from-the-persistence-model/)
- [Tom Hombergs「Hexagonal Architecture with Java and Spring」（reflectoring.io）](https://reflectoring.io/spring-hexagonal/)
- [thombergs/buckpal](https://github.com/thombergs/buckpal)
- [ddd-by-examples/library](https://github.com/ddd-by-examples/library)
- [spring-guides/gs-accessing-data-jpa](https://github.com/spring-guides/gs-accessing-data-jpa)
- [spring-projects/spring-petclinic](https://github.com/spring-projects/spring-petclinic)
- [jhipster/jhipster-sample-app](https://github.com/jhipster/jhipster-sample-app)
- [microservices-patterns/ftgo-application](https://github.com/microservices-patterns/ftgo-application)
- [odrotbohm/spring-restbucks](https://github.com/odrotbohm/spring-restbucks)
- [Oliver Drotbohm「Implementing DDD Building Blocks in Java」（2020-03）](https://odrotbohm.github.io/2020/03/Implementing-DDD-Building-Blocks-in-Java)
- [Jakarta Persistence 3.1 Specification（§2.1 The Entity Class）](https://jakarta.ee/specifications/persistence/3.1/jakarta-persistence-spec-3.1)
- [Spring Data JDBC — Domain Driven Design and Relational Databases](https://docs.spring.io/spring-data/relational/reference/jdbc/domain-driven-design.html)
- [ArchUnit User Guide](https://archunit.org/userguide/html/000_Index.html)
