---
title: Spring のトランザクションはチェック例外ではロールバックされない
sidebar_label: チェック例外とロールバック
tags: [java, spring-boot, transaction, exception-handling, rollback]
---

## TL;DR

- `@Transactional` の既定は「`RuntimeException` と `Error` でロールバック、チェック例外ではコミット」である。チェック例外を投げても、そこまでの書き込みはコミットされる。
- Spring Framework 6.2 以降は `@EnableTransactionManagement(rollbackOn = RollbackOn.ALL_EXCEPTIONS)` で既定を「すべての例外でロールバック」に変えられる。公式は EJB 流の「コミットさせる業務例外」に頼っていないなら切り替えを勧めており、Kotlin では特に勧めている。
- メソッドごとの `rollbackFor = Exception.class` は付け忘れが起きる。OSS では JHipster と apache/dolphinscheduler の習慣で、全体に広まっているわけではない。
- 内側の `@Transactional` メソッドで投げた実行時例外を外側で catch して握りつぶすと、外側のコミット時に `UnexpectedRollbackException` になる。

## 遭遇した問題

在庫を引き当ててから外部の採番処理を呼び、採番で `IOException`（チェック例外）が出たので呼び出し元にエラーを返した。ところが DB を見ると在庫の引き当てだけが確定していた。

```java
@Transactional
public void reserve(OrderId id) throws IOException {
    stockRepository.decrease(id);   // ここまでの更新は
    numberingClient.next();         // IOException が出ても
}                                   // コミットされる
```

- 環境: Spring Boot 4.2.0 / Spring Framework 7.1.0。設定は既定のまま。

## 原因

公式リファレンスの既定値の説明に、次の 1 行がある。

> Any `RuntimeException` or `Error` triggers rollback, and any checked `Exception` does not.

これは EJB の「アプリケーション例外（チェック例外）はコミットする」という慣習を引き継いだもので、Spring の初期からの既定である。Java のチェック例外を「業務上想定された結果」として扱う前提だが、実際のコードでは `IOException` などの技術的な失敗もチェック例外で飛んでくる。

Kotlin にはチェック例外の区別がないため、Java のライブラリが投げたチェック例外を素通しすると、気づかないうちにコミットされる。

## 解決

### 1. 既定を ALL_EXCEPTIONS に切り替える（6.2 以降・推奨）

公式リファレンスは次のように書いている。

> Unless you rely on EJB-style business exceptions with commit behavior, it is advisable to switch to `ALL_EXCEPTIONS` for consistent rollback semantics even in case of a (potentially accidental) checked exception. Also, it is advisable to make that switch for Kotlin-based applications where there is no enforcement of checked exceptions at all.

Spring Boot には対応するプロパティがないので、自分で `@EnableTransactionManagement` を宣言する。自前で宣言すると Boot の自動構成（`TransactionAutoConfiguration` の `EnableTransactionManagementConfiguration`）は引っ込むので、Boot の既定に合わせて `proxyTargetClass = true` も書いておく。

```java
@Configuration(proxyBeanMethods = false)
@EnableTransactionManagement(
        rollbackOn = RollbackOn.ALL_EXCEPTIONS,
        proxyTargetClass = true)
class TransactionConfig {
}
```

- メソッド個別の `rollbackFor` / `noRollbackFor` は引き続き優先される。指定していない例外には、選んだ既定が使われる。
- コミットさせたい例外があるなら、その箇所だけ `noRollbackFor` で明示する。thingsboard は画像処理の失敗でトランザクションを巻き戻さないため、`noRollbackFor = Exception.class` を 3 箇所で使っている。
- JTA の `jakarta.transaction.Transactional` にも同じ既定が効く。

### 2. メソッドごとに rollbackFor を付ける（6.1 以前・局所対応）

```java
@Transactional(rollbackFor = Exception.class)
```

JHipster は生成コードのコントローラーのクラスに、apache/dolphinscheduler は一部のサービスメソッドに付けている。dolphinscheduler には `rollbackFor = RuntimeException.class`（既定と同じなので意味がない）も 2 箇所あり、付ける側が既定を正しく理解していない例になっている。thingsboard・spring-modulith・spring-petclinic は 0 件で、チェック例外を投げない設計にしている。

### 3. チェック例外をサービスの境界から出さない

例外を `RuntimeException` 系に包んで投げ直す設計なら既定のままでもロールバックされる。Spring 自身も `DataAccessException` など実行時例外の階層に変換している。ただし包み忘れが残るので、1 の既定変更と併用するのが安全である。

### 関連: 内側で起きた例外を握りつぶすと UnexpectedRollbackException

`REQUIRED`（既定）で内側のトランザクションメソッドが実行時例外を投げると、物理トランザクションに rollback-only の印が付く。外側がその例外を catch して正常終了しても、コミットの時点で巻き戻され、`UnexpectedRollbackException` が投げられる。公式は「呼び出し元にコミットされたと誤解させないための意図した挙動」と説明している。

```java
@Transactional
public void outer() {
    try {
        inner.save();   // 内側の @Transactional が実行時例外を投げると rollback-only になる
    } catch (RuntimeException e) {
        // ここで握りつぶしても
    }
}                       // コミット時に UnexpectedRollbackException
```

一部の失敗だけを巻き戻して続けたいなら、内側を別トランザクション（`REQUIRES_NEW`）かセーブポイント（`NESTED`）にする。使い分けは [Propagation は REQUIRED のまま使い、REQUIRES_NEW と NESTED は理由があるときだけ使う](./transactional-propagation-requires-new-nested.md) を参照する。

## 参考

- [Using @Transactional: @Transactional Settings（Spring Framework Reference）](https://docs.spring.io/spring-framework/reference/data-access/transaction/declarative/annotations.html#transaction-declarative-attransactional-settings)
- [Rolling Back a Declarative Transaction（Spring Framework Reference）](https://docs.spring.io/spring-framework/reference/data-access/transaction/declarative/rolling-back.html)
- [RollbackOn（Spring Framework Javadoc）](https://docs.spring.io/spring-framework/docs/current/javadoc-api/org/springframework/transaction/annotation/RollbackOn.html)
- [Transaction Propagation: Understanding PROPAGATION_REQUIRED（Spring Framework Reference）](https://docs.spring.io/spring-framework/reference/data-access/transaction/declarative/tx-propagation.html)
- [JHipster sample: BankAccountResource.java](https://github.com/jhipster/jhipster-sample-app/blob/cd6f935f6733d51b7051d1f50d418263ebc0dcd2/src/main/java/io/github/jhipster/sample/web/rest/BankAccountResource.java#L34)
- [apache/dolphinscheduler: TenantServiceImpl.java](https://github.com/apache/dolphinscheduler/blob/945769168ac532a4c0647abdb046d03bc2db76eb/dolphinscheduler-api/src/main/java/org/apache/dolphinscheduler/api/service/impl/TenantServiceImpl.java#L142)
- [thingsboard: BaseImageService.java（noRollbackFor の例）](https://github.com/thingsboard/thingsboard/blob/f5169f6a7ac4cfffa7eaa530214f19817fdb92e4/dao/src/main/java/org/thingsboard/server/dao/resource/BaseImageService.java#L392)
