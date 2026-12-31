---
title: TransactionalEventListener の AFTER_COMMIT で DB に書くと消える
sidebar_label: AFTER_COMMIT 後の DB 書き込み罠
tags: [java, spring-boot, transaction, spring-events, transactional-event-listener]
---

## TL;DR

- `@TransactionalEventListener` は既定で AFTER_COMMIT に動く。この時点で元のトランザクションはコミット済みだが、接続などのリソースはまだ紐づいている。リスナーの中の書き込みは元のトランザクションに参加したことになり、二度とコミットされない。
- リスナーで DB に書くなら `@Transactional(propagation = Propagation.REQUIRES_NEW)` を付ける。Spring 6.1 以降は、AFTER_* のリスナーに `REQUIRES_NEW` / `NOT_SUPPORTED` 以外の `@Transactional` を付けると起動時に例外になる。
- トランザクションの外で発行したイベントは黙って捨てられる。トランザクションがなくても動かしたいなら `fallbackExecution = true` を付ける。
- AFTER_COMMIT のリスナーで起きた例外はログに出るだけで呼び出し元に伝わらず、本体もコミット済みで戻らない。失敗は黙って消えるので、確実に処理したいなら outbox で記録する。
- 実際の用途は「コミット後のキャッシュ削除」と「モジュール間のイベント連携」が中心である（thingsboard は 52 箇所すべてが AFTER_COMMIT）。

## 遭遇した問題

注文確定のイベントを受けて、ポイント付与の行を INSERT するリスナーを書いた。テストでもログでも INSERT は実行されているのに、DB に行が残らない。

```java
@Component
class PointListener {
    @TransactionalEventListener // AFTER_COMMIT
    void on(OrderConfirmed event) {
        pointRepository.save(new Point(event.userId(), 100)); // コミットされない
    }
}
```

- 環境: Spring Boot 4.2.0 / Spring Framework 7.1.0 / Spring Data JPA。

## 原因

`@TransactionalEventListener` の Javadoc に警告がある。

> if the `TransactionPhase` is set to `AFTER_COMMIT` (the default), `AFTER_ROLLBACK`, or `AFTER_COMPLETION`, the transaction will have been committed or rolled back already, but the transactional resources might still be active and accessible. As a consequence, any data access code triggered at this point will still "participate" in the original transaction, but changes will not be committed to the transactional resource.

AFTER_COMMIT のリスナーは、元のトランザクションの同期コールバック `TransactionSynchronization#afterCompletion` の中で、状態がコミット済みのときに呼ばれる（`TransactionalApplicationListenerSynchronization`）。`save` は「既存のトランザクションがある」と判断して参加するが、そのトランザクションのコミットはもう終わっているので、二度目のコミットは起きない。`afterCompletion` の Javadoc も、ここから呼ぶトランザクション処理には `PROPAGATION_REQUIRES_NEW` を使うよう書いている。

## 解決

### 1. 書き込むリスナーは REQUIRES_NEW にする

```java
@Component
class PointListener {
    @TransactionalEventListener
    @Transactional(propagation = Propagation.REQUIRES_NEW)
    void on(OrderConfirmed event) {
        pointRepository.save(new Point(event.userId(), 100));
    }
}
```

Spring 6.1 から `RestrictedTransactionalEventListenerFactory` が入り、BEFORE_COMMIT 以外のリスナーに `REQUIRED` などの `@Transactional` を付けると起動時に `IllegalStateException`（`@TransactionalEventListener method must not be annotated with @Transactional unless when declared as REQUIRES_NEW or NOT_SUPPORTED`）になる。付け忘れ（`@Transactional` なし）は検出されないので、上の問題はそのまま起きる。

`REQUIRES_NEW` は呼び出し元のスレッドで 2 本目の接続を取る。プールサイズの注意は [Propagation は REQUIRED のまま使い、REQUIRES_NEW と NESTED は理由があるときだけ使う](./transactional-propagation-requires-new-nested.md) を参照する。

### 2. 非同期にするなら Spring Modulith の ApplicationModuleListener

`@Async` を足すと、リスナーは別スレッドで動き、呼び出し元の応答を待たせない。Spring Modulith の `@ApplicationModuleListener` は `@Async` ＋ `@Transactional(propagation = REQUIRES_NEW)` ＋ `@TransactionalEventListener` をまとめたメタアノテーションである。

```java
@Component
class InventoryManagement {
    @ApplicationModuleListener
    void on(OrderCompleted event) { /* ... */ }
}
```

ただし Spring Modulith のドキュメント自身が「リスナーが失敗するとイベントは失われる。メソッドが呼ばれる前にシステムが落ちることもある」と書いている。失いたくないならイベント公開レジストリ（outbox）を併用する（[外部 API の呼び出しはトランザクションの外に出す](./transaction-no-external-api-call-inside.md)）。

### 3. その他の注意点

- トランザクションの外で発行したイベントは捨てられる。Javadoc は「アクティブなトランザクションの中で発行されなければ、`fallbackExecution` を明示しない限り破棄する」としている。thingsboard の 52 箇所のうち 17 箇所は `fallbackExecution = true` を付けており、トランザクションの外から呼ばれる経路でもキャッシュを消せるようにしている。
- AFTER_COMMIT・AFTER_ROLLBACK・AFTER_COMPLETION のリスナーは `afterCompletion` から呼ばれるので、投げた例外は「ログに出るだけで伝播しない」（`afterCompletion` の Javadoc）。呼び出し元は成功として返り、リスナーの失敗はログでしか気づけない。
- 同じイベントを受ける複数のリスナーの順序は `@Order` で決められる。
- BEFORE_COMMIT は元のトランザクションの中で動くので、書き込みは一緒にコミットされる。ここで失敗すると本体も巻き戻る。
- テストメソッドに `@Transactional` を付けると最後にロールバックされるので、AFTER_COMMIT のリスナーは一度も呼ばれない（[Spring のテストを Transactional でロールバックすると本番で起きる失敗を見逃す](./transactional-test-rollback-false-positive.md)）。

### OSS での使われ方

- thingsboard: 52 箇所すべてが既定の AFTER_COMMIT で、エンティティ更新後のキャッシュ削除に使っている。
- spring-modulith のサンプル: `@ApplicationModuleListener` でモジュール間を連携している。AFTER_ROLLBACK は Spring Modulith のテストにしか出てこなかった。
- ddd-by-examples/library: 読み取りモデルの更新は `@TransactionalEventListener` ではなく、`@Transactional` ＋ `@EventListener`（同期・同じトランザクション）にしている。

## 参考

- [Transaction-bound Events（Spring Framework Reference）](https://docs.spring.io/spring-framework/reference/data-access/transaction/event.html)
- [TransactionalEventListener.java（spring-framework v7.1.0）](https://github.com/spring-projects/spring-framework/blob/v7.1.0/spring-tx/src/main/java/org/springframework/transaction/event/TransactionalEventListener.java)
- [RestrictedTransactionalEventListenerFactory.java（spring-framework v7.1.0）](https://github.com/spring-projects/spring-framework/blob/v7.1.0/spring-tx/src/main/java/org/springframework/transaction/annotation/RestrictedTransactionalEventListenerFactory.java)
- [TransactionSynchronization.java（spring-framework v7.1.0）](https://github.com/spring-projects/spring-framework/blob/v7.1.0/spring-tx/src/main/java/org/springframework/transaction/support/TransactionSynchronization.java)
- [Working with Application Events（Spring Modulith Reference）](https://docs.spring.io/spring-modulith/reference/events.html)
- [thingsboard: CustomerServiceImpl.java](https://github.com/thingsboard/thingsboard/blob/f5169f6a7ac4cfffa7eaa530214f19817fdb92e4/dao/src/main/java/org/thingsboard/server/dao/customer/CustomerServiceImpl.java#L148)
