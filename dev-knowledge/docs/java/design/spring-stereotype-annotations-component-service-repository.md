---
title: "@Service と @Component に機能差はなく挙動差は @Repository 等のみ"
sidebar_label: ステレオタイプアノテーションの差
tags: [java, spring-boot, dependency-injection, annotation, service-layer, jpa]
---

## TL;DR

- `@Service`・`@Repository`・`@Controller` は、どれも `@Component` をメタアノテーションに持つ。コンポーネントスキャンで Bean として登録される点はまったく同じだ。
- `@Service` は今のところ `@Component` と挙動が同じで、役割を示す目印にすぎない。それでも Spring 公式は、サービス層には `@Service` を使う方がよいとしている。役割で AOP のポイントカットを書けるうえ、将来この注釈に意味が加わる可能性もあるからだ。
- `@Repository` には実際の機能がある。JPA や Hibernate の例外を Spring の `DataAccessException` に変換するプロキシが付く（Spring Boot が `PersistenceExceptionTranslationPostProcessor` を自動で登録する）。Spring Data のリポジトリ interface は自分で例外を変換するので、`@Repository` は要らない。
- `@Controller`（`@RestController`）は、Spring MVC がハンドラを見つける目印そのものだ。Spring Framework 6.0 からは、型に付けた `@RequestMapping` だけではコントローラとして検出されなくなった。
- 自分のクラスはスキャンと `@Component` 系で登録する。サードパーティのクラス、条件付きの登録、同じクラスの複数インスタンスは `@Configuration` の中の `@Bean` で登録する。役割ごとに注釈を組み合わせたいときは、自作のメタアノテーション（合成アノテーション）が使える。

## 概要・対象

- 対象：Spring Boot 3〜4（Spring Framework 6〜7）。仕様は Spring Framework のリファレンスとソースで確認した。
- Bean の定義をどこに書くか（スキャンか `@Configuration` か、設定クラスの分け方）は [@Configuration の分け方と置き場所](../config/spring-boot-configuration-class-placement.md) で扱った。本記事は、スキャンで登録する側の注釈の違いを扱う。
- Service に interface を付けるかどうかは [Service の interface と Impl を分けるべき場面](./spring-service-interface-impl-when-to-split.md) を参照。

## 仕組み・仕様

### 4 つの注釈の関係

```text
@Component                       ← スキャンで Bean として登録される目印
 ├─ @Service                     ← 挙動は @Component と同じ
 ├─ @Repository                  ← 例外変換の対象になる
 ├─ @Controller                  ← Spring MVC がハンドラとして検出する
 │   └─ @RestController          ← @Controller + @ResponseBody
 └─ @Configuration               ← @Bean メソッドを持つ設定クラス
```

`@Service` の定義は次のとおりで、`@Component` を付けているだけだ。

```java
@Target(ElementType.TYPE)
@Retention(RetentionPolicy.RUNTIME)
@Documented
@Component
public @interface Service {
    @AliasFor(annotation = Component.class)
    String value() default "";
}
```

Spring のリファレンスは、`@Repository`・`@Service`・`@Controller` を、永続化層・サービス層・プレゼンテーション層向けに `@Component` を特化したものと説明している。そのうえで次のように書いている。

> Thus, if you are choosing between using `@Component` or `@Service` for your service layer, `@Service` is clearly the better choice.

| 注釈 | スキャンで登録 | 追加される挙動 | 付ける対象 |
| --- | --- | --- | --- |
| `@Component` | される | なし | どの役割にも当てはまらない部品（変換器、クロック、外部 API のクライアントなど） |
| `@Service` | される | なし（目印） | 業務ロジックの入口、ユースケース |
| `@Repository` | される | 永続化の例外を `DataAccessException` に変換する | 自作の DAO・リポジトリの実装クラス |
| `@Controller`／`@RestController` | される | Spring MVC・WebFlux のハンドラとして検出される | Web の入口 |
| `@Configuration` | される | `@Bean` メソッドの呼び出しを横取りして singleton を保証する（`proxyBeanMethods = true` のとき） | Bean の定義を書く設定クラス |

### @Repository の例外変換

Spring Boot は `PersistenceExceptionTranslationAutoConfiguration` で `PersistenceExceptionTranslationPostProcessor` を登録する（`spring.persistence.exceptiontranslation.enabled` の既定は `true`）。この後処理が `@Repository` の付いた Bean をプロキシで包み、JPA や Hibernate の例外を Spring の例外の階層に変換する。

```java
// EntityManager を直接使う自作のリポジトリ
@Repository
public class JpaOrderRepository implements OrderRepository {
    @PersistenceContext
    private EntityManager em;

    @Override
    public Order save(Order order) {
        em.persist(order);
        em.flush();   // 一意制約違反などはここで起きる
        return order;
    }
}
```

```java
@Service
public class OrderService {
    // ...
    public OrderId place(PlaceOrderCommand command) {
        try {
            return orders.save(Order.place(command)).id();
        } catch (DataIntegrityViolationException e) {
            // @Repository があるので、JPA 固有の PersistenceException ではなく
            // Spring の DataIntegrityViolationException として受け取れる
            throw new DuplicateOrderException(command.orderNo(), e);
        }
    }
}
```

`@Repository` の代わりに `@Component` を付けると、例外は `jakarta.persistence.PersistenceException` などのまま上がってくる。サービス層が永続化の技術に依存せずに例外を扱えるのが `@Repository` の利点で、JDBC と JPA を切り替えても `catch` を直さずに済む。

Spring Data のリポジトリ interface は、リポジトリのプロキシ自体が例外を変換する（spring-data-commons の `PersistenceExceptionTranslationRepositoryProxyPostProcessor`）。そのため `@Repository` を付けなくても例外は変換される。

```java
// @Repository は要らない。付けても害はないが、意味はない
public interface OrderRepository extends JpaRepository<Order, Long> {
}
```

### @Controller がハンドラ検出の目印になる

Spring MVC の `RequestMappingHandlerMapping` は、`@Controller` が付いているかどうかでハンドラを見つける。

```java
// RequestMappingHandlerMapping（Spring Framework 7）
protected boolean isHandler(Class<?> beanType) {
    return AnnotatedElementUtils.hasAnnotation(beanType, Controller.class);
}
```

Spring Framework 5 までは、型に `@RequestMapping` が付いていればハンドラとして検出された。6.0 からはこれがなくなったので、`@Component` ＋ `@RequestMapping` で書いた古いコントローラは、6.0 に上げるとエンドポイントが消える。

```java
// ❌ Spring Framework 6.0 以降は検出されない
@Component
@RequestMapping("/orders")
public class OrderController { /* ... */ }

// ✅
@RestController
@RequestMapping("/orders")
public class OrderController { /* ... */ }
```

## 使いどころ・注意点

### @Component 系と @Bean の使い分け

同じ部品を、スキャンで登録する方法と `@Bean` で登録する方法で書き比べる。

```java
// ✅ 自分で書いたクラスはスキャンで登録する
@Component
public class SystemClock implements AppClock {
    @Override
    public Instant now() {
        return Instant.now();
    }
}
```

```java
// ✅ 自分では注釈を付けられないクラス、条件付きの登録、同じクラスの複数インスタンスは @Bean
@Configuration(proxyBeanMethods = false)
public class ClockConfiguration {

    @Bean
    @ConditionalOnMissingBean
    public Clock clock() {
        return Clock.systemDefaultZone();   // java.time.Clock には @Component を付けられない
    }

    @Bean
    public RestClient paymentClient(RestClient.Builder builder, PaymentProperties props) {
        return builder.baseUrl(props.baseUrl()).build();
    }

    @Bean
    public RestClient shippingClient(RestClient.Builder builder, ShippingProperties props) {
        return builder.baseUrl(props.baseUrl()).build();   // 同じ型を設定違いで 2 つ
    }
}
```

| 登録したいもの | 方法 |
| --- | --- |
| 自分で書いたサービス、リポジトリ、コントローラ、部品 | `@Component` 系＋スキャン |
| サードパーティのクラス（`Clock`、`RestClient`、`ObjectMapper` など） | `@Bean` |
| 条件付きで登録するもの（`@ConditionalOnProperty` など） | `@Bean`（`@Component` にも付けられるが、条件は設定クラスにまとめる方が見通しがよい） |
| 同じ型を設定違いで複数 | `@Bean`（名前か `@Qualifier` で区別する） |
| ライブラリとして配る部品 | `@AutoConfiguration` の中の `@Bean`。利用者のスキャン範囲に依存させない |

### 自作のメタアノテーションで役割をまとめる

`@Service` と `@Transactional` を毎回並べるなら、合成アノテーションにまとめられる。Spring はメタアノテーションに付けた `@Transactional` も読む。

```java
@Target(ElementType.TYPE)
@Retention(RetentionPolicy.RUNTIME)
@Documented
@Service
@Transactional
public @interface UseCase {
    @AliasFor(annotation = Service.class)
    String value() default "";
}

@UseCase
public class PlaceOrderUseCase {
    // @Service と @Transactional を付けたのと同じになる
}
```

便利だが、注釈を見ただけでは `@Transactional` が付いていると分からなくなる。チーム全体で意味を共有できる場合に限って使う。

### 役割でポイントカットを書く

役割の注釈は、AOP で「サービス層の全メソッド」のような指定に使える。`@Component` で統一していると、この指定ができない。

```java
@Aspect
@Component
public class ServiceTimingAspect {
    // @Service が付いたクラスの全メソッドの処理時間を測る
    @Around("@within(org.springframework.stereotype.Service)")
    public Object time(ProceedingJoinPoint pjp) throws Throwable {
        long start = System.nanoTime();
        try {
            return pjp.proceed();
        } finally {
            log.debug("{} took {} µs", pjp.getSignature(), (System.nanoTime() - start) / 1_000);
        }
    }
}
```

### OSS の実態

2026-12 時点の各リポジトリの既定ブランチで、`src/main` 配下の注釈を付けたファイルを数えた。

| リポジトリ | `@Component` | `@Service` | `@Repository` | うち interface に付与 | `@Bean` メソッド |
| --- | --- | --- | --- | --- | --- |
| spring-projects/spring-petclinic | 1 | 0 | 0 | 0 | 2 |
| spring-petclinic/spring-petclinic-rest | 1 | 2 | 14 | 0 | 4 |
| spring-io/start.spring.io | 0 | 0 | 0 | 0 | 190 |
| spring-io/initializr | 0 | 0 | 0 | 0 | 104 |
| odrotbohm/spring-restbucks | 6 | 5 | 0 | 0 | 5 |
| jhipster/jhipster-sample-app | 2 | 6 | 5 | 5 | 13 |
| raeperd/realworld-springboot-java | 0 | 5 | 0 | 0 | 5 |
| halo-dev/halo | 268 | 18 | 1 | 1 | 56 |
| macrozheng/mall | 6 | 48 | 0 | 0 | 35 |
| YunaiV/ruoyi-vue-pro | 220 | 640 | 30 | 0 | 206 |

- サービスには `@Service` を付けるのが多数派だ（ruoyi-vue-pro、mall、jhipster、realworld）。halo は例外で、サービスの実装にも `@Component` を広く使っている。
- spring-petclinic-rest は、JDBC と JPA で書いた自作のリポジトリ実装 14 クラスに `@Repository` を付けている。例外変換が意味を持つ使い方だ。
- jhipster-sample-app と halo は Spring Data のリポジトリ interface にも `@Repository` を付けている。害はないが、例外の変換は Spring Data のプロキシがすでに行っている。
- ruoyi-vue-pro の `@Repository` 30 件は、Redis を操作する DAO クラスに付いていた。永続化層の目印として使っている。
- start.spring.io と initializr（Spring チームのサービス）は、`@Component` 系を 1 つも使わず、すべて `@Bean` で登録している。ライブラリとして配る部品が中心なので、利用者のスキャン範囲に頼らない書き方になっている。

### 指針

- 業務ロジックの入口には `@Service`、Web の入口には `@RestController`、どれにも当てはまらない部品には `@Component` を付ける。
- `@Repository` は、`EntityManager` や JDBC を直接使う自作のリポジトリ実装に付ける。Spring Data の interface には付けなくてよい。
- `@Component` ＋ `@RequestMapping` のコントローラは、Spring Framework 6.0 以降では動かない。`@Controller` か `@RestController` にする。
- サードパーティのクラス、条件付きの登録、同じ型の複数インスタンスは `@Configuration` の `@Bean` で登録する。
- 合成アノテーションは、隠れる挙動（トランザクションなど）をチームで共有できるときだけ作る。

## 参考（参照日: 2026-12-12）

- [Spring Framework Reference — Classpath Scanning and Managed Components（@Component and Further Stereotype Annotations）](https://docs.spring.io/spring-framework/reference/core/beans/classpath-scanning.html)
- [Spring Framework Reference — Exception Translation](https://docs.spring.io/spring-framework/reference/data-access/orm/general.html#orm-exception-translation)
- [Spring Framework Reference — Using @Transactional（Custom Composed Annotations）](https://docs.spring.io/spring-framework/reference/data-access/transaction/declarative/annotations.html)
- [Spring Framework 6.0 Release Notes（型レベルの @RequestMapping だけでは検出しない）](https://github.com/spring-projects/spring-framework/wiki/Spring-Framework-6.0-Release-Notes)
- [Spring Framework ソース — RequestMappingHandlerMapping](https://github.com/spring-projects/spring-framework/blob/main/spring-webmvc/src/main/java/org/springframework/web/servlet/mvc/method/annotation/RequestMappingHandlerMapping.java)
- [Spring Boot ソース — PersistenceExceptionTranslationAutoConfiguration](https://github.com/spring-projects/spring-boot/blob/main/module/spring-boot-persistence/src/main/java/org/springframework/boot/persistence/autoconfigure/PersistenceExceptionTranslationAutoConfiguration.java)
- [spring-data-commons ソース — PersistenceExceptionTranslationRepositoryProxyPostProcessor](https://github.com/spring-projects/spring-data-commons/blob/main/src/main/java/org/springframework/data/repository/core/support/PersistenceExceptionTranslationRepositoryProxyPostProcessor.java)
