---
title: Spring Boot Actuator で再起動とリクエスト受付の可否を別々に判定する
sidebar_label: Actuator のヘルスチェック
tags: [java, spring-boot, actuator, health-check, kubernetes, configuration]
---

## TL;DR

- 監視用の入口が必要なら、Spring Boot Actuator の `GET /actuator/health` を使える。標準の稼働確認に専用の Controller を書く必要はない。
- Kubernetes では、コンテナを再起動する判断に Liveness、Pod に通信を送る判断に Readiness を使う。
- 共有 DB の障害を Liveness に含めると、正常なアプリまで一斉に再起動しかねない。Readiness に含めるかは、DB が停止しても提供できる機能があるかで判断する。

## 概要・対象

Spring Boot 4.2.0 の Web アプリを対象とする。まずはアプリと管理用エンドポイントを同じポートで動かし、コンテキストパスは既定のままとする。Kubernetes を使わない場合も、監視ツールから HTTP で稼働状態を取得できる。

## 仕組み・仕様

### 監視用の入口を用意する

Gradle で Spring Boot の依存関係管理を利用している場合、`build.gradle.kts` の `dependencies` に次の 1 行を追加する。

```kotlin
implementation("org.springframework.boot:spring-boot-starter-actuator")
```

アプリを起動し、ステータスコードと本文を一緒に確認する。

```bash
curl -i http://localhost:8080/actuator/health
```

正常時は既定で HTTP 200 と `{"status":"UP"}` が返る。全体の状態が `DOWN` または `OUT_OF_SERVICE` なら HTTP 503 が返る。固定で 200 を返す自作の Controller との違いは、有効な `HealthIndicator` の判定を集約できることだ。例えば JDBC の `db` はデータソースから接続を取得できるかを調べる。

通常の業務 API と同様に、コンテキストパスを設定している場合は URL に含める。[PetClinic REST の設定](https://github.com/spring-petclinic/spring-petclinic-rest/blob/476026ae8bc519b197bc70d55f936b3c6449972d/src/main/resources/application.properties#L24-L25) ではポートが `9966`、コンテキストパスが `/petclinic/` なので、[監視先](https://github.com/spring-petclinic/spring-petclinic-rest/blob/476026ae8bc519b197bc70d55f936b3c6449972d/readme.md#L35-L36) は `http://localhost:9966/petclinic/actuator/health` になる。

### 監視結果を何に使うかで URL を選ぶ

| 確認先 | 確認すること | 異常時の扱い |
| --- | --- | --- |
| `/actuator/health` | 有効な指標を集約した全体の状態 | 監視ツールで検知し、原因を調べる |
| `/actuator/health/liveness` | アプリ自身が動作を継続できるか | 失敗がしきい値に達すると、kubelet がコンテナを停止する。通常の Deployment では再起動する |
| `/actuator/health/readiness` | このインスタンスでリクエストを受け付けられるか | Pod を未準備にし、通常の Service の転送対象から外す。これだけでは再起動しない |

Spring Boot 4.2.0 では 2 つのプローブ用グループが既定で有効だ。Kubernetes 側にはどの URL を監視するかを指定する。以下は Deployment の `spec.template.spec.containers[]` にあるアプリコンテナの設定の抜粋だ。

```yaml
livenessProbe:
  httpGet:
    path: /actuator/health/liveness
    port: 8080
readinessProbe:
  httpGet:
    path: /actuator/health/readiness
    port: 8080
```

### DB が止まったらどの判定が変わるか

起動済みのアプリがリクエストを受け付ける状態にあり、JDBC の `db` だけが `DOWN` になったとする。既定では Liveness と Readiness に DB の判定は入らない。

| 設定 | 全体 | Liveness | Readiness |
| --- | --- | --- | --- |
| 既定のグループ | 503 | 200 | 200 |
| Readiness に `db` を追加 | 503 | 200 | 503 |

例えば注文の登録しか提供しておらず、DB 停止時は全リクエストを受け付けたくない場合、`application.properties` で次のように指定できる。`db` が登録されている環境を前提に、アプリ自身の準備状態を示す `readinessState` も残す。

```properties
management.endpoint.health.group.readiness.include=readinessState,db
```

この設定を JDBC のない環境にも適用すると、既定では起動時にグループの検証が失敗する。環境によって構成が異なる場合は [プロファイル別の設定](./spring-boot-profiles-and-application-yaml.md) に切り出す。

全 Pod が同じ DB を使う場合、全 Pod が同時に転送対象から外れる。キャッシュから商品一覧を返せるなら、Readiness に共有 DB を含めず、注文登録だけを一時的に失敗させる選択肢がある。

## 使いどころ・注意点

- **監視項目を追加したい場合** は、独自の `HealthIndicator` を Bean として登録し、どのグループに含めるかを決める。注文登録の一連の動作は [API の E2E テスト](../testing/spring-boot-api-e2e-random-port-testcontainers.md) で確認する。
- **管理ポートを分けた場合** は、管理側だけが応答して業務ポートの障害を見逃すことがある。`management.endpoint.health.probes.add-additional-paths=true` で業務ポートに `/livez` と `/readyz` を追加できる。監視先のパスとポートも合わせて変更する。
- **公開範囲を決めるとき** は、HTTP で既定公開される Actuator の機能が `health` のみであることを踏まえ、監視元からアクセスできるか確認する。独自の `SecurityFilterChain` がある場合は認可設定も確認し、外部に不要な障害の詳細は表示しない。

## 参考

- [Spring Boot 公式 — Enabling Production-ready Features](https://docs.spring.io/spring-boot/reference/actuator/enabling.html)
- [Spring Boot 公式 — Endpoints](https://docs.spring.io/spring-boot/reference/actuator/endpoints.html)
- [Spring Boot 公式 — プローブとグループ検証の既定値](https://docs.spring.io/spring-boot/appendix/application-properties/index.html)
- [Kubernetes 公式 — Liveness, Readiness, and Startup Probes](https://kubernetes.io/docs/concepts/workloads/pods/probes/)
- [関連記事 — Spring MVC の Controller を分ける基準](../design/spring-mvc-controller-boundaries.md)
