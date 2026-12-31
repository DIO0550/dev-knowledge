---
title: 同じクラス内から呼んだ Transactional メソッドはトランザクションにならない
sidebar_label: 同一クラス内呼び出しの罠
tags: [java, spring-boot, transaction, spring-aop, proxy]
---

## TL;DR

- `@Transactional` はプロキシ経由の外部呼び出しでしか効かない。同じクラスの別メソッドから `this.xxx()` で呼ぶと、付いている設定（新規トランザクション・readOnly・ロールバック規則）がすべて素通りされる。
- 解決の第一選択は「呼ばれる側を別の Bean に分ける」。自己注入は次善、`AopContext.currentProxy()` は公式が「強く非推奨」としている。
- ほかにも黙って効かないケースがある: `private` メソッド、`final` メソッド・クラス、`@PostConstruct` の中、`new` したオブジェクト、別スレッドに渡した処理。
- `jakarta.transaction.Transactional` も Spring は解釈するが、`readOnly` などが無い。Spring 側（`org.springframework.transaction.annotation.Transactional`）に揃える。

## 遭遇した問題

次のようなコードで、`importAll` の途中で 1 件失敗したときに「その 1 件だけ巻き戻して続ける」つもりが、失敗した行の途中までの書き込みも含めて最後にまとめてコミットされてしまう。

```java
@Service
public class ImportService {

    @Transactional
    public void importAll(List<Row> rows) {
        for (Row row : rows) {
            try {
                importOne(row); // this.importOne(row) と同じ
            } catch (ImportException e) {
                log.warn("skip", e);
            }
        }
    }

    @Transactional(propagation = Propagation.REQUIRES_NEW)
    public void importOne(Row row) { /* ... */ }
}
```

`importOne` の `REQUIRES_NEW` は効かず、`importAll` のトランザクションの中でそのまま実行される。

- 環境: Spring Boot 4.2.0 / Spring Framework 7.1.0。Spring Boot の既定（`spring.aop.proxy-target-class=true`）なので CGLIB のクラスベースプロキシ。

## 原因

Spring の宣言的トランザクションは AOP プロキシで実装されている。Bean を注入された側が持っているのはプロキシで、プロキシのメソッドが呼ばれたときにだけトランザクションの開始・コミット・ロールバックが挟まる。

```text
呼び出し元 ──▶ [プロキシ: tx 開始] ──▶ 本物の importAll() ──this.importOne()──▶ 本物の importOne()
                                                       （プロキシを通らない）
```

公式リファレンスは次のように明記している。

> In proxy mode (which is the default), only external method calls coming in through the proxy are intercepted. This means that self-invocation (in effect, a method within the target object calling another method of the target object) does not lead to an actual transaction at runtime even if the invoked method is marked with `@Transactional`.

同じ理由で、以下も黙って無視される。エラーにも警告にもならないのが厄介な点である。

| ケース | 理由 |
|---|---|
| `private` メソッド | プロキシから呼べない。Spring 6.0 以降、クラスベースプロキシなら `protected` とパッケージプライベートは効くが、`private` は不可 |
| `final` メソッド・`final` クラス | CGLIB はサブクラスでオーバーライドしてプロキシを作るので、`final` は横取りできない。Kotlin のクラスは既定で `final` なので `kotlin-spring` プラグイン（all-open）が必要 |
| `@PostConstruct` の中 | プロキシがまだ完成していない。公式は初期化コードでこの機能に頼らないよう書いている |
| `new` したオブジェクト | Spring Bean ではないのでプロキシがない |
| 別スレッドに渡した処理 | トランザクションはスレッドに紐づく（`ThreadLocal`）ので、`CompletableFuture` や `@Async` の先には引き継がれない |
| JDK 動的プロキシで、インターフェースにないメソッド | `spring.aop.proxy-target-class=false` にした場合。インターフェースベースのプロキシでは `public` かつインターフェースで宣言されたメソッドしか効かない |

## 解決

### 1. 呼ばれる側を別の Bean に分ける（第一選択）

公式の AOP の章も「自己呼び出しが起きないようにリファクタリングするのが最善」としている。

```java
@Service
public class ImportService {
    private final RowImporter rowImporter; // 別 Bean

    public void importAll(List<Row> rows) {
        for (Row row : rows) {
            try {
                rowImporter.importOne(row); // プロキシ経由になる
            } catch (ImportException e) {
                log.warn("skip", e);
            }
        }
    }
}

@Component
class RowImporter {
    @Transactional(propagation = Propagation.REQUIRES_NEW)
    public void importOne(Row row) { /* ... */ }
}
```

`importAll` 側に `@Transactional` を残すと、外側の接続を握ったまま内側で新しい接続を取りにいく。接続プールの枯渇につながるので、外側が不要なら外す（詳細は [Propagation は REQUIRED のまま使い、REQUIRES_NEW と NESTED は理由があるときだけ使う](./transactional-propagation-requires-new-nested.md)）。

### 2. TransactionTemplate で境界をコードに書く

同じクラスの中で境界を切り替えたいだけなら、プログラム的トランザクションの方が意図がはっきりする。Spring Boot は `TransactionTemplate` を自動構成している。

```java
private final TransactionTemplate requiresNew; // コンストラクタで propagation を設定しておく

requiresNew.executeWithoutResult(status -> importOne(row));
```

thingsboard は独自 SQL のリポジトリや DB アップグレード処理で、apache/dolphinscheduler はマスターエンジンの細かい状態遷移やロック取得で `TransactionTemplate` を使っている。どちらも宣言的な境界では細かすぎる箇所である。

### 3. 自己注入（次善）と AopContext（非推奨）

自己注入（自分自身の Bean を `@Lazy` などで注入してそれ経由で呼ぶ）でも動くが、循環参照に見えて読み手を混乱させる。`AopContext.currentProxy()` は公式が「highly discouraged」と書いており、コードを Spring AOP に結合させる。

### 4. AspectJ モード

`@EnableTransactionManagement(mode = AdviceMode.ASPECTJ)` とウィービングを使えば自己呼び出しも横取りされる。ただしビルドや起動にウィービングの設定が要り、一般的な Spring Boot アプリではまず採用されていない。調査した OSS 8 件でも使っている例はなかった。

### jakarta.transaction.Transactional について

Spring は JTA の `jakarta.transaction.Transactional` も解釈するが、`readOnly`・`timeout`・`isolation` の属性が無く、伝播（`TxType`）にも `NESTED` が無い。thingsboard は約 260 箇所が Spring 版で、4 ファイルだけが jakarta 版を import しており、IDE の補完で混ざったように見える。import の取り違えを ArchUnit などで禁止しておくとよい。

## 参考

- [Using @Transactional（Spring Framework Reference）](https://docs.spring.io/spring-framework/reference/data-access/transaction/declarative/annotations.html)
- [Proxying Mechanisms / Understanding AOP Proxies（Spring Framework Reference）](https://docs.spring.io/spring-framework/reference/core/aop/proxying.html)
- [Programmatic Transaction Management（Spring Framework Reference）](https://docs.spring.io/spring-framework/reference/data-access/transaction/programmatic.html)
- [TransactionAutoConfiguration.java（spring-boot v4.2.0）](https://github.com/spring-projects/spring-boot/blob/v4.2.0/module/spring-boot-transaction/src/main/java/org/springframework/boot/transaction/autoconfigure/TransactionAutoConfiguration.java)
- [thingsboard: OAuth2ClientServiceImpl.java（jakarta 版の import 例）](https://github.com/thingsboard/thingsboard/blob/f5169f6a7ac4cfffa7eaa530214f19817fdb92e4/dao/src/main/java/org/thingsboard/server/dao/oauth2/OAuth2ClientServiceImpl.java#L7)
