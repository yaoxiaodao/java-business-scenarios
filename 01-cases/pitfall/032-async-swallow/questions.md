# 032 @Async 吞异常 · 追问链（16 问）

> 陷阱题：追问"异常去哪了"和"怎么证明它真的异步了"。

---

## A 组 · 机制

1. `@Async` 方法抛异常，调用方能感知吗？异常最终去了哪里？

   <details><summary>参考答案</summary>

   **不能感知**（因为是另一个线程，异常不会抛回给调用方）。异常最终去了 Spring 注册的 `AsyncUncaughtExceptionHandler`（默认实现只是**打日志**——`SimpleAsyncUncaughtExceptionHandler`，且日志级别/内容常被忽略）。所以「异常被吞」= 调用方以为成功，实际失败了。

   </details>

2. 返回 `void` 和返回 `CompletableFuture`，在失败可见性上有什么区别？

   <details><summary>参考答案</summary>

   返回 `void`：异常**丢失**（只有日志/处理器能看到，调用方拿不到）。返回 `CompletableFuture`：异常会被包装进 `Future`（`failedFuture`），调用方可以 `exceptionally/handle` 拿到 → **失败可见**。所以「返回值」是唯一能让异步失败被感知的通道。

   </details>

3. 不指定执行器时，Spring 用什么线程池？它的特征是什么？

   <details><summary>参考答案</summary>

   不指定执行器时，Spring 会用**默认的 `SimpleAsyncTaskExecutor`**（简单说：**每个任务新建一个线程**，不复用、无上限、不池化）。特征：线程名类似 `task-1`，线程数随并发线性增长 → 高并发时线程爆炸 → `OutOfMemoryError: unable to create native thread`。必须自定义 `ThreadPoolTaskExecutor`。

   </details>

4. 为什么同类内调用 `@Async` 方法会"变成同步"？

   <details><summary>参考答案</summary>

   因为 `@Async` 靠**代理**生效（同 019 的 `@Transactional`）：同类内 `this.method()` 绕过代理 → 拦截器不生效 → 方法被**同步执行**（看起来是同步的，不是异步）。表现：调用方等了很久才发现是「同步的」，且异常会直接抛出来（反而「正常」）。

   </details>

5. `@Async` 方法里用 `ThreadLocal` 存的值，为什么是 null？

   <details><summary>参考答案</summary>

   因为 `ThreadLocal` 的值绑在**创建它的线程**上。`@Async` 方法跑在**另一个线程**（线程池里的线程）→ 看不到原线程的 `ThreadLocal` → 取到 null（或旧值，若是池线程复用前一个任务的残留）。所以要显式传参，或用 `TaskDecorator` 把 MDC/上下文「复制」到子线程。

   </details>


## B 组 · 边界

6. `CompletableFuture.runAsync()` 和 `@Async` 有什么共同的坑？

   <details><summary>参考答案</summary>

   共同坑：① 用 **`ForkJoinPool.commonPool()`**（默认 `parallelism = 核数-1`，CPU 密集池）跑 IO 任务 → 线程数不够/打满整个 JVM 的公共池；② 异常被包在 `Future` 里但没人看（`runAsync` 返回的 `CompletableFuture` 被丢弃）→ 失败静默；③ 线程名不可控（难排查）。要显式传一个自己的 `Executor`。

   </details>

7. 如果 `@Async` 方法里又调了另一个 `@Async` 方法，会有什么问题？

   <details><summary>参考答案</summary>

   问题：① 线程套线程（每个都在池里占一个线程）→ 如果两个池共享或都用默认池 → **死锁/线程饥饿**（外层占满池，内层排队等不到执行）；② 上下文丢失两次；③ 事务边界丢失（子线程不在外层事务里）；④ 排查困难（调用链断了）。所以一般**避免异步套异步**，或明确用独立池 + 控制深度。

   </details>

8. `@Async` 方法上同时有 `@Transactional`，事务会生效吗？在新线程还是原线程？

   <details><summary>参考答案</summary>

   **会生效，但在新线程里**：`@Async` 方法上的 `@Transactional` 会在执行该方法的代理线程里开启**一个新事务**（跟调用方的事务无关）。所以：① 调用方的事务如果回滚，异步方法的事务不受影响（已经提交了）；② 异步方法内读不到调用方未提交的数据；③ 两者的事务边界完全独立 → 别指望「异步里的事务跟外层一起回滚」。

   </details>

9. 异步任务失败后，如果没有异常处理器，日志里一定能看到吗？

   <details><summary>参考答案</summary>

   **不一定**（默认只打日志，且日志级别/内容可能看不到）。如果没有自定义 `AsyncUncaughtExceptionHandler`，异常只会出现在日志的 ERROR 里（如果日志级别设对）——而且 `void` 返回时调用方完全不知道。所以「异步失败不可见」是默认行为；必须显式配 `AsyncUncaughtExceptionHandler` + 让失败进告警/补偿。

   </details>

10. 怎么在 5 秒内确认一个方法"真的异步"了？

   <details><summary>参考答案</summary>

   ① **看线程名**（`Thread.currentThread().getName()`）：异步方法里的线程名如果是 `task-1`/`pool-1-thread-1`（不是 tomcat 的 `http-nio-...`）→ 说明是异步的；② 打印 `Thread.currentThread().getId()` 与调用方对比；③ 看日志顺序/耗时（异步方法不会阻塞调用方）。**最可靠的是线程名**（所以线程要命名）。

   </details>


## C 组 · 排查

11. 监控显示线程数从 200 涨到 5000，你怎么定位是哪个组件创建的线程？

   <details><summary>参考答案</summary>

   ① `jstack <pid> | grep -c 'task-'` 看线程名前缀（`SimpleAsyncTaskExecutor` 的线程名是 `task-N`）；② 看是谁创建的（`jstack` 里栈顶能看出调用方方法名）；③ 搜代码里 `@Async` 没指定执行器的、`CompletableFuture.runAsync` 没传 Executor 的、`new Thread()`；④ 看监控线程数随时间变化。

   </details>

12. 用户反馈"短信没收到但系统显示已发送"，你怎么查？

   <details><summary>参考答案</summary>

   **查日志/查状态**：① 看 `AsyncUncaughtExceptionHandler` 的日志有没有异常（短信通道超时/失败）；② 看异步执行器的 `completedTaskCount`（有没有执行过）；③ 看短信服务的日志/调用记录；④ 看「失败补偿表」有没有记录。**「系统显示已发送」不能证明真的发了** → 需要「发送结果可查」（落地一个发送记录表/状态）。

   </details>

13. 异步任务的 MDC 日志里 traceId 为空，怎么修？

   <details><summary>参考答案</summary>

   `MDC` 是 `ThreadLocal` → 异步线程拿不到 → traceId 为空。修法：① 自定义 **`TaskDecorator`**：在 `execute` 时把调用线程的 `MDC` 复制到子线程（`MDC.getCopyOfContextMap()` → `setContextMap`）并在结束后清；② 或在异步方法参数里**显式传 traceId**；③ 用 `TransmittableThreadLocal`（TTL，阿里）自动传递。

   </details>

14. 如果异步任务内部调用了第三方接口且不设超时，会怎样？

   <details><summary>参考答案</summary>

   后果：**线程被挂起**（等这个没设超时的第三方），如果线程池满了 → 所有异步任务排队/堆积；而且异常/超时后不知道状态。所以要：① 第三方调用必须**设超时**（连接超时 + 读超时）；② 超时后要有**幂等重试/状态查询**（[同 041](/cases/third-party-resilience)）；③ 线程池要有界 + 拒绝策略。

   </details>


## D 组 · 迁移

15. 异步任务失败后应该怎么办？"打日志"够吗？

   <details><summary>参考答案</summary>

   **「打日志」不够**。失败要么：① 返回 `CompletableFuture` 让调用方处理；② 统一注册 `AsyncUncaughtExceptionHandler` 把异常**进告警 + 进补偿表/重试队列**；③ 业务上重试（幂等）或降级。日志只是「记录」，不能让失败被处理。核心：**异步失败必须有一条可被「处理」的路径**（重试/补偿/告警）。

   </details>

16. 你项目里的 `@Async` 有没有指定执行器？有没有配置异常处理器？

   <details><summary>参考答案</summary>

   答题要点：① `@Async` 有没有指定执行器（没有 → SimpleAsyncTaskExecutor 每次新建线程，危险）；② 有没有配 `AsyncUncaughtExceptionHandler`；③ 有没有传上下文（MDC/traceId）；④ 返回值是 void 还是 Future；⑤ 有没有失败补偿。改法：自定义线程池 + 异常处理器 + 失败补偿表 + 显式传参。

   </details>


---

## 自评标准

| 答出情况 | 对应级别 |
|---|---|
| 说"加 @Async 就异步" | 中级：知道注解 |
| 知道异常被吞、必须自定义执行器 | 准高级：懂机制 |
| 提到 self-invocation、MDC、失败要进补偿 | 高级：能兜住 |
