---
title: Java の CI E2E はコンテキストとコンテナを使い回し flaky を可視化する
sidebar_label: CI での E2E 高速化と flaky 対策
tags: [java, spring-boot, e2e-testing, ci-cd, flaky-tests, testcontainers]
---

## TL;DR

- 速度の最大要因は「アプリ全体とコンテナの起動回数」である。Spring のコンテキストキャッシュが効くよう全 E2E クラスの構成を揃え、コンテナは Spring の Bean かシングルトンパターンで 1 回だけ起動する。
- E2E は通常の `test` から切り離す（Failsafe の `*IT`、別モジュール、デフォルト skip）。重いものは「イメージを 1 回ビルド → テストクラスやシナリオごとに matrix で並列ジョブ」に分ける。
- JUnit の並列実行は既定で無効。Spring 公式は `@MockitoBean`・`@DirtiesContext`・共有 DB の書き換えを含むテストを並列にしないよう警告している。E2E の並列化はプロセスや CI ジョブの単位で行うほうが安全である。
- flaky は消えない前提で扱う。再実行（Surefire / Failsafe の `rerunFailingTestsCount`、Gradle の test-retry プラグイン）は「Flakes」として記録が残る形で使い、隔離と修正につなげる。
- 失敗時の証拠（動画・トレース・ログ）を必ずアーティファクトに残す。再現できない失敗は直せない。

## 背景・射程

- 対象: Spring Boot アプリの API E2E と、Java またはフロント側で書いたブラウザ E2E を GitHub Actions などの CI で回すケース。
- E2E は遅く flaky になりやすい。Google の 2016 年の報告では、テスト実行の約 1.5% が flaky で、テストの約 16% に何らかの flaky さがあり、成功から失敗への遷移の 84% に flaky なテストが関わっていた。ツールを変えても完全には消えないので、仕組みで抑える必要がある。

## 判断軸・比較

### 速くする: 起動回数を減らす

| 手段 | 効果 | 注意点 |
| --- | --- | --- |
| Spring コンテキストキャッシュを効かせる | 同じ構成のテストクラスは起動済みのコンテキストを再利用する | キーに `@MockitoBean`・`@DynamicPropertySource`・プロファイル・`@TestPropertySource` が入る。クラスごとに違うと再起動になる。既定の上限は 32（LRU、`spring.test.context.cache.maxSize`）。`org.springframework.test.context.cache` を DEBUG にするとヒット率が見える |
| `@DirtiesContext` を使わない | 不要な再起動を防ぐ | 使うとキャッシュから捨てられる |
| フォークを増やしすぎない | キャッシュは JVM 内でしか共有されない | Surefire をテストクラスごとにフォークするとキャッシュが無効になる |
| コンテナを Spring の Bean にする | コンテキスト 1 つにつきコンテナ 1 回の起動になり、キャッシュと寿命が一致する | static `@Container` はクラス終了時に止まり、キャッシュ済みコンテキストと食い違う |
| シングルトンコンテナ | 基底クラスの static 初期化子で 1 回だけ起動し、終了時は Ryuk が片付ける | `@Testcontainers` / `@Container` と併用しない |
| 再利用コンテナ（`withReuse(true)`） | ローカルでの繰り返し実行が速くなる | 公式に experimental で、CI には向かないと明記されている |

Spring Framework 7 からは、使われていないキャッシュ済みコンテキストを一時停止する機能（context pausing）が入った。スケジューラや JMS リスナーなどがバックグラウンドで動き続けて別のテストに干渉する問題を抑えられる（`spring.test.context.cache.pause`、既定は `ON_CONTEXT_SWITCH`）。

### 速くする: 並列化の単位

| 単位 | 例 | 向き不向き |
| --- | --- | --- |
| JUnit のスレッド並列 | `junit.jupiter.execution.parallel.enabled=true` | 既定は無効。共有 DB や `@MockitoBean` があると干渉する。`@ResourceLock` / `@Isolated` で制御はできる |
| CI の matrix でテストクラスやシナリオごとに分割 | apache/dolphinscheduler（テストクラスごとに 1 ジョブ、イメージは事前に 1 回ビルドしてアーティファクトで共有）、apereo/cas、apache/shardingsphere | 環境が完全に分離されるので E2E と相性がよい |
| 番号で均等に分割（シャーディング） | keycloak（`matrix.group: [1..6]`） | テスト数が多い場合に有効 |
| 変更されたモジュールだけ実行 | apache/seatunnel（パスフィルタで E2E モジュールを選ぶ） | モジュールが分かれている場合に有効 |
| 夜間ジョブに回す | start.spring.io、shardingsphere、camunda | PR のフィードバックを速く保つ。重い全組み合わせ検証向き |

### 安定させる: flaky の扱い

- 再実行は「記録が残る形」で使う。
  - Maven Surefire / Failsafe の `rerunFailingTestsCount`（JUnit 5 対応は 3.0.0-M4 から）は、再実行で通ったテストを「Flakes」として数え、XML レポートに `flakyFailure` を残す。`failOnFlakeCount`（3.0.0-M6 から）で flaky が指定件数に達したら失敗にもできる。
  - Gradle は公式の `org.gradle.test-retry` プラグインで `maxRetries`・`maxFailures`・`failOnPassedAfterRetry` を設定する。
  - OSS の実例: keycloak は CI 全体に `-Dsurefire.rerunFailingTestsCount=2`、thingsboard は TestNG の `RetryAnalyzer` で 2 回、jhipster は Cypress の `retries: 2`、camunda と keycloak の Playwright は CI だけ `retries: 1`。
- 黙って再実行するだけにしない。Google は再実行に加えて、連続 3 回失敗するまで失敗扱いにしない運用や自動隔離（quarantine）を組み合わせている。再実行で通ったテストは一覧化して修正対象にする。
- 起動待ちは固定 sleep ではなくヘルスチェックで待つ。Testcontainers の `Wait.forHealthcheck()`（dolphinscheduler は 300 秒のタイムアウト）、非同期処理の結果は Awaitility で待つ（seatunnel、camunda、conductor）。
- 失敗時の証拠を残す。Selenium なら Testcontainers の録画（`RECORD_FAILING`）、Playwright ならトレース、加えてアプリとコンテナのログを `if: always()` でアーティファクトにアップロードする（dolphinscheduler は録画を常にアップロードしている）。
- RANDOM_PORT の E2E ではテストの `@Transactional` がロールバックしないので、データの後片付け漏れが順序依存の flaky を生む。テストごとに一意なデータを使う。

たとえば Maven Failsafe で E2E（`*IT`）を実行している場合、既存の `maven-failsafe-plugin` の `configuration` に次の 2 項目を置く（3.0.0-M6 以降）。

```xml
<configuration>
  <rerunFailingTestsCount>1</rerunFailingTestsCount>
  <failOnFlakeCount>1</failOnFlakeCount>
</configuration>
```

`mvn verify` で初回に失敗したテストは 1 回だけ再実行される。再実行で通った場合も Flakes が 1 件に達するため、この設定ではビルドが失敗する。`target/failsafe-reports/TEST-*.xml` で初回の失敗を追える。

## 指針

1. E2E は通常のユニットテストと別タスクに分け、PR では API E2E、夜間に全組み合わせや重いブラウザ E2E、と頻度を分ける。
2. 全 E2E クラスの Spring 構成を 1 つの基底クラスかメタアノテーションに集約し、コンテナは Bean として定義する。キャッシュの DEBUG ログでコンテキストの起動回数を確認する。
3. 並列化はまず CI の matrix（クラス・シナリオ・シャード単位）で行い、JUnit のスレッド並列は干渉がないと確認できた範囲に限る。
4. 再実行は 1〜2 回に留め、Flakes の数をレポートで追う。増えたら失敗にする（`failOnFlakeCount` / `failOnPassedAfterRetry`）。
5. 失敗時の動画・トレース・ログを必ず保存する。

## 参考（参照日: 2026-12-08）

- [Spring Framework Reference — Context Caching](https://docs.spring.io/spring-framework/reference/testing/testcontext-framework/ctx-management/caching.html)
- [Spring Framework Reference — Context Pausing](https://docs.spring.io/spring-framework/reference/testing/testcontext-framework/ctx-management/context-pausing.html)
- [Spring Framework Reference — Parallel Test Execution](https://docs.spring.io/spring-framework/reference/testing/testcontext-framework/parallel-test-execution.html)
- [Spring Boot Reference — Testcontainers](https://docs.spring.io/spring-boot/reference/testing/testcontainers.html)
- [JUnit User Guide — Parallel Execution](https://docs.junit.org/6.2.0/writing-tests/parallel-execution.html)
- [Testcontainers for Java — Manual container lifecycle control（シングルトンコンテナ）](https://java.testcontainers.org/test_framework_integration/manual_lifecycle_control/)
- [Testcontainers for Java — Reusable Containers](https://java.testcontainers.org/features/reuse/)
- [Docker Blog — Running Testcontainers tests using GitHub Actions](https://www.docker.com/blog/running-testcontainers-tests-using-github-actions/)
- [Maven Failsafe Plugin — Rerun Failing Tests](https://maven.apache.org/plugins/maven-failsafe-plugin/examples/rerun-failing-tests.html)
- [Maven Failsafe Plugin — verify の failOnFlakeCount](https://maven.apache.org/surefire/maven-failsafe-plugin/verify-mojo.html#failOnFlakeCount)
- [Gradle — test-retry-gradle-plugin](https://github.com/gradle/test-retry-gradle-plugin)
- [Google Testing Blog — Flaky Tests at Google and How We Mitigate Them（2016）](https://testing.googleblog.com/2016/05/flaky-tests-at-google-and-how-we.html)
- OSS の CI 設定: apache/dolphinscheduler `.github/workflows/e2e.yml`、keycloak/keycloak `.github/workflows/ci.yml`、apache/seatunnel `.github/workflows/backend.yml`、apache/shardingsphere `.github/workflows/e2e-sql.yml`、apereo/cas `.github/workflows/functional-tests.yml`
