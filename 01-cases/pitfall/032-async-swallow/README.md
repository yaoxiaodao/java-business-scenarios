---
id: "032"
slug: async-swallow
title: "@Async 吞异常与线程池失控"
angle: 异步方法抛出的异常，默认没人接
layer: runtime
stage: half
order: 32
principles: [pitfalls, diagnosis, async]
---

# 032 · `@Async` 吞异常与线程池失控

> **引用原理**：`10-陷阱与失效模式`、`09-排查路径`
> **本篇是半留白**：错误写法与机制已给，修正与排查请先自己写。
> **核心反直觉结论**：`@Async` 把异常从"调用栈"搬到了"另一个线程"——**调用方永远看不到**。所以它既会让失败静默，又常常因为 self-invocation 而根本没生效。

---

## 现象（两种都常见）

**现象 A · 静默失败**

```java
@Async
public void sendSms(Long userId) {
    throw new RuntimeException("短信通道超时");   // 异常被吞，只出现在日志里（甚至不出现）
}

// 调用方
smsService.sendSms(userId);
log.info("短信已发送");        // ← 骗人的日志
```

**现象 B · 线程数失控**

```java
@Async
public void syncData(Long id) { ... }   // 没指定执行器
```

未指定执行器时，Spring 会退化到 `SimpleAsyncTaskExecutor`——**它不复用线程，每次新建**。
高并发下线程数暴涨 → `unable to create native thread` 或 OOM（每条线程 1 MB 栈）。

---

## 一、为什么错（机制层）

| 问题 | 机制 |
|---|---|
| **异常被吞** | 异步任务在别的线程执行，异常无法回传给调用方；`void` 返回值时 Spring 只写日志（`SimpleAsyncUncaughtExceptionHandler`），**很多配置下连日志都不显眼** |
| **线程失控** | 未指定 `TaskExecutor` 时用默认实现，无池化、无上限 |
| **压根没生效** | self-invocation（同类调用）绕过代理 → **变成同步执行**（[同 019](/cases/transactional)） |
| **上下文丢失** | `ThreadLocal`（用户上下文、MDC 日志链路）不会自动传递 → 日志里 userId 为空，排查断链 |

**四个坑的共同点**：**它们都让"看起来成功了"**。

---

## 二、什么时候必现 / 什么时候隐藏

| 条件 | 表现 |
|---|---|
| 任务抛异常 + 返回 `void` | 必现静默失败（本地没日志级别调够就完全看不见） |
| 高 QPS 调用未配执行器的 `@Async` | 线程数随并发线性增长 |
| 同类内调用 `@Async` 方法 | **永远同步**（"异步"是假的） |
| 用 `ThreadLocal` 存上下文 | 异步方法里全为 null |

---

## 三、正确写法（先自己写，再看参考）

<details>
<summary>点开：四条修正</summary>

**① 显式指定执行器（必须）**

```java
@Bean("smsExecutor")
public ThreadPoolExecutor smsExecutor() {
    return new ThreadPoolExecutor(4, 8, 60, TimeUnit.SECONDS,
        new ArrayBlockingQueue<>(500),
        new NamedThreadFactory("sms-async"),
        new ThreadPoolExecutor.CallerRunsPolicy());
}

@Async("smsExecutor")
public void sendSms(Long userId) { ... }
```

**② 不要用 `void`：让失败可见**

```java
@Async("smsExecutor")
public CompletableFuture<Void> sendSms(Long userId) {
    try { ...; return CompletableFuture.completedFuture(null); }
    catch (Exception e) { return CompletableFuture.failedFuture(e); }
}
```

调用方可以 `exceptionally(...)` 处理，或至少记录。

**③ 或者统一配置异常处理器（兜底）**

```java
@Bean
public AsyncUncaughtExceptionHandler handler() {
    return (ex, method, params) -> {
        log.error("async failed: {}", method.getName(), ex);
        // 关键：进告警 / 进补偿表 / 进重试队列，而不只是 log
    };
}
```

**④ 上下文传递（MDC/TraceId）**

- 包装 `TaskDecorator` 把 `MDC` 快照带到子线程
- 或用显式参数传 userId，不依赖 `ThreadLocal`

</details>

## 四、为什么另一种"修正"不行

<details>
<summary>点开：常见误修</summary>

| 误修 | 为什么不行 |
|---|---|
| 在 `@Async` 方法里 `try-catch` 后只打日志 | 失败仍然"没人知道"，要进告警/补偿 |
| 把返回值改成 `void` → 更"简单" | 恰恰丢掉唯一的失败观测点 |
| 加 `@EnableAsync` | 默认已开，且不能解决执行器问题 |
| 只把线程数调大 | 掩盖了"任务本身慢/失败重试"的问题，且放大下游压力 |
| 用 `CompletableFuture.runAsync()` 手动异步 | 用默认 `ForkJoinPool.commonPool()`（CPU 核数-1 线程），同样会打满 |

</details>

---

## 五、排查路径（承接 09）

**现象：异步任务"没执行"**

```
1. 确认是否真异步：日志里线程名是否变化（所以必须自定义线程名）
2. 确认是否生效：同类调用 → 一定同步（019）
3. 确认是否执行：看执行器 active / queue 指标
4. 确认是否失败：看 AsyncUncaughtExceptionHandler 日志 / 补偿表
5. 确认是否堆积：队列长度（021）
```

**现象：线程数暴涨**

```
1. jstack | grep -c "pool-"        → 有多少线程，名字是什么
2. 看是否 SimpleAsyncTaskExecutor → 名字里带 "task-"
3. 看是谁在创建（栈里能看到调用方）
```

---

## 这道题的评分点

| 层级 | 表现 |
|---|---|
| 中级 | "加 @Async 就异步了" |
| 准高级 | 知道必须自定义执行器、知道异常会被吞 |
| 高级 | 说清 self-invocation、MDC 传递、失败要进补偿而不是只打日志 |

---

## 迁移提示

同一"跨线程丢失"机制还会咬：

- `@Transactional` 在异步方法里（新线程没有原事务）
- `SecurityContext` / 用户上下文在异步线程里为空
- `@Async` 里调用了另一个 `@Async`（线程套线程，池子互相打满）
- 定时任务里用 `ThreadLocal` 缓存

**遇到任何"异步之后就不对了"，先问三句：在哪个线程跑？异常去哪了？上下文带过去了吗？**
