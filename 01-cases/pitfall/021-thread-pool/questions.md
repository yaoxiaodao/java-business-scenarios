# 021 线程池 · 追问链（16 问）

> 陷阱题 + 排查题混合：既问机制，也问现场怎么查。

---

## A 组 · 机制

1. 线程池提交任务时的四步顺序是什么？为什么这个顺序很重要？

   <details><summary>参考答案</summary>

   四步：① 核心线程没满 → 创建核心线程执行；② 核心线程满了 → **任务进队列排队**；③ **队列满了** → 创建非核心线程（直到 maximumPoolSize）；④ 线程也满了 → 触发拒绝策略。重要性：「队列满了才创建非核心线程」这个顺序很容易记错 → 如果用**无界队列**，第 3 步永远到不了 → `maximumPoolSize` 和拒绝策略**全部失效**。

   </details>

2. 无界队列会带来哪两个后果？（提示：一个关于拒绝策略，一个关于内存）

   <details><summary>参考答案</summary>

   ① **拒绝策略永远不触发**（因为队列永远不满）→ 任务无限堆积；② **内存/OOM**（队列无限增长，最终 OOM），而且它看起来「很稳定」（没有报错，只是延迟无限增长）。所以核心线程满了之后应该是有界队列 + 显式拒绝。

   </details>

3. 为什么 `Executors.newFixedThreadPool()` 在生产环境不推荐？

   <details><summary>参考答案</summary>

   因为它用的是 `new LinkedBlockingQueue<>()`（**无界队列**）→ 见上题：`maximumPoolSize` 和拒绝策略失效 → 任务无限堆积 → OOM。要自己 `new ThreadPoolExecutor`（有界队列 + 显式拒绝）。

   </details>

4. `newCachedThreadPool` 的最大线程数是多少？会引发什么错误？

   <details><summary>参考答案</summary>

   最大线程数 = `Integer.MAX_VALUE`。后果：流量突发时会**疯狂创建线程**（每次任务来都新建）→ 线程数暴涨 → `OutOfMemoryError: unable to create new native thread`（或系统挂）。因为没有上限，也没有队列（`SynchronousQueue`）。

   </details>

5. `CallerRunsPolicy` 为什么被称为"天然反压"？

   <details><summary>参考答案</summary>

   因为 `CallerRunsPolicy` 让**提交任务的线程自己去执行** → 提交线程被「占用」一会儿 → 它就没法继续快速产生新任务 → **天然限速/反压**（上游变慢）。好处：不会丢任务；代价：可能阻塞调用方（如 Tomcat 工作线程被占住，影响其他接口）。

   </details>


## B 组 · 参数

6. CPU 密集和 IO 密集的线程数怎么算？各给一个公式。

   <details><summary>参考答案</summary>

   CPU 密集：`N + 1`（N = 核数）；IO 密集：`N × (1 + 等待时间/计算时间)`。例：8 核、IO 等待占 90%（等待/计算 = 9）→ 8 × (1+9) = 80。混合：**拆成两个池**（不要混在一起，避免一种任务饿死另一种）。

   </details>

7. 队列容量怎么定？给一个可计算的推导过程。

   <details><summary>参考答案</summary>

   `队列容量 ≈ 可接受排队时长 × 消费速率`。例：允许排队 2 秒、消费速率 500/s → 容量 ≈ 1000。超出的就该拒绝（而不是继续堆）。同时要结合「线程数」与「单任务耗时」：吞吐 = 线程数 / 单任务耗时。

   </details>

8. 拒绝策略有四种，核心业务该选哪个？为什么不是默认的 Abort？

   <details><summary>参考答案</summary>

   核心业务选 **`CallerRunsPolicy`**（天然反压，不丢任务）或自定义「记录 + 拒绝返回明确错误」。默认的 `AbortPolicy` 会抛 `RejectedExecutionException`（需要上层处理，否则任务丢且异常可能被吞），而 `AbortPolicy` 是默认值 → 如果没人 catch 就是「悄悄丢」。所以「默认的 Abort」不是好选择——要**显式**选择并处理。

   </details>

9. 为什么要给线程起名字？不起名出问题时会怎样？

   <details><summary>参考答案</summary>

   为了**排查时能认出来**：`jstack` 里线程名是 `pool-1-thread-1` 时你根本不知道这是哪个池（有几十个池）。起名（如 `order-sync-1`）→ `jstack | grep order-sync` 一眼定位。**命名是排障的第一生产力**（也是给线程池做隔离/分析的基础）。

   </details>

10. 线程池应该监控哪几个指标？哪个最能提前预警"打满"？

   <details><summary>参考答案</summary>

   指标：① `activeCount`（活跃线程数）；② **`queue.size()`（队列长度）**；③ `completedTaskCount`（完成数）；④ `rejectedCount`（拒绝数）。最能提前预警的是 **队列长度 + 队列等待时间**（队列在涨 = 已经开始堆积，是「打满」的前兆；`activeCount` 到 max 是「已经打满」）。

   </details>


## C 组 · 排查

11. `jstack` 里大量线程处于 `SocketInputStream.read`，说明什么？

   <details><summary>参考答案</summary>

   大量 `SocketInputStream.read` = 线程在**等 socket 读**（等下游响应）→ 说明「下游慢」或者「没设超时」。结合「线程数从 200 涨到 2000」→ 更多线程都在等 → 依赖（DB/第三方）慢。下一步查下游 RT 和有没有超时。

   </details>

12. 大量线程 `BLOCKED` 在同一行代码，怎么处理？

   <details><summary>参考答案</summary>

   `BLOCKED` 在同一行代码 → **锁竞争**（`synchronized` 块/同一把锁）。处理：① 缩小临界区（把耗时操作移出锁）；② 锁粒度细化（按 key 分段锁）；③ 用无锁/并发容器替代；④ 如果是 DB 行锁，看事务/热点行。注意 `BLOCKED` 是等 `synchronized` 监视器，不是等 IO（等 IO 是 WAITING/TIMED_WAITING）。

   </details>

13. 队列长度一直在涨但活跃线程数不高，可能是什么原因？

   <details><summary>参考答案</summary>

   活跃线程不高但队列在涨 → 说明「任务都堆着，但只有少数线程在消费」→ 可能是：① **单线程/核心线程数太少**（任务处理慢）；② 线程都在**等**（WAITING，不是 RUNNABLE）→ 看栈；③ **队列被塞满但线程还没起来**（顺序问题）；④ 任务是「依赖链」串行等（任务 A 在等任务 B 的结果，B 又在队列里）→ **线程饥饿**（经典死锁）。

   </details>

14. 如果"打满"的是 Tomcat 的 `maxThreads`，排查路径和自定义线程池一样吗？

   <details><summary>参考答案</summary>

   排查思路基本一样（都是「池满」）：看线程状态/jstack、看队列/acceptCount、看**请求来源**。不同点：① Tomcat 的 `maxThreads` 用尽后请求在 **`acceptCount` 队列**（操作系统级）；② Tomcat 线程栈会显示在 `http-nio-8080-exec-N` 里（能按名字定位）；③ 还要看是不是「某个慢接口占满」；④ 如果 `acceptCount` 也满 → 连接被拒（`connection refused`）。

   </details>


## D 组 · 迁移

15. MQ 消费者 lag 一直涨，和线程池堆积有什么共性？

   <details><summary>参考答案</summary>

   共性：都是「**生产速率 > 消费速率**」的堆积。lag 一直涨 = 消费端（线程池）消费不过来或下游慢；线程池队列涨 = 任务提交快于处理。判断方法一致：看速率而非绝对值、看「消费端是算得慢还是在等」、扩容前先确认瓶颈在下游（[同 027](/cases/mq-lag)）。

   </details>

16. 你项目里的线程池是自己 new 的还是用 `@Async` 默认的？有什么隐患？

   <details><summary>参考答案</summary>

   答题要点：① 有没有自己 new `ThreadPoolExecutor`（有界队列 + 显式拒绝 + 线程命名）；② 如果用 `@Async` 默认 → 用 `SimpleAsyncTaskExecutor`（每次新建线程，危险，[同 032](/cases/async-swallow)）；③ 有没有按业务隔离（导出/短信/主流程是否共用一个池）；④ 有没有监控（队列长度/拒绝数）。

   </details>


---

## 自评标准

| 答出情况 | 对应级别 |
|---|---|
| 知道三个参数 | 中级：会用 |
| 知道四步顺序 + 无界队列后果 + 拒绝策略选择 | 准高级：懂机制 |
| 能推导参数 + 会隔离 + 会用线程名排查 | 高级：能设计 |
