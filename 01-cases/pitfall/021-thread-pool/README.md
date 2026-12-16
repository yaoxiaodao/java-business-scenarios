---
id: "021"
slug: thread-pool
title: 线程池参数与打满排查
angle: 无界队列是最贵的错误——它让拒绝策略永远不触发
layer: runtime
stage: half
order: 21
principles: [pitfalls, diagnosis, tradeoff, backpressure, stability-kit, concurrency, dependency]
---

# 021 · 线程池参数与打满排查

> **引用原理**：`10-陷阱与失效模式`、`09-排查路径`
> **本篇是半留白**：错误写法与后果已给，参数推导与排查步骤请先自己写再展开。
> **核心反直觉结论**：线程池的七个参数里，**队列**是最容易出事却最少被讨论的——用 `LinkedBlockingQueue()` 不给容量，等于把 OOM 风险塞进队列，还顺手关掉了拒绝策略。

---

## 现象与错误写法

```java
// 错误 1：无界队列 + 固定线程数
ThreadPoolExecutor pool = new ThreadPoolExecutor(
    10, 10, 0L, TimeUnit.SECONDS,
    new LinkedBlockingQueue<>()          // ← 无界！任务会一直堆到 OOM
);

// 错误 2：Executors 的快捷方法
Executors.newFixedThreadPool(10);         // 同上
Executors.newCachedThreadPool();          // 最大线程数 Integer.MAX_VALUE，可能创建几万线程
Executors.newSingleThreadExecutor();      // 同上无界队列

// 错误 3：@Async 用默认执行器
@Async                                     // ← 用 Spring 默认的 SimpleAsyncTaskExecutor，每次新建线程
public void notifyUser(...) { ... }
```

---

## 一、为什么错（机制层）

`ThreadPoolExecutor` 的调度顺序是固定的，很多人记错了：

```
1. 核心线程没满 → 创建核心线程执行
2. 核心线程满了 → 任务进队列排队
3. 队列满了 → 才创建非核心线程（直到 maximumPoolSize）
4. 线程也满了 → 触发拒绝策略
```

**关键推论：队列无界 → 第 3 步永远到不了 → `maximumPoolSize` 和拒绝策略全部失效。**

于是你得到的是"10 个线程慢慢消化无限堆积的任务"：延迟无限增长，内存持续上涨，最终 OOM。**而且它看起来"很稳定"——没有报错，只是越来越慢。**

---

## 二、什么时候必现

| 错误 | 必现条件 |
|---|---|
| 无界队列 | 只要上游速度持续 > 消费速度，就一定堆积（不是概率） |
| `newCachedThreadPool` | 只要流量有突发，就可能创建上万线程 → `unable to create native thread` |
| `@Async` 默认执行器 | 每次调用新建线程，高 QPS 下线程数爆炸 |
| 线程池未隔离 | 一个慢任务（如导出）会占满所有线程，把核心业务饿死 |

**为什么测试没问题**：测试流量小，队列里从来没有堆积。

---

## 三、参数怎么推导（先自己写，再看参考）

<details>
<summary>点开：参考推导</summary>

**1. 线程数：按任务类型定，不是拍脑袋**

| 任务类型 | 经验公式 | 说明 |
|---|---|---|
| CPU 密集 | `N + 1` | N = 核数（或容器 limit） |
| IO 密集 | `N × (1 + 等待时间/计算时间)` | 等待占比越高，线程越多 |
| 混合 | 拆成两个池 | 不要混在一起 |

**2. 队列容量：必须有限，且要和"可接受延迟"对齐**

```
队列容量 ≈ 可接受排队时长 × 消费速率
```
例：允许排队 2 秒，消费速率 500/s → 容量 ≈ 1000。超出就该拒绝，而不是继续堆。

**3. 拒绝策略：按业务选**

| 策略 | 行为 | 适用 |
|---|---|---|
| `AbortPolicy`（默认） | 抛 `RejectedExecutionException` | 核心业务：快速失败，让上游知道 |
| `CallerRunsPolicy` | 由提交线程执行 | **天然的反压**：拖慢上游，但不会丢任务 |
| `DiscardPolicy` | 静默丢弃 | 埋点/日志等可丢场景（**必须显式选，不能默认**） |
| `DiscardOldestPolicy` | 丢最老的 | 只关心最新状态（如行情） |

**4. 命名与监控（最容易被忽略）**
- 自定义 `ThreadFactory` 起名（`order-sync-1`）→ 出问题时 `jstack` 一眼认出是谁
- 监控四项：`active`、`queue.size`、`completedTaskCount`、`rejectedCount`
- **没有监控的线程池 = 黑盒**

**结论：标准写法**

```java
new ThreadPoolExecutor(
    8, 16, 60L, TimeUnit.SECONDS,
    new ArrayBlockingQueue<>(1000),           // 有界
    new NamedThreadFactory("order-async"),    // 有名字
    new ThreadPoolExecutor.CallerRunsPolicy() // 有反压
);
```

</details>

## 四、打满了怎么排查（先自己写，再看参考）

<details>
<summary>点开：排查步骤</summary>

**T0 止血**：摘掉问题实例 / 关掉非核心任务提交 / 临时调大队列（争取时间但会加重堆积，慎用）

**T1 分流**：线程在干什么？

```bash
jstack <pid> | grep -A 20 'order-async'   # 按线程名过滤（所以命名很重要）
```

按状态统计：

```bash
jstack <pid> | grep 'java.lang.Thread.State' | sort | uniq -c
```

| 状态占比 | 结论 |
|---|---|
| 多数 `RUNNABLE` + 在业务方法 | CPU 型：任务本身慢（[见 016](/cases/cpu-100)） |
| 多数 `WAITING` 在 `SocketInputStream.read` | 等下游无超时 → 加超时 |
| 多数 `BLOCKED` 在同一把锁 | 锁竞争 → 缩小临界区 |
| 多数 `TIMED_WAITING` 在 `take/poll` | 池空闲？那"打满"是假警报（看的是队列长度不是活跃数） |

**T2 根因（按频率）**
1. 下游变慢 + 没有超时 → 线程全被占住
2. 队列无界 → 堆积被掩盖，直到 OOM
3. 线程池未隔离 → 一个慢功能拖垮全部
4. 任务里有阻塞调用（同步 RPC、`Thread.sleep`、等锁）

**T3 预防**
- 每个外部调用设超时（这是最重要的一条）
- 不同业务用不同池（隔离）
- 队列有界 + 显式拒绝策略
- 队列长度与拒绝数进告警

</details>

---

## 这道题的评分点

| 层级 | 表现 |
|---|---|
| 中级 | 能说"核心线程数、最大线程数、队列" |
| 准高级 | 能说出"队列满了才创建非核心线程"这个顺序，并知道无界队列的后果 |
| 高级 | 能按 IO/CPU 推导参数、会选拒绝策略、会做隔离、会用线程名排查 |

---

## 迁移提示

同一个"排队 + 无限堆积"机制会咬：

- MQ 消费者线程池（堆积到 lag 无限增长）
- HTTP 连接池（Tomcat `maxThreads` + `acceptCount`）
- DB 连接池（等待队列）
- 定时任务调度（同一任务堆积）

**遇到任何"池"，先问三句：队列有界吗？拒绝策略是什么？有没有超时和隔离？**
