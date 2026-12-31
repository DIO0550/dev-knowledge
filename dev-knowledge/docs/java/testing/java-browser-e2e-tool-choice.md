---
title: Java プロジェクトの新規ブラウザ E2E はフロント側の Playwright が第一候補
sidebar_label: ブラウザ E2E のツール選定
tags: [java, testing, e2e-testing, playwright, selenium, selenide]
---

## TL;DR

- 新規でブラウザ E2E を書くなら Playwright が第一候補である。Thoughtworks Radar で Adopt、npm のダウンロード数でも Cypress・Selenium を大きく上回る。
- Java バックエンドの OSS でも、新しめのブラウザ E2E はフロントエンドと同じ場所に TypeScript の `@playwright/test`（または Cypress）で書く例が多い（camunda、keycloak の管理画面、JHipster の生成オプション）。
- Playwright for Java は API こそ同等だが、JUnit 連携（`@UsePlaywright`）がまだ experimental で、リトライ・シャーディング・HTML レポート・失敗時トレースといったテストランナー機能は `@playwright/test` にしかない。調査した OSS で採用例は見つからなかった。
- 既存の Java 製 Selenium 資産があるなら Selenium 4 を使い続けてよい。Selenium は活発にリリースが続いている。Testcontainers の `BrowserWebDriverContainer` でブラウザを起動し、失敗時の動画を残す構成が実績豊富である。
- Selenide は Selenium の待機と失敗時スクリーンショットを簡潔にする薄いラッパーで、活発だがコミュニティは Java 内に閉じている。

## 背景・射程

- 対象: バックエンドが Java / Spring Boot の Web アプリで、ブラウザ操作の E2E を少数書きたいケース。何をブラウザ E2E にするか（範囲）は「Java の E2E テストは API レベルの黒箱テストを主役にしブラウザ E2E は少数に絞る」の記事を参照。
- 2026-12-08 時点の最新版: Playwright for Java 1.65.2、Selenium 4.54.0、Selenide 7.19.3、Testcontainers 2.0.5。

## 判断軸・比較

### ツール比較

| 観点 | `@playwright/test`（TypeScript） | Playwright for Java | Selenium 4（Java） | Selenide |
| --- | --- | --- | --- | --- |
| 待機 | 自動待機（可視・安定・有効などを待つ）と自動リトライのアサーション | 同左 | 明示的な待機を自分で書く | 自動待機あり |
| テストランナー機能 | リトライ・並列ワーカー・シャーディング・HTML レポート・失敗時トレースが組み込み | なし。JUnit / Maven / Gradle で補う。トレースは `context.tracing().start/stop` を手で書く | なし。JUnit / TestNG で補う | 失敗時のスクリーンショットとページソースを自動保存 |
| JUnit 連携 | 不要 | `@UsePlaywright`（1.42 で追加、まだ experimental） | 自前 | JUnit 5 拡張あり |
| スレッド安全性 | ワーカープロセス単位で分離 | スレッド安全ではない。1 スレッド 1 インスタンス | セッションごとに分離 | Selenium に準拠 |
| ブラウザ・ドライバ管理 | 同梱ブラウザ | 同梱ブラウザ | Selenium Manager（4.6 から同梱）がドライバとブラウザを取得 | Selenium に準拠 |
| AI 連携の新機能 | Test Agents（planner / generator / healer）は Node 版のみ | 1.64〜1.65 でエージェント向けヘルパーが追加 | 公式ブログで AI エージェント活用を紹介 | 7.16 で MCP サーバーを追加 |

### 主流かどうかの裏付け

- Thoughtworks Technology Radar: Playwright を Adopt（2023-09）とし、チームの「定番のテストフレームワーク」と評価している。Selenide はレーダーに載っていない。
- npm のダウンロード数（JS 側の指標）: 2024-06 に Playwright が Cypress を抜いた（Checkly）。2026-02 時点で Playwright が週約 3,000 万、Cypress が約 640 万、selenium-webdriver が約 200 万という集計がある（TestDino。ページ内で数字の揺れがあるので概数として扱う）。
- Maven Central はダウンロード数を公開しておらず、Java 版どうしの定量比較はできなかった。
- OSS 17 リポジトリの実態（2026-12 の HEAD）:
  - Java の Selenium: apache/dolphinscheduler、thingsboard、keycloak（新旧 2 世代のテスト基盤とも Selenium 4）
  - JS 側の Playwright: camunda、keycloak の管理画面とアカウント画面
  - JS 側の Cypress: jhipster-sample-app、gravitee
  - Puppeteer: apereo/cas
  - Playwright for Java と Selenide: 採用例なし
- JHipster のジェネレーターは E2E の選択肢として Cypress と Playwright（`@playwright/test` 1.65.2）を提供している。

### 構成例: Testcontainers でブラウザを起動する（Selenium）

apache/dolphinscheduler の E2E は、アプリ一式を `ComposeContainer` で起動し、ブラウザも `BrowserWebDriverContainer` で起動して `RemoteWebDriver` から操作する。ホストのブラウザやドライバのバージョンに依存しないのが利点である。

```java
// dolphinscheduler と同じ Testcontainers 1.21 系の書き方
BrowserWebDriverContainer<?> browser =
    new BrowserWebDriverContainer<>(DockerImageName.parse("selenium/standalone-chrome"))
        .withRecordingMode(RECORD_FAILING, Path.of("build/videos").toFile(), MP4);
browser.start();
WebDriver driver = new RemoteWebDriver(browser.getSeleniumAddress(), new ChromeOptions());
```

- Testcontainers 2.0 ではアーティファクトが `testcontainers-selenium` になり、コンテナクラスはモジュールごとのパッケージ（`org.testcontainers.<module>`）へ移った。2.0 に上げるときは import を見直す。

- ホスト上で動くアプリにコンテナ内のブラウザからつなぐには、`Testcontainers.exposeHostPorts(port)` のあと `http://host.testcontainers.internal:<port>` を開く。
- Testcontainers に Java 向けの公式 Playwright モジュールはない（.NET と Node のコミュニティモジュールのみ）。

## 指針

1. ブラウザ E2E を新しく始めるなら、フロントエンドのリポジトリ（またはディレクトリ）に `@playwright/test` で書く。Java 側は docker compose か `bootTestRun` でアプリを起動するだけにし、CI では「アプリ起動 → Playwright 実行」の 2 ステップにする。リトライ・トレース・シャーディングが設定だけで手に入る。
2. チームが Java しか書かない、またはテストを Java のビルドに統合したい場合は Playwright for Java を選んでよい。ただしリトライは Surefire / Gradle、トレースの保存は JUnit 拡張で自前実装する前提で見積もる。`@UsePlaywright` が experimental である点も考慮する。
3. Selenium 4 の既存資産があるなら移行を急がない。Testcontainers でブラウザを起動し、失敗時の動画を CI のアーティファクトに残す構成にすると安定しやすい。
4. Selenium を素で書くのがつらいが Java に留まりたい場合は Selenide で待機とスクリーンショットを簡潔にする。
5. どのツールでも、対象は少数の重要なユーザージャーニーに限定する。ツール選定より本数の絞り込みのほうが安定性への効果が大きい。

## 参考（参照日: 2026-12-08）

- [Playwright for Java — Release notes](https://playwright.dev/java/docs/release-notes)
- [Playwright for Java — JUnit (experimental)](https://playwright.dev/java/docs/junit)
- [Playwright for Java — Test runners](https://playwright.dev/java/docs/test-runners)
- [Playwright for Java — Multithreading](https://playwright.dev/java/docs/multithreading)
- [Playwright for Java — Auto-waiting](https://playwright.dev/java/docs/actionability)
- [Playwright for Java — Trace viewer](https://playwright.dev/java/docs/trace-viewer-intro)
- [Playwright — Test Agents](https://playwright.dev/docs/test-agents)
- [Selenium — Selenium Manager](https://www.selenium.dev/documentation/selenium_manager/)
- [Selenium — WebDriver BiDi](https://www.selenium.dev/documentation/webdriver/bidi/)
- [Selenium Blog 2026](https://www.selenium.dev/blog/2026/)
- [Selenide](https://selenide.org/)
- [Selenide 7.18.0 リリース](https://selenide.org/2026/08/20/selenide-7.18.0/)
- [Testcontainers for Java — Webdriver Containers](https://java.testcontainers.org/modules/webdriver_containers/)
- [Testcontainers — Playwright modules](https://testcontainers.com/modules/playwright/)
- [Thoughtworks Technology Radar — Playwright](https://www.thoughtworks.com/en-us/radar/languages-and-frameworks/playwright)
- [Checkly — Playwright surpasses Cypress for downloads（2024-06）](https://www.checklyhq.com/blog/playwright-surpasses-cypress-for-downloads)
- [TestDino — Selenium market share（2026-02 時点の npm 集計）](https://testdino.com/blog/selenium-market-share/)
- [apache/dolphinscheduler — dolphinscheduler-e2e](https://github.com/apache/dolphinscheduler/tree/dev/dolphinscheduler-e2e)
