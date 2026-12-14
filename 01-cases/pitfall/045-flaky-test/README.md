---
id: "045"
slug: flaky-test
title: 测试不稳定 / 并发测不出来（怎么测才可信）
angle: 本地全绿、上线炸，说明测试测的不是真实环境
layer: quality
stage: half
order: 45
principles: [testing, pitfalls, diagnosis]
---

# 045 · 测试不稳定 / 并发测不出来（怎么测才可信）

> **引用原理**：`15-测试策略`、`10-陷阱与失效模式`、`09-排查路径`
> **本篇是半留白**：四类失败模式与判据已给，修法与并发测试设计请先自己写。
> **核心反直觉结论**：**"偶发失败"不是测试的问题，是它在告诉你"这段代码有不确定行为"。** 团队的常见做法是重跑、加 `@Ignore`、加大超时——这等于把唯一能发现并发 bug 的信号关掉了。

---

## 现象（四类"不稳定"，原因完全不同）

```java
// ① 顺序依赖：单独跑绿、全量跑红
@Test void a() { repo.save(new User("tom")); }
@Test void b() { assertEquals(1, repo.count()); }   // 依赖 a 先跑

// ② 时间/随机不可控：月末必挂
if (LocalDate.now().getDayOfMonth() == 31) { ... }

// ③ 并发测不出来：单线程永远绿
@Test void deduct() { service.deduct(1); }          // 从没测过并发

// ④ 环境差异：H2 绿、MySQL 炸
// H2 支持 ON DUPLICATE KEY？隔离级别一样吗？
```

---

## 一、为什么错（机制层）

| 失败模式 | 根因 | 后果 |
|---|---|---|
| **顺序依赖** | 共享状态（DB/静态变量/文件）未隔离 | 全量跑红、单独跑绿 → 被当"偶发"忽略 |
| **时间/随机** | 直接调用 `now()` / `random()` | 特定时刻必挂 → 被当"环境问题" |
| **并发未测** | 只写单线程用例 | 超卖/重复插入上线才暴露（025/043） |
| **环境不同** | H2/SQLite 替代真实 DB | 方言差异上线才炸 |
| **异步未等待** | `@Async`/MQ 后立刻断言 | 加了 `sleep(1000)` 后"有时对"（[见 032](/cases/async-swallow)） |

**共同本质：测试里存在"你没控制住的变量"。**

---

## 二、判据：怎么区分"偶发"和"真 bug"

| 现象 | 结论 |
|---|---|
| 重跑就过，且**只在全量跑时红** | 顺序依赖（共享状态） |
| 重跑就过，**失败率约 1/N** | 并发/时序问题（真 bug 信号） |
| 特定日期/特定机器红 | 时间/环境依赖 |
| 加了 `sleep` 就过 | 异步未正确等待（不是修好了） |
| 只在 CI 红、本地绿 | 环境差异（时区/CPU 核数/H2） |

> **铁律：`@Ignore` 一个 flaky 测试，等于关闭一个 bug 探测器。**
> 正确做法是"隔离它并建 issue"，而不是静默跳过。

---

## 三、正确做法（先自己写，再看参考）

<details>
<summary>点开：五类修法 + 并发测试设计</summary>

**① 顺序依赖 → 每个测试独立**
- 每测试一事务并回滚（`@Transactional` on test）
- 或 Testcontainers 每次新建库
- 禁止用静态可变状态做测试数据

**② 时间 → 注入 `Clock`**
```java
// 反例
LocalDate.now();
// 正例
Clock clock = Clock.fixed(Instant.parse("2026-01-31T10:00:00Z"), ZoneOffset.UTC);
```
随机用固定种子（`new Random(42)`）。

**③ 异步 → 用可控等待，不用 sleep**
- `Awaitility.await().atMost(2, SECONDS).until(...)`
- 或把异步依赖注入为同步实现（测试时关掉异步）

**④ 环境 → Testcontainers 起真实 MySQL/Redis**
```java
@Container static MySQLContainer<?> mysql = new MySQLContainer<>("mysql:8.0");
```
代价：CI 需要 Docker；**收益是"本地绿=上线绿"**。

**⑤ 并发测试怎么测（最容易被跳过）**

| 方法 | 做法 | 适用 |
|---|---|---|
| **多线程同时打** | `CountDownLatch` 让 N 线程同时开始，各扣 1，断言成功数 ≤ 库存 | 超卖/超发（025、013） |
| **重复执行** | 同一用例执行 100 次，断言结果恒等 | 幂等（043） |
| **故障注入** | 让第 2 步抛异常，验证第 1 步被补偿 | 补偿逻辑（024） |
| **属性测试** | 随机输入 + 不变量断言（金额守恒、库存非负） | 计算类（022/023） |

```java
@Test
void casDeduct_should_never_oversell() throws Exception {
    int threads = 100, stock = 10, success = 0;
    CountDownLatch start = new CountDownLatch(1), done = new CountDownLatch(threads);
    for (int i = 0; i < threads; i++) {
        new Thread(() -> { start.await(); if (svc.deduct()) inc(); done.countDown(); }).start();
    }
    start.countDown(); done.await();
    assertThat(success).isLessThanOrEqualTo(stock);
}
```

</details>

## 四、为什么另一种"修正"不行

<details>
<summary>点开：常见误修</summary>

| 误修 | 为什么危险 |
|---|---|
| 加 `Thread.sleep(2000)` | 掩盖异步问题；CI 慢时仍会红 |
| 加大超时 | 只是把失败推后 |
| 加 `@Ignore` / 注释掉 | 关掉唯一的探测器（最坏选择） |
| 加 `@DirtiesContext` 重启上下文 | 慢 10 倍，且掩盖隔离问题 |
| 把所有测试改成"只测 happy path" | 覆盖率虚高，边界无保护 |
| 用 `@Transactional` 测试却断言"异步结果" | 异步线程看不到未提交数据 → 假失败 |

</details>

---

## 这道题的评分点

| 层级 | 表现 |
|---|---|
| 中级 | 会说"重跑一下/加 sleep" |
| 准高级 | 能按现象分类排序（顺序/并发/时间/环境） |
| 高级 | 知道 flaky = 真信号、会写并发与故障注入测试、会用 Clock/Testcontainers |

---

## 迁移提示

- 前端测试 flaky → 同源（时间、动画、异步未等待）
- 压测结果不稳定 → 环境抖动 + 未预热（先 warmup）
- 线上"偶发超时"→ 同一个思路：**先怀疑不确定性来源，而不是加大超时**

**遇到任何"有时对有时错"，先问：哪个变量没被控制住？**
