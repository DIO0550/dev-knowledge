---
title: 外部 API の呼び出しはトランザクションの外に出す
sidebar_label: 外部 API はトランザクション外へ
tags: [java, spring-boot, transaction, connection-pool, outbox-pattern, service-layer]
---

## TL;DR

- `@Transactional` メソッドの中で外部 API（HTTP・メール送信・メッセージ送信）を呼ぶと、応答を待つ間ずっと DB 接続とロックを握る。外部が遅くなるだけで接続プールが枯れる。
- 外部呼び出しは DB のコミットと原子的にならない。DB がロールバックしても送ったメールは戻らず、送信後にコミットが失敗すれば二重送信や不整合になる。
- 指針は 3 つ。外部呼び出しをトランザクションの前後に分ける、コミット後に `@TransactionalEventListener` で送る、確実に届けたいなら outbox（DB に「送るべきもの」を同じトランザクションで書き、別プロセスで送る）にする。
- Spring Modulith のイベント公開レジストリは、この outbox を Spring のイベントの上に載せた公式の実装である。

## 背景・射程

- 対象: Spring Framework 7.1.0 / Spring Boot 4.2.0 / Spring Modulith（2026-12 時点の main）。
- 「注文を確定して、決済 API を呼び、確認メールを送る」のように、DB 更新と外部への副作用が 1 つのユースケースに混ざる場面を扱う。
- トランザクション境界をサービス層に置く前提は [Transactional はサービス層の具象クラスに付け、読み取り専用の処理には readOnly を付ける](./transactional-service-layer-and-readonly.md) を参照する。

## 判断軸・比較

### なぜ中で呼んではいけないか

1. 接続を握り続ける。Hibernate は既定で、トランザクション開始時に auto-commit を切るため接続をすぐ確保する。Vlad Mihalcea の計測では、外部の為替 API に約 600 ms かかる処理で、遅延取得の設定をしなければ接続を 600 ms 以上保持していた。設定で遅延取得にしても、`readOnly` や `isolation` を指定すると先に確保される。
2. ロックを握り続ける。更新した行のロックは、外部 API の応答を待つ間も解放されない。
3. 原子性がない。DB のロールバックで外部の副作用は戻らない。逆に外部呼び出しが成功してもコミットが失敗すれば、外部だけが更新された状態になる。
4. タイムアウトが重なる。外部 API の待ちが `@Transactional(timeout)` や DB のステートメントタイムアウト、HTTP クライアントのタイムアウトと絡み、どこで切れたのか追いにくい。

### 方法の比較

| 方法 | 配信の保証 | 複雑さ | 向いている場面 |
|---|---|---|---|
| A. 前後に分ける（オーケストレーションをトランザクションの外に置く） | 呼び出し側で制御 | 低 | 外部の結果を DB に書く必要がある（決済結果の保存など） |
| B. コミット後に送る（`@TransactionalEventListener`） | なし（送る前に落ちると消える） | 低 | 失っても致命的でない通知・キャッシュ削除 |
| C. outbox（同じ tx でイベントを保存し、あとで送る） | 少なくとも 1 回 | 中〜高 | 確実に届けたいメッセージ連携 |

### A. 前後に分ける

トランザクションを持たない「調整役」と、DB だけを触る短いトランザクションのメソッドに分ける。Vlad Mihalcea も、外部呼び出しをトランザクションメソッドの外に出し、トランザクションのメソッドは「できるだけ遅く」呼ぶ設計を勧めている。

```java
@Service
public class CheckoutService {               // ここには @Transactional を付けない
    private final OrderTxService orders;     // DB だけを扱う別 Bean
    private final PaymentClient payment;

    public void checkout(OrderId id) {
        Order order = orders.prepare(id);              // 短い tx 1
        PaymentResult r = payment.charge(order);       // tx の外
        orders.markPaid(id, r);                        // 短い tx 2
    }
}
```

tx 1 と tx 2 の間で落ちたときの扱い（決済済みなのに未払いのまま）を決めておく必要がある。冪等キー付きで再実行できる外部 API なら、状態を見て再実行するバッチで回収できる。

### B. コミット後に送る

```java
@Component
class OrderMailListener {
    @TransactionalEventListener // 既定は AFTER_COMMIT
    void on(OrderConfirmed event) {
        mailClient.send(event.orderId());
    }
}
```

コミットされたときだけ送るので「ロールバックしたのにメールが届く」は防げる。ただしコミット直後にプロセスが落ちれば送信は失われる。`@TransactionalEventListener` 自体の落とし穴は [TransactionalEventListener の AFTER_COMMIT で DB に書いてもコミットされない](./transactional-event-listener-after-commit-pitfalls.md) で扱う。

### C. outbox

業務データと同じトランザクションで「送るべきイベント」を DB に保存し、コミット後に別の仕組みで送る。送信に失敗しても DB に残るので再送できる（少なくとも 1 回の配信なので受信側は冪等にする）。

- Spring Modulith のイベント公開レジストリは、`@TransactionalEventListener` を持つリスナーごとの公開記録を業務トランザクションの中で書き、リスナーが成功したら完了にする。未完了のものは起動時や任意のタイミングで再送できる。`spring.modulith.events.externalization.mode=outbox` で外部ブローカーへの送信も outbox 経由にできる。
- ddd-by-examples/library は、`@Scheduled` ＋ `@Transactional` の自前の store-and-forward 発行者で outbox を実装している。
- 公式ドキュメントは、同期のイベント連携は整合性が単純な反面「重要でない処理の失敗で全体が失敗する」、`@Async` の `@TransactionalEventListener` は切り離せる反面「リスナーが失敗するとイベントが失われる」と両方の欠点を挙げ、その解決としてレジストリを置いている。

## 指針

1. `@Transactional` のメソッドの中で HTTP・メール・メッセージ送信をしない。レビューで見る観点にする。
2. 外部の結果を DB に保存する必要があるなら、A のようにトランザクションを持たない調整役から「短い tx → 外部呼び出し → 短い tx」と呼ぶ。途中で落ちたときの回収方法も決める。
3. 失っても困らない通知やキャッシュ削除は、B の `@TransactionalEventListener`（AFTER_COMMIT）で送る。
4. 確実に届けたい連携は C の outbox にする。Spring Boot なら Spring Modulith のイベント公開レジストリを使うのが近道である。

## 参考

- [Spring Transaction and Connection Management（Vlad Mihalcea）](https://vladmihalcea.com/spring-transaction-connection-management/)
- [Transaction-bound Events（Spring Framework Reference）](https://docs.spring.io/spring-framework/reference/data-access/transaction/event.html)
- [Working with Application Events（Spring Modulith Reference）](https://docs.spring.io/spring-modulith/reference/events.html)
- [spring-modulith: example-outbox application.properties](https://github.com/spring-projects/spring-modulith/blob/9115f1d89ff292f97c2d5db7f771d3611af9834b/spring-modulith-examples/spring-modulith-example-outbox/src/main/resources/application.properties#L1)
- [ddd-by-examples/library: StoreAndForwardDomainEventPublisher.java](https://github.com/ddd-by-examples/library/blob/5225ff7a0f0c1e0751b91cdd64f925cd001d7555/src/main/java/io/pillopl/library/commons/events/publisher/StoreAndForwardDomainEventPublisher.java#L22-L23)
