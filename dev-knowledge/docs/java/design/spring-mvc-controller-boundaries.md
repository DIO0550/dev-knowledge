---
title: Spring MVC の Controller は関連する操作をまとめ、業務ごとに分ける
sidebar_label: Controller の分割基準
tags: [java, spring-boot, spring-mvc, controller, api-design]
---

## TL;DR

- 注文の一覧・詳細・登録は、1 つの `OrderController.java` に複数のメソッドとして置ける。Spring 公式にも同じ構成の例がある。
- 同じ `/orders` 配下でも、出荷のように担当する業務や権限、必要な依存が変わる処理は別の Controller に切り出せる。
- 1 つの処理に複数の URL を割り当てる場合は、マッピングの `path` に配列を渡す。

## 背景・射程

Spring Framework 7.1.1 の Spring MVC を対象とする。ここでは 1 つの Controller クラスを 1 ファイルに置く。注文 API を例に、URL が増えたときにメソッドを足すか、クラスを分けるかを考える。

## 判断軸・比較

### 同じ注文を扱う操作はメソッドで分ける

クラスの `@RequestMapping` に共通のパスを置く。各メソッドでは HTTP メソッドと残りのパスを指定する。以下はアプリケーション側に `OrderService` と入出力用の型がある場合の例だ。

```java
@RestController
@RequestMapping("/orders")
class OrderController {
    private final OrderService orders;

    OrderController(OrderService orders) {
        this.orders = orders;
    }

    @GetMapping
    List<OrderView> list() {
        return orders.list();
    }

    @GetMapping("/{id}")
    OrderView find(@PathVariable("id") long id) {
        return orders.find(id);
    }

    @PostMapping
    @ResponseStatus(HttpStatus.CREATED)
    OrderView create(@RequestBody CreateOrderRequest request) {
        return orders.create(request);
    }
}
```

`GET /orders` と `POST /orders` は同じパスでも異なるメソッドに届く。`GET /orders/42` は `find(42)` に届く。パスのパターンは 2 つ、操作は 3 つ、ファイルは 1 つだ。

### 出荷機能を追加したらどこに置くか

倉庫担当者だけが出荷を登録できるとする。送り状の発行や再発行も同じ担当者が行う。この場合は出荷操作を `ShipmentController.java` にまとめる。既存の注文 URL を変える必要はない。

| 操作 | Controller | 主な変更理由 |
| --- | --- | --- |
| `GET /orders/{id}` | `OrderController` | 購入者に見せる注文内容が変わる |
| `POST /orders/{id}/shipments` | `ShipmentController` | 分割出荷の条件が変わる |
| `POST /orders/{id}/shipments/{shipmentId}/labels` | `ShipmentController` | 配送会社の送り状仕様が変わる |

注文の一覧取得テストに配送会社のクライアントのモックが必要になったら、依存を分ける手掛かりになる。クラスを分割しても認可は自動で設定されない。倉庫担当者以外のリクエストが拒否されることは別途テストする。

Spring のサンプル PetClinic もこの配置を採用している。[OwnerController](https://github.com/spring-projects/spring-petclinic/blob/3be767b4d6ebde5e331302c546d31a3e6884737c/src/main/java/org/springframework/samples/petclinic/owner/OwnerController.java#L72-L179) には検索、登録、編集、詳細表示など 7 つのマッピングがある。一方、飼い主の URL に続く `/owners/{ownerId}/pets/new` は [PetController](https://github.com/spring-projects/spring-petclinic/blob/3be767b4d6ebde5e331302c546d31a3e6884737c/src/main/java/org/springframework/samples/petclinic/owner/PetController.java#L48-L144) が担当する。

### 同じ処理に 2 つの URL を割り当てる場合

旧 URL の移行期間など、入力・出力・認可が等しい場合は、先ほどの `find` のアノテーションを次のように置き換えられる。

```java
@GetMapping(path = {"/{id}", "/detail/{id}"})
OrderView find(@PathVariable("id") long id) {
    return orders.find(id);
}
```

これで `GET /orders/42` と `GET /orders/detail/42` が同じ処理に届く。同じメソッドに複数のマッピングアノテーションを重ねると、Spring は警告を出し、最初のマッピングだけを使う。

実例として [Spring Initializr の ProjectGenerationController](https://github.com/spring-io/initializr/blob/c3845c7fe6419b1576ec11db23f23e2141b84110/initializr-web/src/main/java/io/spring/initializr/web/controller/ProjectGenerationController.java#L115-L162) は、`/pom` と `/pom.xml` を同じメソッドに割り当て、ZIP と TGZ の生成を同じクラスの別メソッドで扱う。

## 指針

1. 同じ操作に別名を付けるなら、1 メソッドの `path` にまとめる。認可ルールが両方の URL をカバーすることを確認する。
2. 同じ業務に操作を追加するなら、まず既存の Controller にメソッドを足す。
3. 変更理由、権限、依存先がまとまって分かれるなら、その業務を別の Controller に切り出す。業務ごとに実装とテストを独立させたい場合は、1 操作 1 クラスも選択肢になる。

稼働確認のように注文業務から独立した入口は [Spring Boot Actuator のヘルスチェック](../config/spring-boot-actuator-health-probes.md) に任せられる。

## 参考

- [Spring Framework 公式 — Mapping Requests](https://docs.spring.io/spring-framework/reference/web/webmvc/mvc-controller/ann-requestmapping.html)
- [関連記事 — Spring Boot のパッケージ構成](./spring-boot-package-structure-patterns.md)
