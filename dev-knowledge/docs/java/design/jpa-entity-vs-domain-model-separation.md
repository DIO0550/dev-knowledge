---
title: DB エンティティとドメインモデルを分けるのが主流かは永続化技術と流派で変わる
tags: [java, spring-boot, jpa, ddd, hexagonal-architecture, architecture]
---

## TL;DR

- 概念としては別物である。DDD のエンティティは「同一性で追跡される業務上の存在」、JPA の `@Entity` は「テーブルへのマッピング単位」で、問いも責務も違う。
- 「分けるのが主流か」は界隈で答えが変わる。DDD／クリーンアーキテクチャを明示的に採る現場、特に日本の書籍・テックブログと jOOQ・MyBatis・Exposed を使う構成では分離が標準である。一方、Spring ＋ JPA のエコシステム全体（公式サンプル・JHipster・Spring Data リードの提案）と .NET の代表的なクリーンアーキテクチャテンプレートは単一モデルが標準である。
- 「DB は外部の詳細」（Uncle Bob）という立場は正しいが、そこから直接導かれるのは「ドメインが DB を知らないこと」であって「クラスを二重にすること」ではない。マッピングを外に出せる技術（EF Core の Fluent API、jMolecules）では単一モデルでもこれを満たせる。
- 登録日時・更新日時のような監査カラムは「行がいつ書き換わったか」という永続化のメタデータで、ドメイン知識ではない。注文日時や申込日のように業務上の意味を持つ日時とは別物として扱う。
- 「境界で外部の表現を内部ドメインに変換する」はポート＆アダプタの考え方そのもので、DDD／ヘキサゴナルの文献では標準である。ただし自前の DB との変換はリポジトリ（アダプタ）の仕事で、Evans の腐敗防止層（ACL）は他システム・他コンテキストのモデルを訳すためのものなので区別する。
- Java ＋ JPA ではアノテーションがドメインのソースに入るため、クリーンアーキテクチャを厳密に守るなら分離か jMolecules を選ぶことになる。分離のコスト（集約ごとのマッパー、変更追跡の自前化）を払う価値があるかで決める。

## 背景・射程

- 対象：Spring Boot 3〜4 系 ＋ Spring Data JPA（Jakarta Persistence 3.x / Hibernate）。比較のため jOOQ・MyBatis 系の構成と .NET（EF Core）も参照する。
- 「DB のエンティティとドメインモデルは別物か」には 2 つの問いが混ざっている。
  1. 概念として別物か（何を表しているか）
  2. コード上でクラスを分けるべきか、それが主流か（実装方針）
- 1 は「別物」で議論の余地はほぼない。この記事の主題は 2 の方で、一次資料と 2020 年以降の書籍・OSS の実態から整理する。

## 判断軸・比較

### 概念としての違い

| 観点 | DDD のエンティティ | JPA の `@Entity` |
| --- | --- | --- |
| 何を表すか | ライフサイクルを通じて同一性で追跡される業務上の存在 | テーブル（の行）にマッピングされる永続化単位 |
| 同一性 | 業務上の ID（注文番号など） | 主キー（サロゲートキーのことが多い） |
| 境界 | 集約単位で不変条件を守る | テーブルと関連（`@OneToMany` など）単位 |
| 守るべきもの | 不変条件・業務ルール | 引数なしコンストラクタ・非 `final`・遅延ロード用プロキシなど仕様上の要件 |

DDD の値オブジェクトが JPA では `@Embeddable` になったり、1 つの集約が複数テーブルに分かれたりするので、1 対 1 に対応する保証もない。ここまでは「別物」と言い切ってよい。

### DB を外部の詳細とみなす立場

- Robert C. Martin『Clean Architecture』（2017）30 章は、データベースを「アーキテクチャ上の要素ではない詳細」と位置づける。ただし同章で「データベースはデータモデルではない」と断り、データの構造そのものはアーキテクチャにとって重要だとも述べている。詳細なのは DB という製品・仕組みの方である。
- 同書 23 章（Humble Object）は ORM を「データマッパー」と呼び直し、その置き場所をデータベース層としている。JPA のアノテーションを業務クラスに書くと、ORM のメタデータが最も内側の Entities に入ることになるので、この原則を字義どおり守るなら分離（あるいはマッピングの外出し）が必要になる。
- Hombergs『Get Your Hands Dirty on Clean Architecture』（第 2 版 2023）はこの考えをヘキサゴナルで実装する代表的な書籍で、分離モデル（Two-Way Mapping）を例示しつつも、マッピング戦略は「状況次第」でコード全体に 1 つのルールを課すなと書いている。

つまり「DB は詳細」から言えるのは依存の向き（ドメイン → DB にしない）までで、クラスを 2 つ持つかは実装手段の選択である。

### 単一モデル派の主張

| 出典 | 立場 |
| --- | --- |
| Evans『Domain-Driven Design』6 章 | DB をオブジェクトの格納先として使うなら、マッピングツールの力に関係なくデータモデルとオブジェクトモデルを大きく乖離させるな、と述べる。乖離すると透明性が失われるからである |
| Evans の公式サンプル dddsample | ドメインクラス（`Cargo` など）に直接 `@Entity` を付けている。元は Hibernate の XML マッピングで、アノテーション化の是非は Discussion #82 で議論された |
| Vernon の IDDD サンプル（Java） | ドメインクラスを Hibernate の `.hbm.xml` で直接マッピングする単一モデル |
| Fowler「OrmHate」（2012） | O/R マッピングは本質的に難しく、ORM はその 8〜9 割を解くと評価する。JPA 自体が PoEAA の Data Mapper に当たる |
| Microsoft .NET マイクロサービスガイド | ドメインエンティティを EF Core で直接マッピングする。マッピングはインフラ層の Fluent API に置き、ドメインは POCO に保つ |
| Khorikov（2016） | 別の永続化モデルは関連のマッピングや変更追跡の再実装になり、結局どこかで手を抜くと指摘する。例外はスキーマを別チームが握っている場合だけとする |
| Rentea「Overengineering in Onion/Hexagonal Architectures」（2023） | エンティティの二重化は最も高くつく決定の 1 つで、CRUD のコードが数倍に増え、採用したチームの多くが 1〜2 年後に後悔していたと報告する。ORM から逃げるより ORM を学べ、という立場 |
| Drotbohm（Spring Data リード）JUG Bern 登壇（2025） | 永続化方式の選択肢に「別の永続化モデル」を挙げたうえで、jMolecules でドメインを純粋に保ったまま直接永続化する方式を推し、「永続化層に別モデルを置かない」ことを利点に挙げる |

### 分離派の主張と日本での広がり

| 出典 | 立場 |
| --- | --- |
| 成瀬允宣『ドメイン駆動設計入門』（2020） | サンプル（nrslib/itddd）の EF Core 実装で `UserDataModel` を別に定義し、リポジトリ内で `ToModel` / `ToDataModel` により相互変換する。日本の DDD 入門書の定番で、この形が国内の「DDD の書き方」の基準になっている |
| 松岡幸一郎『ドメイン駆動設計 サンプルコード&FAQ』 | jOOQ のレコードからリポジトリ実装内の再構成メソッドでドメインを組み立てる。ドメイン層・ユースケース層は特定ライブラリに依存させない方針 |
| Zenn「DDD を実践するための手引き（リポジトリパターン編）」（2022） | Kotlin ＋ Exposed で、アノテーションのないドメインクラスとリポジトリ実装内の `toDomainModel()` を示す |
| 保険 SaaS の ORM 導入事例（Server-Side Kotlin Meetup, 2022） | jOOQ を採用し、ドメインの `Task` と永続化用の `TaskRecord` を分けてリポジトリ実装で変換する |
| ddd-by-examples/library | Spring Data JDBC と `JdbcTemplate` で `PatronDatabaseEntity` などを別に持つ。小さな集約なら遅延ロードも変更追跡も要らない、という理由を README に書いている |

日本の Kotlin／Java 現場では jOOQ・MyBatis・Exposed・Doma のような「SQL 寄り」の永続化技術がよく使われる。これらにはドメインと兼用できるエンティティという概念が薄く、DB 側の型（生成されたレコードや結果マッピング用クラス）とドメインは自然と別になる。分離が主流に見える理由の多くはここにある。

### OSS の実態

各リポジトリを 2026-12-11 時点の default ブランチで確認した。

| リポジトリ | 永続化 | 方式 |
| --- | --- | --- |
| spring-guides/gs-accessing-data-jpa（Spring 公式ガイド） | JPA | 単一（`Customer` に `@Entity`） |
| spring-projects/spring-petclinic | JPA | 単一 |
| jhipster/jhipster-sample-app | JPA | 単一（API 境界は DTO とマッパーで分ける） |
| microservices-patterns/ftgo-application（Richardson） | JPA | 単一（`domain` パッケージが `@Entity`） |
| citerus/dddsample-core（Evans のサンプル） | JPA | 単一 |
| VaughnVernon/IDDD_Samples | Hibernate XML | 単一（マッピングを XML に外出し） |
| odrotbohm/spring-restbucks | JPA ＋ jMolecules | 単一（JPA の定型をビルド時に付与） |
| jasontaylordev/CleanArchitecture（.NET） | EF Core | 単一（`IEntityTypeConfiguration` で外出し） |
| ardalis/CleanArchitecture（.NET） | EF Core | 単一（同上） |
| kgrzybek/modular-monolith-with-ddd（.NET） | EF Core | 単一（同上） |
| thombergs/buckpal | JPA | 分離（`AccountJpaEntity` ＋ `AccountMapper`） |
| ddd-by-examples/library | Spring Data JDBC | 分離（`PatronDatabaseEntity`） |
| nrslib/itddd（『ドメイン駆動設計入門』） | EF Core | 分離（`UserDataModel`） |
| Sairyss/domain-driven-hexagon（TypeScript） | 生 SQL（slonik） | 分離（`user.mapper.ts`） |

利用統計のような定量データは存在しないため「何割」とは言えない。読み取れる傾向は次のとおりである。

- ORM がマッピングの外出しを許す .NET では、クリーンアーキテクチャ系の代表テンプレートでも単一モデルが標準である。
- Java ＋ JPA では、フレームワーク側（公式・JHipster・Spring Data リード）は単一モデル、ヘキサゴナルの教材（buckpal）は分離、と立場で分かれる。
- SQL 寄りの永続化（Spring Data JDBC・jOOQ・生 SQL）を使う DDD 実装は分離になる。

### Spring 界隈の現状

Spring に絞ると、「分離がまだ広まっていない」というより、Spring 本体側は分離とは別の解に進んでいる。

- Spring Data・Spring Modulith のチームは、ドメインから永続化の都合を消す手段として「クラスを二重にする」ではなく jMolecules を推している。Spring Modulith の公式サンプル（spring-modulith-examples の full・kafka・outbox）は、jMolecules の `AggregateRoot` を実装した `Order` を Spring Data JPA でそのまま永続化している。2025 年の Drotbohm の登壇でも「永続化層に別モデルを置かない」ことを利点に挙げている。
- Spring Data JDBC は DDD の集約を前提に設計されている。リファレンスは、集約ルートごとに 1 つのリポジトリ、ルートから到達できるエンティティは集約の一部、という前提を置いている。遅延ロードがなく、コンストラクタ経由の不変オブジェクトも扱えるため、JPA より素直にドメインクラスを直接マッピングできる。
- 分離はヘキサゴナル／クリーンアーキテクチャの教材（buckpal とその書籍）や、それに倣った実務記事で採られている。Spring 本体の公式ドキュメント・サンプルで分離を標準として示しているものは見当たらない。
- 日本の Spring 現場では、JPA を避けて MyBatis・jOOQ・Doma を選ぶ例が多く、その結果として分離になっている。JJUG CCC 2023 Fall の DDD 事例は、JPA ではテーブルに合わせたクラスや `@AttributeOverride` でインフラの知識がドメインに露出するとして、JPA と比較したうえで MyBatis を採用している。

まとめると、Spring ＋ JPA で分離するのは公式の流れとは別の選択で、Spring 側の公式の答えは「jMolecules で JPA をソースから消す」か「Spring Data JDBC で集約を直接永続化する」である。一方、日本の DDD 実践では永続化技術ごと JPA を外す選択が多く、分離が標準になりやすい。

### 3 つの実装方式

| 方式 | 中身 | 得るもの | 払うもの |
| --- | --- | --- | --- |
| 単一モデル | `@Entity` に業務メソッドを書き、そのままドメインとして使う | 変換コードが要らない。ORM の変更追跡・遅延ロードをそのまま使える | JPA の制約・アノテーション・遅延ロードの都合がドメインに入る |
| 単一モデル ＋ マッピング外出し | `orm.xml`（JPA 標準）や jMolecules でドメインのソースから JPA を消す | ソースは純 Java に見え、クラスは 1 つで済む | 仕様上の制約（引数なしコンストラクタ・非 `final`）自体は残る。XML は保守されにくい |
| 分離モデル | 純 Java の `Account` と `AccountJpaEntity`（または jOOQ のレコード）を分け、リポジトリ実装で相互変換する | ドメインが外向きの依存を持たない。スキーマ変更がドメインに波及しない | 集約ごとにマッパーが増える。JPA の場合は関連・差分更新・楽観ロックのバージョンを自前で引き回す |

### 単一モデルでドメインに入り込むもの

- Jakarta Persistence の仕様上、エンティティには public か protected の引数なしコンストラクタが必要で、クラス・メソッド・永続化フィールドを `final` にできない。不変オブジェクトで不変条件を守る書き方と衝突しやすい。
- 遅延ロードのプロキシが前提になり、`LazyInitializationException` がドメインの外まで漏れることがある。
- テーブル構造の変更がそのまま業務クラスの変更になる。

逆に JPA で分離すると、ORM が肩代わりしていたもの（関連の差分反映、変更追跡、`@Version` による楽観ロック、ドメインイベントの発行タイミング）をマッパー側で扱う必要がある。Khorikov や Rentea が問題にするのはこの部分で、jOOQ や Spring Data JDBC のように最初から変更追跡を持たない技術では、このコストは小さくなる。

### 監査カラムはドメイン知識ではない

登録日時・更新日時・作成者・更新者（`created_at` / `updated_at` / `created_by` / `updated_by`）は、ほぼすべてのテーブルに機械的に付く「行の変更履歴」である。業務の言葉（ユビキタス言語）にも不変条件にも現れないので、ドメイン知識ではないと言ってよい。

- Spring Data の Auditing は `@CreatedDate` / `@LastModifiedDate` / `@CreatedBy` / `@LastModifiedBy` をエンティティに付け、JPA では `AuditingEntityListener` が保存時に値を埋める。リファレンスは監査情報を埋め込み型（`AuditMetadata` のようなクラス）に切り出す書き方も示している。
- JHipster はこれを `@MappedSuperclass` ＋ `@EntityListeners(AuditingEntityListener.class)` の `AbstractAuditingEntity` にまとめ、`domain` パッケージの `User` などが継承している。単一モデルでは、こうして永続化の都合が継承階層ごとドメインに入る。
- ORM が保存時に値を入れる方式では、保存前のオブジェクトは日時が `null` の状態で存在する。松岡『ドメイン駆動設計 サンプルコード&FAQ』の読書メモでも、これが「正しいインスタンスしか存在させない」原則に反する点として挙げられている。

一方、次のような日時は業務上の意味を持つので、ドメインのフィールドとして明示的に持つ。

| 種類 | 例 | 誰が値を決めるか |
| --- | --- | --- |
| 監査カラム | `created_at`・`updated_at`・`created_by` | ORM・DB（`DEFAULT CURRENT_TIMESTAMP`・トリガー）・Auditing |
| 業務上の日時 | 注文日時・申込日・承認日時・有効期限 | ドメインのメソッド（`Clock` を受け取って設定する） |

「たまたま `created_at` と注文日時が同じ値になる」ことはあるが、意味が違うので兼用しない。兼用すると、データ移行や再登録で `created_at` が変わったときに業務上の日付まで変わってしまう。

監査カラムの置き場所は方式ごとに次のようになる。

- 分離モデル：監査カラムは永続化側（`OrderJpaEntity` や jOOQ のレコード）にだけ置き、ドメインには出さない。最も素直である。
- 単一モデル：エンティティにマッピングしない（DB のデフォルト値やトリガーに任せる）か、埋め込み型に切り出して業務メソッドから触らないようにする。`@MappedSuperclass` の基底クラスで全エンティティに継承させると、ドメインの型階層が永続化の都合で決まる点に注意する。

### 境界での変換（ポート＆アダプタと ACL）

- Cockburn のヘキサゴナルアーキテクチャでは、DB はアプリの外側にあり、アダプタが DB API との結合を抱える。2025 年の講演資料でも、ドメインのコードはドメインの概念だけでサービスを要求せよ、アダプタは外側に置け、としている。外部の表現を境界で変換して内部に入れる、という考え方はここから来ている。
- Evans の DDD Reference の Repository は「データストアへの挿入・削除と、保存・問い合わせの技術をカプセル化し、組み立て済みのオブジェクトを返す」役割である。自前の DB との変換はリポジトリ（＝出力ポートの実装アダプタ）の中で行う。
- 腐敗防止層（Anticorruption Layer）は、上流の別システム・別コンテキストのモデルが自分のモデルを汚さないように、相手のインターフェースを使って双方向に翻訳する隔離層である。対象は「他人のモデル」で、自分のコンテキストが所有する DB スキーマとの変換に ACL という名前は使わない。外部 API・レガシー DB・他チームのスキーマを読む場合が ACL の出番である。

つまり「境界で変換して内部ドメインにする」はヘキサゴナル／DDD の文献上は標準の考え方である。ただし変換をどこで物理的に行うかは前述のとおり永続化技術で変わり、JPA の単一モデルでは ORM 自身がアダプタ（Data Mapper）としてその変換を担っている、と見ることもできる。

## 指針

- 「概念として別物」「DB は外部の詳細」という認識はどちらも正しい。そのうえで、クラスを分けるかは永続化技術と流派で決める。
- 永続化技術ごとの既定は次のとおりにする。
  - jOOQ・MyBatis・Spring Data JDBC・生 SQL：分離が自然で、分けない理由がない。
  - JPA で DDD／クリーンアーキテクチャを明示的に採る：分離は筋の通った選択である。ただしマッパーと変更追跡のコストを見込み、jMolecules（単一モデルのままソースから JPA を消す）も比較する。
  - JPA で CRUD 中心・ルールが薄い：単一モデルで始める。
- JPA の単一モデルから分離に移すきっかけは次のとおりである。
  - 不変条件を守るために不変オブジェクトや `final` を使いたいが、JPA の制約とぶつかる。
  - 既存スキーマや正規化の都合で、テーブルの形とドメインの形が大きくずれる。
  - スキーマを別チームや他システムが握っていて、ドメインと別々に変わる。
- 監査カラムはどの方式でもドメインの業務メソッドから触らせない。業務上の日時が必要なら、監査カラムとは別のフィールドとしてドメインに持たせる。
- 外部 API や他チームのスキーマなど「他人のモデル」を読むときは、方式を問わず ACL として変換層を置く。
- DB を「単なるファイル」とまで扱うと、制約・インデックス・集計クエリといった DB の強みを使いにくくなる。書き込みは集約単位でリポジトリを通し、読み取り（一覧・検索）は DB に直接クエリして DTO を返す、という CQRS 寄りの分け方と組み合わせると、分離のコストを書き込み側だけに抑えられる。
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

## まとめ

DB エンティティとドメインモデルは概念上は別物で、「DB は詳細」という立場も正しい。ただし主流かどうかは界隈次第で、DDD／クリーンアーキテクチャの書籍・日本の現場・SQL 寄りの永続化では分離が標準、Spring ＋ JPA や .NET の公式寄りの世界では単一モデルが標準である。JPA で分けるなら、そのコストを払う価値がある集約かどうかで判断する。

## 参考（参照日: 2026-12-11）

- [Robert C. Martin『Clean Architecture』30 章 The Database Is a Detail（O'Reilly）](https://www.oreilly.com/library/view/clean-architecture-a/9780134494272/ch30.xhtml)
- [Tom Hombergs『Get Your Hands Dirty on Clean Architecture』第 2 版 When to use which mapping strategy（Packt）](https://packt-plus-non-live.prod.packtpub.com/en-cz/product/get-your-hands-dirty-on-clean-architecture-9781805128373/chapter/chapter-9-mapping-between-boundaries-9/section/when-to-use-which-mapping-strategy-ch09lvl1sec65)
- [Eric Evans「Domain-Driven Design Reference」（2015-03）](https://domainlanguage.com/wp-content/uploads/2016/05/DDD_Reference_2015-03.pdf)
- [Alistair Cockburn「Hexagonal Architecture」講演資料（2025-11）](https://alistaircockburn.com/Talk%202025-11%20Hexagonal.pdf)
- [Spring Data Commons リファレンス Auditing（ソース）](https://github.com/spring-projects/spring-data-commons/blob/main/src/main/antora/modules/ROOT/pages/auditing.adoc)
- [Eric Evans『Domain-Driven Design』6 章の要約（Fuel Your Dev）](https://www.fuelyour.dev/2020/06/domain-driven-design-chapter-6-summary.html)
- [Should domain objects be free of JPA annotations?（dddsample-core Discussion #82）](https://github.com/citerus/dddsample-core/discussions/82)
- [Vaughn Vernon「Modeling Aggregates with DDD and Entity Framework」（2014-10）](https://www.goodreads.com/author_blog_posts/15187783-modeling-aggregates-with-ddd-and-entity-framework)
- [Martin Fowler「OrmHate」（2012-05-08）](https://www.martinfowler.com/bliki/OrmHate.html)
- [Martin Fowler「Data Mapper」（PoEAA Catalog）](https://martinfowler.com/eaaCatalog/dataMapper.html)
- [Microsoft「Implement the infrastructure persistence layer with Entity Framework Core」](https://learn.microsoft.com/en-us/dotnet/architecture/microservices/microservice-ddd-cqrs-patterns/infrastructure-persistence-layer-implementation-entity-framework-core)
- [Vladimir Khorikov「Having the domain model separated from the persistence model」（2016-04-05）](https://enterprisecraftsmanship.com/posts/having-the-domain-model-separate-from-the-persistence-model/)
- [Victor Rentea「Overengineering in Onion/Hexagonal Architectures」（2023-01-08）](https://victorrentea.ro/blog/overengineering-in-onion-hexagonal-architectures/)
- [Oliver Drotbohm「Implementing DDD made easy with Spring and jMolecules」（JUG Bern, 2025-09-03）](https://www.jug.ch/events/slides/250903_Implementing-DDD-made-easy-with-Spring-and-jMolecules.pdf)
- [spring-projects/spring-modulith（spring-modulith-examples）](https://github.com/spring-projects/spring-modulith/tree/main/spring-modulith-examples)
- [JJUG CCC 2023 Fall「クライアントワークでドメイン駆動設計を活用してみてた」（Docswell）](https://www.docswell.com/s/Simplex/Z986EW-2023-11-14-121940)
- [nrslib/itddd（『ドメイン駆動設計入門』サンプル）](https://github.com/nrslib/itddd)
- [『ドメイン駆動設計 サンプルコード&FAQ』読書メモ（knmts.com）](https://knmts.com/259/)
- [DDD を実践するための手引き（リポジトリパターン編）（Zenn）](https://zenn.dev/kohii/articles/e4f325ed011db8)
- [保険 SaaS の ORM 導入について（Server-Side Kotlin Meetup vol.3, 2022-06-17）](https://speakerdeck.com/kazuhiroyoshimoto/17-server-side-kotlin-meetup-vol-dot-3)
- [thombergs/buckpal](https://github.com/thombergs/buckpal)
- [ddd-by-examples/library](https://github.com/ddd-by-examples/library)
- [Sairyss/domain-driven-hexagon](https://github.com/Sairyss/domain-driven-hexagon)
- [jasontaylordev/CleanArchitecture](https://github.com/jasontaylordev/CleanArchitecture)
- [ardalis/CleanArchitecture](https://github.com/ardalis/CleanArchitecture)
- [kgrzybek/modular-monolith-with-ddd](https://github.com/kgrzybek/modular-monolith-with-ddd)
- [citerus/dddsample-core](https://github.com/citerus/dddsample-core)
- [VaughnVernon/IDDD_Samples](https://github.com/VaughnVernon/IDDD_Samples)
- [spring-guides/gs-accessing-data-jpa](https://github.com/spring-guides/gs-accessing-data-jpa)
- [spring-projects/spring-petclinic](https://github.com/spring-projects/spring-petclinic)
- [jhipster/jhipster-sample-app](https://github.com/jhipster/jhipster-sample-app)
- [microservices-patterns/ftgo-application](https://github.com/microservices-patterns/ftgo-application)
- [odrotbohm/spring-restbucks](https://github.com/odrotbohm/spring-restbucks)
- [Jakarta Persistence 3.1 Specification（§2.1 The Entity Class）](https://jakarta.ee/specifications/persistence/3.1/jakarta-persistence-spec-3.1)
- [Spring Data JDBC — Domain Driven Design and Relational Databases](https://docs.spring.io/spring-data/relational/reference/jdbc/domain-driven-design.html)
- [ArchUnit User Guide](https://archunit.org/userguide/html/000_Index.html)
