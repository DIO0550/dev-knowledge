---
title: Java のドメイン型は不変条件を持つのが流派を問わない合意で、分かれるのは振る舞いの置き場所だけ
sidebar_label: ドメイン型の不変条件と振る舞い
tags: [java, spring-boot, ddd, domain-modeling, parse-dont-validate, anti-pattern]
---

## TL;DR

- 「ドメイン型は生成時に不変条件を検証し、不正な状態を作れなくする」は、DDD・Always-Valid・データ指向プログラミング（DOP）・関数型ドメインモデリングのどの流派も支持している。2020 年以降の権威ある資料で、ロジックを一切持たないドメイン型を推すものは見つからなかった。
- 流派が分かれるのは、状態遷移や計算といった振る舞いをメソッドとして型に載せるか、同じモジュールの関数に置くかだ。DDD 系は型に載せ、DOP と関数型は分けてもよいとする。どちらも振る舞いをアプリケーションサービスに置けとは言っていない。
- 実際の OSS 13 件を見ると、設計見本や大きなプロダクトの多くは振る舞いを持つドメイン型だった。データだけのエンティティと太い `@Service` は、コード生成ツールの出力（JHipster、MyBatis Generator）や管理画面系の CRUD に集中していた。
- 「データだけのエンティティ＋太い Service」は実務でよく見る形だが、規範としては Fowler 以来アンチパターンか臭いとされ、許容派も「ロジックが薄いあいだは」という条件付きだ。
- ドメイン型を Spring Bean にするプロジェクトは 13 件中 0 件だった。`@Configurable` でエンティティに DI する手法は 2008〜2010 年の資料に集中しており、今は使われていない。

## 背景・射程

- 対象：Java / Spring Boot のサーバーアプリケーション（2020〜2026 年の資料と、2026-12 時点の OSS）。
- 問い：Spring では `@Service` を作るのが定番だが、ドメインの型はどう作るのが今の主流か。ロジックを持たないドメイン型はどのくらい一般的か。
- 「規範（どうあるべきと言われているか）」と「実態（公開コードがどうなっているか）」を分けて調べた。普及率の統計は見つからなかったので、実態は公開リポジトリの観察で代用している。

## 判断軸・比較

### 流派と主張

| 流派 | 不変条件 | 振る舞い | 代表的な資料 |
| --- | --- | --- | --- |
| リッチドメインモデル（OOP / DDD 戦術パターン） | 型が守る | 型のメソッド | Fowler の AnemicDomainModel、かとじゅん、Spring チームの Drotbohm |
| Always-Valid | 型が守る。外部入力は境界で検証する | 型のメソッド | Khorikov |
| データ指向プログラミング（Java 言語チーム） | record のコンストラクタで守る | データと分けてもよい | Goetz、Parlog |
| 関数型ドメインモデリング | スマートコンストラクタで守る | 同じモジュールの関数 | Wlaschin、kawasima |
| 文脈次第・貧血も容認 | 流派による | Service に置くのも状況しだい | Hombergs、codecentric の zu Dohna |

- Fowler（2003）は getter/setter だけのエンティティと太い Service の組み合わせを Anemic Domain Model と呼び、ドメインモデルのコストを払って利点を得られないアンチパターンとした。今もリッチ派の記事の起点として引かれている。
- Khorikov（2021）は「ドメインのクラスはどの文脈でも不正な状態にならないよう自分を守るべきだ」とし、入力の検証と不変条件は同じルールの両面だとしている。
- Goetz（2022）は DOP を OOP の置き換えではなく使い分けの道具とし、OOP は境界を定めて守るときに最も力を発揮すると書いている。検証は全インスタンスに当てはまるなら record のコンストラクタで行い、振る舞いをデータと一緒に持たせるかは選べる、という立場だ。Oracle の Parlog も、OOP から DOP への全面移行を勧める意図はないと明言している。
- 関数型の流れでは、kawasima が getter/setter だけのクラスを否定しつつ、状態ごとに型を分ける（`UndoneTask` と `DoneTask` のように）ことの方が重要で、振る舞いを型のメソッドと関数のどちらに置くかは二次的だとしている。
- 日本の定番書では、ミノ駆動『良いコード/悪いコードで学ぶ設計入門』が完全コンストラクタと値オブジェクトを基本として扱い、データクラスを問題として扱っている。
- 容認派の zu Dohna（2019）は、貧血モデルが臭うのは最初からベストプラクティスとして採用したときで、常に問題とは言えないとする。Hombergs『Get Your Hands Dirty on Clean Architecture』第 2 版（2023）は、ドメインモデルの実装方法はアーキテクチャが決めないとしている。

`ValidatedPlan` のように、検証を通ったことを型で表し、生成時に安全性を確かめる設計（Alexis King の「Parse, don't validate」）は、上の表の上 4 流派すべてと整合する。

### 公開 OSS での実態（2026-12 時点、代表クラス 1〜2 個を観察）

| 分類 | 件数 | プロジェクト |
| --- | --- | --- |
| 振る舞いと不変条件を持つ | 6 | ddd-by-examples/library、thombergs/buckpal、FTGO（Chris Richardson）、raeperd/realworld-springboot-java、kestra、Apereo CAS のドメイン層 |
| 中間（setter も残るが判定や操作のメソッドもある） | 4 | gothinkster の RealWorld 実装、spring-petclinic、Halo、Broadleaf Commerce |
| データだけで、ロジックは Service | 3 | macrozheng/mall、jhipster-sample-app、ThingsBoard |
| ほぼ空（サンプルの主題が別） | 1 | Spring Modulith の example-full |

- 振る舞いを持つ側の作りは似ている。生成はファクトリか private コンストラクタ経由で、setter を置かず、許されない状態遷移は例外か結果の型で拒否する。Lombok を使う場合も `@Data` ではなく `@Getter` と `final` で、setter を生成しない。
- データだけの側は、コード生成ツールの出力と管理画面系の CRUD に集中していた。mall では `PmsProduct` が getter/setter 42 個ずつで、検証と組み立ては 775 行の `@Service` に集まっている。
- Apereo CAS は、振る舞いを持つドメイン型と setter だらけの JPA エンティティを分ける二層構造だった。
- 偏り：選んだリポジトリの約 4 割は設計見本なので、振る舞いを持つ側が実態より多く出ている可能性が高い。非公開の業務システムではデータだけの型がもっと多いと推測されるが、それを示す統計はなかった（HN や dev.to のコメントで「実務ではトランザクションスクリプトが普通」という声はある）。

### ドメイン型を Bean にするか

- 13 件のどれもドメイン型に `@Component` や `@Configurable` を付けておらず、`new`・ファクトリ・ビルダーで生成していた。Bean になっているのは Service・Repository・Controller だけだった。
- Spring のリファレンスも、細粒度のドメインオブジェクトは通常コンテナで管理しないとしている。`@Configurable` によるドメインオブジェクトへの DI はリファレンスに残っているが、推奨する資料は 2008〜2010 年のもので、今はメソッド引数で渡す・ドメインサービスにする、という代替が使われている。

## 指針

- ドメイン型には生成時の不変条件チェックを持たせる。record のコンパクトコンストラクタか、private コンストラクタとファクトリメソッドで、不正な値を作れなくする。これは流派を問わない合意なので迷わなくてよい。
- 状態遷移や計算は、型のメソッドに置くか、同じドメインのモジュールの関数に置く。どちらを選ぶかはチームの好みと言語機能（sealed・パターンマッチを使うか）で決めてよいが、アプリケーションサービスには置かない。
- 状態によって許される操作が変わるなら、フラグとチェックメソッドより、状態ごとに型を分ける方を検討する。
- `@Service` は外部とのやり取りと段取り（読み込み、ドメインへの委譲、保存、イベント配信）に留める。データだけのエンティティと太い Service は、コード生成で始めた CRUD などロジックが薄い部分でだけ許容し、ルールが増えた箇所からドメインへ移す。
- ドメイン型は Bean にしない。生成とテストは `new` で行う（詳しくは「Spring のドメインオブジェクトは new するか Bean にするかを状態と外部依存の有無で決める」）。

### 残席の生成と予約をドメイン型で試す

残席は 0 以上で、満席になったら次の予約を受け付けない。この 2 つのルールを Java の record で表せる。

```java
record Seats(int available) {
    Seats {
        if (available < 0) {
            throw new IllegalArgumentException("残席は 0 以上");
        }
    }

    Seats reserveOne() {
        if (available == 0) {
            throw new IllegalStateException("満席");
        }
        return new Seats(available - 1);
    }
}
```

`new Seats(-1)` は生成時に失敗する。`new Seats(1).reserveOne()` は残席 0 の新しい値を返し、その値でもう一度 `reserveOne()` を呼ぶと「満席」の例外が出る。サービス側は予約後の値を保存するだけでよく、残席を再判定する必要がない。

record が持つ値によって、コンストラクタで守るべきことも変わる。注文なら、[確定後に明細が消えないようにリストをコピーする](../core/record-list-defensive-copy.md)。金額なら、[同じ金額が等しくなるように BigDecimal のスケールをそろえる](../core/bigdecimal-equality-and-scale.md)。

## まとめ

主流は「ドメイン型が不変条件を守り、振る舞いもドメインの中に置く」で、残る違いはメソッドか関数かという置き方だけだ。データだけのエンティティと太い Service は現場でよく見るが、推奨される形ではなく、ロジックが薄いあいだだけの妥協として扱われている。

## 参考（参照日: 2026-12-07）

### 規範・流派

- [Martin Fowler「AnemicDomainModel」（2003-11-25）](https://martinfowler.com/bliki/AnemicDomainModel.html)
- [Vladimir Khorikov「Always-Valid Domain Model」（2021-01-12）](https://enterprisecraftsmanship.com/posts/always-valid-domain-model/)
- [Brian Goetz「Data Oriented Programming in Java」（InfoQ, 2022-06-20）](https://infoq.com/articles/data-oriented-programming-java)
- [Nicolai Parlog「Data-Oriented Programming in Java v1.1」（inside.java, 2024-05-23）](https://inside.java/2024/05/23/dop-v1-1-introduction/)
- [Nicolai Parlog「DOP v1.1 Wrap-up」（inside.java, 2024-06-10）](https://inside.java/2024/06/10/dop-v1-1-wrap-up/)
- [Alexis King「Parse, don't validate」（2019-11-05）](https://lexi-lambda.github.io/blog/2019/11/05/parse-don-t-validate/)
- [Scott Wlaschin『Domain Modeling Made Functional』（2018）](https://www.oreilly.com/library/view/-/9781680505481/)
- [Oliver Drotbohm「Architecturally evident code with jMolecules」（2021-02-22）](https://odrotbohm.github.io/2021/02/Architecturally-evident-code-with-jMolecules)
- [Tom Hombergs『Get Your Hands Dirty on Clean Architecture』第 2 版 Rich versus Anemic Domain Model（2023）](https://packtpub.com/en-se/product/get-your-hands-dirty-on-clean-architecture-9781805128373/chapter/chapter-5-implementing-a-use-case-5/section/rich-versus-anemic-domain-model-ch05lvl1sec34)
- [Rüdiger zu Dohna「DDD vs. Anemic Domain Models」（codecentric, 2019-10-14）](https://www.codecentric.de/en/knowledge-hub/blog/ddd-vs-anemic-domain-models)
- [かとじゅん「過去の失敗例から再考するモデル駆動設計」（2019-08-31）](https://speakerdeck.com/j5ik2o/guo-qu-falseshi-bai-li-karazai-kao-surumoderuqu-dong-she-ji)
- [kawasima「ドメインモデル貧血症」](https://scrapbox.io/kawasima/%E3%83%89%E3%83%A1%E3%82%A4%E3%83%B3%E3%83%A2%E3%83%87%E3%83%AB%E8%B2%A7%E8%A1%80%E7%97%87)
- [仙塲大也『改訂新版 良いコード/悪いコードで学ぶ設計入門』（技術評論社, 2024）](https://gihyo.jp/book/2025/978-4-297-14622-1)
- [Hacker News「Why I don't do Domain Driven Design」の議論（2024-12）](https://news.ycombinator.com/item?id=42539477)

### 観察した OSS

- [ddd-by-examples/library の Patron](https://github.com/ddd-by-examples/library/blob/master/src/main/java/io/pillopl/library/lending/patron/model/Patron.java)
- [thombergs/buckpal の Account](https://github.com/thombergs/buckpal/blob/master/src/main/java/io/reflectoring/buckpal/application/domain/model/Account.java)
- [FTGO の Order](https://github.com/microservices-patterns/ftgo-application/blob/master/ftgo-order-service/src/main/java/net/chrisrichardson/ftgo/orderservice/domain/Order.java)
- [raeperd/realworld-springboot-java の Article](https://github.com/raeperd/realworld-springboot-java/blob/master/src/main/java/io/github/raeperd/realworld/domain/article/Article.java)
- [kestra の Execution](https://github.com/kestra-io/kestra/blob/develop/core/src/main/java/io/kestra/core/models/executions/Execution.java)
- [Apereo CAS の TicketGrantingTicketImpl](https://github.com/apereo/cas/blob/master/core/cas-server-core-tickets-api/src/main/java/org/apereo/cas/ticket/TicketGrantingTicketImpl.java)
- [spring-petclinic の Owner](https://github.com/spring-projects/spring-petclinic/blob/main/src/main/java/org/springframework/samples/petclinic/owner/Owner.java)
- [jhipster-sample-app の BankAccount](https://github.com/jhipster/jhipster-sample-app/blob/main/src/main/java/io/github/jhipster/sample/domain/BankAccount.java)
- [macrozheng/mall の OmsPortalOrderServiceImpl](https://github.com/macrozheng/mall/blob/master/mall-portal/src/main/java/com/macro/mall/portal/service/impl/OmsPortalOrderServiceImpl.java)
- [ThingsBoard の Device](https://github.com/thingsboard/thingsboard/blob/master/common/data/src/main/java/org/thingsboard/server/common/data/Device.java)

### Bean 化

- [Spring Framework Reference — Container Overview](https://docs.spring.io/spring-framework/reference/core/beans/basics.html)
- [Spring Framework Reference — Using AspectJ to Dependency Inject Domain Objects](https://docs.spring.io/spring-framework/reference/core/aop/using-aspectj.html)
- [Spring Blog「New Improvements in Domain Object Dependency Injection Feature」（2008-01-24）](https://spring.io/blog/2008/01/24/new-improvements-in-domain-object-dependency-injection-feature)
