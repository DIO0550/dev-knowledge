---
title: Java の E2E テストは API レベルの黒箱テストを主役にしブラウザ E2E は少数に絞る
sidebar_label: E2E の主役は API 黒箱テスト
tags: [java, spring-boot, testing, e2e-testing, test-pyramid, integration-testing]
---

## TL;DR

- Java / Spring Boot の OSS で「E2E」と呼ばれているものの多くは、ブラウザ操作ではなく「アプリ全体を起動し、本物の DB などを Testcontainers で立てて HTTP で叩く」API レベルの黒箱テストである。
- テストピラミッドの原則（E2E は遅く壊れやすいので最小限、見つけたバグは下の層で再現する）は Fowler・Google・Spring 公式で一致しており、2026 年時点でも変わっていない。
- 層の切り方は「ユニット → スライス（`@WebMvcTest` 等）→ API 黒箱（`@SpringBootTest(RANDOM_PORT)` ＋ Testcontainers）→ 少数のブラウザ E2E」が主流。サービス間の整合はブラウザ E2E ではなく契約テスト（Spring Cloud Contract / Pact）で担保する。
- 大きなプラットフォーム系 OSS は、ビルド済みの Docker イメージを docker compose で丸ごと起動して叩く専用モジュール（`*-e2e`、`black-box-tests` など）を持ち、通常のビルドから切り離して CI の別ジョブで回す。

## 背景・射程

- 対象: Java 17 以降・Spring Boot 4.x（2026-12 時点の最新は 4.2.0）。3.x 系は OSS サポートが終了している。
- 「E2E テスト」という言葉は人によって指す範囲が違う。ブラウザを自動操作するテストだけを指す人もいれば、HTTP API を外から叩くテストも含める人もいる。範囲を決めないまま「E2E を書こう」とすると、遅くて壊れやすいブラウザテストが増えがちになる。
- 本記事では用語と層の切り方を整理し、どこに何を書くべきかの指針を示す。API E2E の具体的な書き方、ブラウザ E2E のツール選定、CI での安定化はそれぞれ別記事に分けた。

## 判断軸・比較

### 用語の整理

Fowler の bliki の定義を使うと、テストの「広さ」を次のように区別できる。

| 用語 | 定義 | Spring Boot での対応 |
| --- | --- | --- |
| BroadStackTest（E2E、full-stack test） | 大きなアプリケーションの大部分を動かすテスト | `@SpringBootTest(RANDOM_PORT)` で全体を起動し、本物の DB 等とつないで HTTP で叩く／ブラウザで操作する |
| SubcutaneousTest | UI のすぐ下から叩くテスト。UI テストより速いが UI 側のロジックは検証できない | MockMvc や `RestTestClient` の MockMvc モードでコントローラ以下を叩く |
| ComponentTest | 対象を一部に限定し、内部インターフェースとテストダブルで切り離すテスト | `@WebMvcTest` や `@DataJpaTest` などのスライステスト |

### 主要な出典が言っていること

- Fowler「TestPyramid」（2012）: UI を通した E2E は「壊れやすく、書くのが高く、実行に時間がかかる」。高レベルのテストでバグが見つかったら、まずユニットテストで再現する。
- Ham Vocke「The Practical Test Pyramid」（2018）: サンプルアプリそのものが Spring Boot で、ブラウザ E2E に Selenium、REST の E2E に REST Assured を使っている。E2E は「悪名高いほど flaky」なので、価値の高いユーザージャーニーだけに絞り最小限にする。「テストはピラミッドのできるだけ下に押し下げる」。
- Google Testing Blog「Just Say No to More End-to-End Tests」（2015）: E2E はフィードバックが遅く、flaky で、原因の切り分けがつらい。出発点の目安として unit / integration / E2E を 70 / 20 / 10 にする案を示している。
- Spring Framework 公式（MockMvc と HtmlUnit の章）: E2E の欠点としてデータ準備の手間、遅さ、並列化しにくさ、生成 ID やタイムスタンプの検証の難しさを挙げ、細かい検証は速いテストへ移し「単純なワークフローを確かめる少数の本物の E2E」を残すよう勧めている。
- Thoughtworks Technology Radar: Component testing を Adopt（2024-10）とし、ブラウザ E2E ではなくコンポーネントテストに重心を置くよう勧めている。Playwright は E2E 用の定番として Adopt（2023-09）。

### OSS の実態（2026-12 時点の HEAD を 17 リポジトリ調査）

| パターン | 例 | 中身 |
| --- | --- | --- |
| アプリ内の API 黒箱テスト | spring-petclinic、start.spring.io、jhipster-sample-app | `@SpringBootTest(RANDOM_PORT)` ＋ `RestTestClient` / `RestClient` ＋ Testcontainers（`@ServiceConnection`） |
| 専用 E2E モジュール（API） | apache/shardingsphere `test/e2e`、apache/seatunnel `seatunnel-e2e`、apache/dolphinscheduler `dolphinscheduler-api-test`、conductor `e2e/` | ビルド済みイメージを Testcontainers の `ComposeContainer` / `GenericContainer` や `docker compose up` で起動し、HTTP クライアントや SDK で叩く |
| 専用 E2E モジュール（ブラウザ） | apache/dolphinscheduler `dolphinscheduler-e2e`、thingsboard `msa/black-box-tests`、keycloak `tests` | Java の Selenium。ブラウザも Testcontainers の `BrowserWebDriverContainer` で起動する例がある |
| フロント側の JS で書くブラウザ E2E | jhipster-sample-app（Cypress）、camunda と keycloak 管理画面（`@playwright/test`）、apereo/cas（Puppeteer） | バックエンドは Java、ブラウザ E2E はフロントエンドと同じリポジトリに TypeScript / JavaScript で置く |
| 自動 E2E なし | halo、mall、ruoyi-vue-pro | スライス／インメモリ DB のテストのみ |

読み取れる傾向は次のとおり。

- ブラウザ E2E を持つのは調査対象の約半数で、持っていても API レベルのテストのほうが厚い。
- 本物の依存の用意は Testcontainers が大半を占める。システム全体を起動する場合は、プロジェクトの docker compose ファイルをそのまま `ComposeContainer` に渡す形が多い。
- 実行は通常のビルドから切り離している。Maven Failsafe の `*IT` 命名、別モジュール、デフォルト skip のプロパティ（`-DskipIT=false` 等）、夜間ジョブなどを使う。

### サービス間の整合は契約テストで見る

マイクロサービス構成で「全サービスを立てて E2E」をやると、デプロイ・環境占有・遅さ・デバッグの難しさが一気に来る。Spring Cloud Contract の公式ドキュメントもこの問題を正面から挙げ、消費者駆動契約（CDC）で生成したスタブ（既定は WireMock）をプロデューサー側で検証する方式を勧めている。Pact JVM も同じ位置づけである。全サービス結合の E2E は、ヘルスチェック程度のスモークテストに留める例が多い（spring-petclinic-microservices は Helm の test フックで curl するだけ）。

## 指針

1. 「E2E」はまず API レベルの黒箱テストとして書く。`@SpringBootTest(webEnvironment = RANDOM_PORT)` でアプリを起動し、DB やメッセージブローカーは Testcontainers で本物を立て、外部 API は WireMock でスタブする。
2. ブラウザ E2E は、ログイン → 主要操作 → 結果確認のような価値の高いユーザージャーニー数本に絞る。画面ごとの入力チェックなどは下の層に押し下げる。
3. E2E で見つかったバグは、修正前に下の層（ユニット／スライス）で再現テストを書く。E2E を増やして守らない。
4. 複数サービスの整合は契約テストに任せ、全サービス結合はスモークテストに留める。
5. E2E は通常の `test` とは別のタスク・別モジュールに分け、CI で並列ジョブや夜間ジョブとして回す。

## まとめ

Java の E2E は「アプリ全体＋本物の依存を立てて HTTP で叩く」API 黒箱テストを主役にし、ブラウザ E2E は少数のユーザージャーニーに絞る。これは一次資料の原則と、2026 年時点の主要 OSS の実態の両方に一致する。

## 参考（参照日: 2026-12-08）

- [Martin Fowler — TestPyramid](https://martinfowler.com/bliki/TestPyramid.html)
- [Martin Fowler — BroadStackTest](https://martinfowler.com/bliki/BroadStackTest.html)
- [Martin Fowler — SubcutaneousTest](https://martinfowler.com/bliki/SubcutaneousTest.html)
- [Martin Fowler — ComponentTest](https://martinfowler.com/bliki/ComponentTest.html)
- [Ham Vocke — The Practical Test Pyramid](https://martinfowler.com/articles/practical-test-pyramid.html)
- [Google Testing Blog — Just Say No to More End-to-End Tests](https://testing.googleblog.com/2015/04/just-say-no-to-more-end-to-end-tests.html)
- [Spring Framework Reference — MockMvc and HtmlUnit: Why HtmlUnit Integration?](https://docs.spring.io/spring-framework/reference/testing/mockmvc/htmlunit/why.html)
- [Spring Cloud Contract — Introducing Spring Cloud Contract](https://docs.spring.io/spring-cloud-contract/reference/getting-started/introducing-spring-cloud-contract.html)
- [Pact — JVM implementation guide](https://docs.pact.io/implementation_guides/jvm)
- [Thoughtworks Technology Radar — Component testing](https://www.thoughtworks.com/radar/techniques/component-testing)
- [Thoughtworks Technology Radar — Playwright](https://www.thoughtworks.com/en-us/radar/languages-and-frameworks/playwright)
- [endoflife.date — Spring Boot（サポート期間）](https://endoflife.date/spring-boot)
- OSS 調査対象（いずれも GitHub）: spring-projects/spring-petclinic、spring-petclinic/spring-petclinic-microservices、spring-io/start.spring.io、jhipster/jhipster-sample-app、apache/dolphinscheduler、apache/shardingsphere、apache/seatunnel、thingsboard/thingsboard、keycloak/keycloak、camunda/camunda、apereo/cas、conductor-oss/conductor、alibaba/nacos、gravitee-io/gravitee-api-management、halo-dev/halo、macrozheng/mall、YunaiV/ruoyi-vue-pro
