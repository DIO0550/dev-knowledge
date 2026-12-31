---
title: コンテナの JVM ヒープは既定 25% のため比率指定か Buildpacks 計算機で決める
sidebar_label: コンテナ環境の JVM メモリ設定
tags: [java, jvm, memory, gc, docker, kubernetes]
---

## TL;DR

- 今の JDK（10 以降、cgroup v2 は 15 以降）はコンテナのメモリ上限を読む。ただし最大ヒープの既定は上限の 25%（`MaxRAMPercentage=25`）なので、1GiB のコンテナでも最大ヒープは 256MB にしかならない。何も指定しないと、上限の 4 分の 3 が使われないまま、ヒープ不足の `OutOfMemoryError` が起きうる。
- 決め方は 3 通りある。`-Xmx` で固定する、`-XX:MaxRAMPercentage` で比率にする、Paketo Buildpacks（`spring-boot:build-image`）のメモリ計算機に任せる。どれが主流かは界隈で割れていて、実際の OSS でも 3 通りとも使われている。コンテナの上限と連動するのは後の 2 つだ。
- ヒープを上限の 100% にはしない。Metaspace、JIT のコードキャッシュ、スレッドスタック、ダイレクトバッファ、GC の管理領域はヒープの外にある。比率で決めるなら 50〜75% が目安になる。Buildpacks の計算機は、これらを差し引いた残りをヒープにする。
- GC は JDK 26 までは自動で選ばれ、CPU が 2 未満かメモリが約 1.75GB 未満だと Serial GC になる。小さいコンテナで気づかずに Serial GC になっていることがある。JDK 27 では JEP 523 で常に G1 が選ばれるようになった。
- Kubernetes で `OOMKilled`（終了コード 137）になったら、ヒープ以外も含めたプロセス全体が上限を超えている。`java.lang.OutOfMemoryError` ならヒープが足りないかリークしている。この 2 つは原因も対策も別だ。

## 概要・対象

- 対象：HotSpot JVM（OpenJDK・Temurin など）の JDK 21〜27、Linux のコンテナ（Docker・Kubernetes）で動かす Spring Boot アプリ。
- 扱うのは JVM の起動オプションの側だ。アプリの設計の側（Bean のスコープやキャッシュの持ち方）は [Bean のスコープと寿命から見たメモリ](../design/spring-bean-scope-lifetime-and-memory.md) を参照。
- 既定値は JDK のソース（`gc_globals.hpp`、`arguments.cpp`、`gcConfig.cpp`）のタグ `jdk-21+35`・`jdk-25+36`・`jdk-26-ga` で確認した。

## 仕組み・仕様

### JVM がメモリ上限をどう読むか

- `-XX:+UseContainerSupport` は JDK 10 から既定で有効で、cgroup のメモリ上限と CPU 上限を「マシンのメモリと CPU」として扱う。cgroup v2 への対応は JDK 15 で入り、11.0.16 と 8u372 にもバックポートされている。
- 最大ヒープは、読み取ったメモリ量に次の比率を掛けて決まる。

| フラグ | 既定値 | 意味 |
| --- | --- | --- |
| `MaxRAMPercentage` | 25.0 | 最大ヒープ＝メモリ × 25% |
| `MinRAMPercentage` | 50.0 | メモリがごく小さい環境（約 250MB 未満）では、こちらの比率を最大ヒープに使う |
| `InitialRAMPercentage` | JDK 25 まで 1.5625、JDK 26 から 0 | 初期ヒープの比率。JDK 26 の JDK-8371986 で既定値がなくなり、初期ヒープは JVM が小さく決めるようになった |

`MinRAMPercentage` は名前に反して「最小ヒープ」ではない。`arguments.cpp` は、メモリ × `MinRAMPercentage` が既定の `MaxHeapSize`（64bit で約 124MB）を下回る小さな環境でだけ、この比率で最大ヒープを決める。

```text
コンテナのメモリ上限    何も指定しないときの最大ヒープ
256MiB                 64MiB   （25%）
512MiB                 128MiB  （25%）
1GiB                   256MiB  （25%）
4GiB                   1GiB    （25%）
```

実際の値はコンテナの中で確かめられる。

```bash
# JVM が認識したコンテナの上限
java -XshowSettings:system -version

# 決まった最大ヒープと GC
java -XX:+PrintFlagsFinal -version | grep -E ' MaxHeapSize | UseG1GC | UseSerialGC '
```

### ヒープの外で使うメモリ

コンテナの上限に効くのはプロセス全体のメモリ（RSS）だ。ヒープ以外に次の領域がある。

| 領域 | フラグ | 既定 | 目安 |
| --- | --- | --- | --- |
| Metaspace（クラスのメタデータ） | `-XX:MaxMetaspaceSize` | 上限なし | Spring Boot アプリで 100〜200MB 程度。ロードするクラス数で決まる |
| コードキャッシュ（JIT の結果） | `-XX:ReservedCodeCacheSize` | 240MB（予約） | 予約量で、実際に使う量はもっと少ない |
| スレッドスタック | `-Xss` | 1MB／スレッド（Linux x64） | プラットフォームスレッドの数 × 1MB。Tomcat の既定の最大は 200 スレッド |
| ダイレクトバッファ | `-XX:MaxDirectMemorySize` | 最大ヒープと同じ | Netty などが使う |
| GC の管理領域・JVM 内部 | なし | GC の種類とヒープの大きさによる | G1 はヒープの数 % |

仮想スレッドのスタックは、プラットフォームスレッドと違ってヒープ上のオブジェクトとして保存される（JEP 444）。仮想スレッドを有効にすると、スタックの分のメモリがヒープの外からヒープの中に移る。

ヒープの外の内訳は Native Memory Tracking で見られる。

```bash
# 起動時に有効にしておく（少しオーバーヘッドがあるので常用はしない）
java -XX:NativeMemoryTracking=summary -jar app.jar

# 実行中のプロセスの内訳
jcmd <pid> VM.native_memory summary
```

### GC の自動選択

`gcConfig.cpp` は、`os::is_server_class_machine()` が真なら G1、偽なら Serial GC を選ぶ。判定の条件は「CPU が 2 個以上、かつメモリが 2GB − 256MB 以上」だ。

```text
JDK 21〜26 の自動選択
CPU 1 個のコンテナ、またはメモリ 1.75GB 未満   → Serial GC
CPU 2 個以上、かつメモリ 1.75GB 以上           → G1 GC

JDK 27（JEP 523）
どの環境でも                                    → G1 GC
```

Kubernetes で `limits.cpu: "1"` にしていると、JDK 26 までは Serial GC になる。小さなヒープなら Serial GC は悪い選択ではないが、意図せずそうなっていることが多い。G1 を使いたいなら `-XX:+UseG1GC` を明示する。停止時間を短くしたい大きなヒープでは ZGC（`-XX:+UseZGC`）も候補になる。ZGC は JDK 23 で世代別が既定になり、JDK 24 で世代別でないモードが削除された。

## 使いどころ・注意点

### 同じアプリで 4 つの指定方法を比べる

メモリ上限 1GiB のコンテナで、同じ Spring Boot の Web アプリを動かす場合を比べる。

#### ❌ 1. 何も指定しない

```dockerfile
FROM eclipse-temurin:25-jre
COPY app.jar /app/app.jar
ENTRYPOINT ["java", "-jar", "/app/app.jar"]
```

最大ヒープは 256MiB になる。残りの約 768MiB のうちヒープの外で使うのは 300〜500MiB 程度なので、数百 MiB が使われないまま余る。負荷が上がるとヒープが先に足りなくなる。

#### 2. -Xmx で固定する

```dockerfile
ENV JAVA_TOOL_OPTIONS="-Xms768m -Xmx768m"
```

```yaml
# Kubernetes 側の上限
resources:
  limits:
    memory: 1Gi
```

分かりやすいが、コンテナの上限とヒープの値を 2 か所で管理することになる。上限を 512Mi に下げてヒープを直し忘れると、ヒープだけで上限を超えて `OOMKilled` になる。1GiB に対して 768MiB はヒープの外の余裕が 256MiB しかなく、上の表の目安からするときつい。

#### ✅ 3. 比率で決める

```dockerfile
ENV JAVA_TOOL_OPTIONS="-XX:MaxRAMPercentage=70 -XX:InitialRAMPercentage=70"
```

最大ヒープはコンテナの上限に連動するので、上限を変えてもヒープが自動で追従する。1GiB なら約 717MiB になる。

- `InitialRAMPercentage` を最大と揃えると、ヒープの伸び縮みが起きず、起動直後の GC も減る。代わりに起動直後からヒープを確保する。メモリを確保したまま使い続けるサーバーなら揃える派が多いが、JDK 26 は逆に初期ヒープを小さくする方向に既定値を変えた。どちらを取るかは、起動時間とメモリの確保のどちらを優先するかで決める。
- 比率はヒープの外の大きさで調整する。スレッドが多い、Netty を使う、クラスが多い、といったアプリでは 50〜60% に下げる。
- `JAVA_TOOL_OPTIONS` は JVM が自分で読む環境変数なので、`ENTRYPOINT` の書き方に関係なく効く。起動ログに `Picked up JAVA_TOOL_OPTIONS:` と出るので、効いたかを確かめられる。

#### ✅ 4. Buildpacks のメモリ計算機に任せる

```bash
./mvnw spring-boot:build-image
# または
./gradlew bootBuildImage
```

Spring Boot の `build-image` が使う Paketo Buildpacks は、起動時にメモリ計算機を動かし、結果を `JAVA_TOOL_OPTIONS` に追加する。式は次のとおりだ（libjvm のソースで確認）。

```text
最大ヒープ = コンテナの上限 − ヒープ外の合計 − ヘッドルーム

ヒープ外の合計 = ダイレクトメモリ 10MB
              + Metaspace（14MB ＋ 推定ロードクラス数 × 5,800 バイト）
              + コードキャッシュ 240MB
              + スレッドスタック 1MB × 250 スレッド

例（試算）：上限 1GiB、ロードクラス 2 万個
          Metaspace ≒ 14MB + 116MB = 130MB
          最大ヒープ ≒ 1024 − (10 + 130 + 240 + 250) ≒ 394MiB
```

ヒープの外を予約量で多めに見積もるので、OOMKilled にはなりにくい一方、ヒープは比率で決めるより小さくなりやすい。次の環境変数で調整できる。

```yaml
env:
  - name: BPL_JVM_THREAD_COUNT   # 想定するスレッド数（既定 250。リアクティブなアプリは 50）
    value: "100"
  - name: BPL_JVM_HEAD_ROOM      # JVM の外に残す割合（%、既定 0）
    value: "5"
```

仮想スレッドを有効にしてプラットフォームスレッドが減るなら、`BPL_JVM_THREAD_COUNT` を下げるとその分がヒープに回る。

### OSS の実態（界隈で割れる）

2026-12 時点の既定ブランチで、起動スクリプト・Dockerfile・ビルド設定を確認した。

| リポジトリ | ヒープの決め方 | GC |
| --- | --- | --- |
| YunaiV/ruoyi-vue-pro | Dockerfile とデプロイスクリプトで `-Xms512m -Xmx512m` に固定 | 自動選択 |
| apache/dolphinscheduler | `-Xms1g -Xmx1g` に固定。Docker では `-XX:-UseContainerSupport` でコンテナ検出を無効にしている | 自動選択 |
| jhipster/jhipster-sample-app | docker-compose で `_JAVA_OPTIONS=-Xmx512m -Xms256m` | 自動選択 |
| halo-dev/halo | 何も指定しない（`JVM_OPTS` は空）。CDS で起動を速くしている | 自動選択 |
| thingsboard/thingsboard | ヒープは指定しない | `-XX:+UseG1GC -XX:MaxGCPauseMillis=500` を明示 |
| odrotbohm/spring-restbucks | `spring-boot:build-image`（Buildpacks の計算機） | 自動選択 |

- 中国発の業務系 OSS（ruoyi-vue-pro、dolphinscheduler）は、物理サーバーや VM での運用と同じ感覚で `-Xmx` を固定する形が多い。
- Spring チームの周辺（restbucks）は、Spring Boot が標準で用意している `build-image`（Buildpacks）に任せている。
- 比率（`MaxRAMPercentage`）での指定は、今回見た OSS には見当たらなかった。ただし Kubernetes 向けの解説や Microsoft・Red Hat などのガイドでは、比率での指定が広く勧められている。アプリ本体の OSS は環境を決め打ちしないので、ヒープの指定を利用者に任せていることが多い。
- dolphinscheduler のように `-XX:-UseContainerSupport` にすると、ヒープは `-Xmx` で決まるが、CPU 数もホストの値で見えるようになる。その結果、GC やスレッドプールのスレッド数がコンテナの CPU 上限より多く作られる。コンテナ検出は無効にしない方がよい。

### OOMKilled と OutOfMemoryError を分けて考える

| 症状 | 何が上限を超えたか | 見るところ | 対策 |
| --- | --- | --- | --- |
| Pod が `OOMKilled`、終了コード 137 | プロセス全体（ヒープ＋ヒープ外）がコンテナの上限を超えた | `VM.native_memory summary`、RSS の推移 | ヒープの比率を下げる、スレッド数を減らす、上限を上げる |
| `java.lang.OutOfMemoryError: Java heap space` | ヒープが足りない | ヒープダンプ、GC ログ | リークを探す。リークでなければヒープを増やす |
| `OutOfMemoryError: Metaspace` | クラスのメタデータ | ロードクラス数 | クラスローダのリークを疑う |

`OutOfMemoryError` のあとも半端な状態で動き続けるのを避けるため、次のフラグを付けておくとよい。プロセスが落ちれば Kubernetes が再起動し、ダンプから原因を調べられる。

```bash
-XX:+ExitOnOutOfMemoryError -XX:+HeapDumpOnOutOfMemoryError -XX:HeapDumpPath=/dumps
```

### 指針

- コンテナでは、ヒープを `-XX:MaxRAMPercentage` か Buildpacks の計算機で決め、コンテナの上限と連動させる。`-Xmx` で固定するなら、上限を変えるたびに必ず一緒に直す。
- 比率は 70% 前後から始め、`VM.native_memory summary` と RSS を見て調整する。100% にはしない。
- JDK 26 以前で CPU 1 個や 1.75GB 未満のコンテナに載せるなら、GC を明示する。
- `-XX:-UseContainerSupport` は使わない。
- Kubernetes ではメモリの `requests` と `limits` を同じ値にしておくと、ヒープが前提にしたメモリを確実に使える。

## まとめ

コンテナの JVM は上限を読むが、ヒープはその 25% しか使わない。ヒープは比率か Buildpacks で上限に連動させ、ヒープの外の分を残しておく。OOMKilled とヒープの OOM は原因が別なので、見る場所を分ける。

## 参考（参照日: 2026-12-12）

- [OpenJDK ソース — gc_globals.hpp（MaxRAMPercentage などの既定値）](https://github.com/openjdk/jdk/blob/master/src/hotspot/share/gc/shared/gc_globals.hpp)
- [OpenJDK ソース — gcConfig.cpp（GC の自動選択）](https://github.com/openjdk/jdk/blob/master/src/hotspot/share/gc/shared/gcConfig.cpp)
- [JDK-8371986: Remove the default value of InitialRAMPercentage](https://bugs.openjdk.org/browse/JDK-8371986)
- [JDK 26 の運用向けリリースノート解説（inside.java）](https://inside.java/2026/03/02/jdk-26-rn-ops/)
- [JEP 523: Make G1 the Default Garbage Collector in All Environments](https://openjdk.org/jeps/523)
- [JEP 444: Virtual Threads](https://openjdk.org/jeps/444)（仮想スレッドのスタックはヒープに置かれる）
- [Paketo Buildpacks — Java Buildpack Reference（メモリ計算機）](https://paketo.io/docs/reference/java-reference)
- [paketo-buildpacks/libjvm（計算機のソース）](https://github.com/paketo-buildpacks/libjvm)
- [Spring Boot Reference — Cloud Native Buildpacks](https://docs.spring.io/spring-boot/reference/packaging/container-images/cloud-native-buildpacks.html)
- [dolphinscheduler の API サーバー起動スクリプト](https://github.com/apache/dolphinscheduler/blob/dev/dolphinscheduler-api/src/main/bin/start.sh)
- [ruoyi-vue-pro の Dockerfile](https://github.com/YunaiV/ruoyi-vue-pro/blob/master/yudao-server/Dockerfile)
