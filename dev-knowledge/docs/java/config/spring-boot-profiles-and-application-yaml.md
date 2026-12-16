---
title: Spring Boot のプロファイルは環境差に絞り値は環境変数やシークレットで渡す
sidebar_label: プロファイルと外部設定の渡し方
tags: [java, spring-boot, configuration, profiles, secrets]
---

## TL;DR

- `application.yml` には全環境の共通値と安全なデフォルトを書き、プロファイル（`application-prod.yml` など）には環境ごとに構成が変わる部分だけを書く。
- アクティブなプロファイルはファイルに書かず、環境変数 `SPRING_PROFILES_ACTIVE` やシステムプロパティで外から指定する。公式の how-to もこの形である。
- 接続先 URL やパスワードのような「値」はプロファイルを増やすのではなく、環境変数や `configtree:` でマウントしたファイルで上書きする。公式は秘密情報を環境変数に置く欠点も指摘しており、Kubernetes の Secret などはファイルでマウントして `spring.config.import` で読むのが公式の方法である。
- プロファイルは「環境のため」に使い、機能フラグやモック切り替えに使わない。細かいプロファイルが増えたら `spring.profiles.group` でまとめる。
- `.properties` と `.yml` は 1 アプリでどちらかに揃える（同じ場所にあると `.properties` が勝つ）。`spring.profiles.active` などはプロファイル固有のファイルには書けない。

## 背景・射程

- 対象: Spring Boot 4.2.0（2026-12-08 時点の最新）。
- アプリが読む設定キーの受け取り方は [@ConfigurationProperties の record にまとめる](./spring-boot-configuration-properties-record.md)、テスト用プロファイルの扱いは [テスト用のプロパティとプロファイル](../testing/spring-boot-test-properties-and-profiles.md) を参照。

## 判断軸・比較

### プロパティソースの優先順位

後に挙げたものほど優先される（抜粋）。

```text
1. SpringApplication のデフォルトプロパティ
2. @Configuration に付けた @PropertySource
3. 設定ファイル（application.yml など）
4. OS の環境変数
5. Java システムプロパティ
6. SPRING_APPLICATION_JSON
7. コマンドライン引数
8. テスト用プロパティ（@TestPropertySource、@DynamicPropertySource など）
```

設定ファイルの中では「jar 内の `application.yml` → jar 内のプロファイル固有ファイル → jar 外の `application.yml` → jar 外のプロファイル固有ファイル」の順に優先度が上がる。つまり、ファイルに書いたデフォルトを環境変数やコマンドライン引数で上書きできる。同じ成果物をどの環境にも配り、値だけ外から渡す、という運用がこの順序で成り立つ。

### 差分の置き場所

| 差分の種類 | 置き場所 | 例 |
| --- | --- | --- |
| 全環境で同じ値・安全なデフォルト | `application.yml` | Jackson の設定、タイムアウトの既定値 |
| 環境によって構成そのものが変わる | プロファイル固有のファイル / `on-profile` のドキュメント | 本番だけキャッシュを有効化、開発だけ SQL ログ |
| 環境ごとに違う値（接続先・ポート） | 環境変数・コマンドライン引数 | `SPRING_DATASOURCE_URL` |
| 秘密情報 | `configtree:` でマウントしたファイル、Vault など | Kubernetes Secret、Docker secrets |
| どのプロファイルを使うか | 環境変数 `SPRING_PROFILES_ACTIVE` | `SPRING_PROFILES_ACTIVE=prod` |

### プロファイルを何に使うか

- reflectoring.io（Tom Hombergs）は「プロファイルは環境のために使い、それ以外に使う前によく考えること」と述べ、機能フラグやモックと本物の切り替えにプロファイルを使うことを避けるよう勧めている。
- 公式ドキュメントにはプロファイルの数や使い方の指針は無い。ただし、細かいプロファイルを多数有効にする運用は「扱いにくくなる」として、まとめるための `spring.profiles.group` を用意している。

### OSS の実態（2026-12 時点、shallow clone して集計）

| リポジトリ | 形式 | プロファイル |
| --- | --- | --- |
| spring-petclinic | properties | mysql、postgres（DB の種類） |
| spring-petclinic-microservices | yml | docker、kubernetes（1 ファイル内の `on-profile`） |
| jhipster-sample-app | yml | dev、prod、tls ほか（`dev` はグループ） |
| halo | yaml | dev、mysql、postgresql ほか |
| apollo | 主に properties | github、mysql、h2、kubernetes ほか（`github` はグループ） |
| thingsboard | yml | プロファイルなし。`${ENV:default}` で環境変数から値を受ける |
| conductor | properties | プロファイルなし |

- プロファイルは環境（dev / prod / docker / kubernetes）か DB の種類に使われており、機能フラグ的な用途はほぼ見られなかった。
- `spring.profiles.group` を使うのは 10 リポジトリ中 3 つ、`spring.config.import` は Spring Cloud Config か Kubernetes のファイルマウントが主な用途だった。
- 形式は yml が 6、properties が 4 で、Spring 公式サンプル（petclinic、Modulith）は properties を使う。どちらが主流とは言い切れない。

## 指針

### 1. 共通値と環境差分を分ける

```yaml
# application.yml（共通・安全なデフォルト）
spring:
  application:
    name: order-service
  profiles:
    group:
      prod: ["prod-db", "prod-cache"]
server:
  shutdown: graceful
---
spring:
  config:
    activate:
      on-profile: "prod-cache"
  cache:
    type: redis
```

- 1 ファイル内で `---` 区切りにして `spring.config.activate.on-profile` で有効化する書き方と、`application-prod.yml` に分ける書き方はどちらも公式の機能である。差分が小さければ 1 ファイル、大きければファイルを分ける。
- `on-profile` には `"prod | staging"` のような式や、`on-cloud-platform: kubernetes` のような条件も書ける。
- `spring.profiles.active`・`include`・`group`・`default` はプロファイル固有のファイルや `on-profile` のドキュメントには書けない。
- 複数ドキュメントのファイルは `@PropertySource` や `@TestPropertySource` では読めない。

### 2. どのプロファイルを使うかは外から渡す

```bash
SPRING_PROFILES_ACTIVE=prod java -jar app.jar
```

- `application.yml` に `spring.profiles.active: dev` を書くと、本番で上書きし忘れたときに開発設定で動く。何も指定しないときは `default` プロファイルになるので、ローカル開発用の値は `application-default.yml`（または `spring.profiles.default` で名前を変えたもの）に置く方法もある。

### 3. 値は環境変数で上書きする

- 環境変数名は「`.` を `_` に、`-` を削除、大文字化」で決まる。`spring.datasource.url` は `SPRING_DATASOURCE_URL` になる。
- 公式リファレンスには twelve-factor への直接の言及は無いが、「同じアプリケーションコードを異なる環境で動かせる」ことを外部化設定の目的に挙げており、上の優先順位はこの運用を前提にしている。

### 4. 秘密情報はファイルでマウントして読む

公式は「環境変数に設定値を置くことには、特に値が秘密である場合に欠点がある」と述べ、Kubernetes の ConfigMap / Secret をボリュームとしてマウントし、ディレクトリ構造をキーとして読む `configtree:` を案内している。

```yaml
spring:
  config:
    import: "optional:configtree:/etc/config/*/"
```

- Docker secrets なら `optional:configtree:/run/secrets/` で同じように読める。
- `optional:` を付けるとファイルが無い環境（ローカル開発）でも起動できる。
- Spring Boot には設定値を暗号化する仕組みは無い。暗号化が要るなら Spring Cloud Vault などを使う。
- 4.1 から `spring.config.import` に `[encoding=utf-8]` を指定できる（`.properties` は指定しないと ISO-8859-1 で読まれる）。

### 5. 形式は 1 つに揃える

公式は「アプリ全体で 1 つの形式に揃えることを推奨する」としている。同じ場所に `.properties` と `.yml` があると `.properties` が優先されるので、混在は事故のもとになる。

## まとめ

`application.yml` は共通値、プロファイルは環境ごとの構成差分、値と秘密情報は環境変数やファイルマウントで外から渡す。プロファイルを値の差し替えや機能フラグに使い始めると組み合わせが爆発するので、環境の数だけに抑える。

## 参考（参照日: 2026-12-08。Spring Boot 4.2.0 のドキュメントソースで確認）

- [Spring Boot Reference — Externalized Configuration](https://docs.spring.io/spring-boot/reference/features/external-config.html)
- [Spring Boot Reference — Profiles](https://docs.spring.io/spring-boot/reference/features/profiles.html)
- [Spring Boot Reference — How-to: Properties and Configuration](https://docs.spring.io/spring-boot/reference/how-to/properties-and-configuration.html)
- [Spring Boot 4.1 Release Notes](https://github.com/spring-projects/spring-boot/wiki/Spring-Boot-4.1-Release-Notes)
- [reflectoring.io — One-Stop Guide to Profiles with Spring Boot](https://reflectoring.io/spring-boot-profiles/)
- OSS 実態の集計対象: [spring-petclinic](https://github.com/spring-projects/spring-petclinic)、[spring-petclinic-microservices](https://github.com/spring-petclinic/spring-petclinic-microservices)、[jhipster-sample-app](https://github.com/jhipster/jhipster-sample-app)、[halo](https://github.com/halo-dev/halo)、[apollo](https://github.com/apolloconfig/apollo)、[thingsboard](https://github.com/thingsboard/thingsboard)、[conductor](https://github.com/conductor-oss/conductor)
