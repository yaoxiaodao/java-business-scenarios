# 019 @Transactional 失效 · 追问链（16 问）

> 陷阱题：追问的是"机制 + 边界"，不是"记住的结论"。

---

## A 组 · 机制

1. `@Transactional` 是靠什么生效的？画出调用链。

   <details><summary>参考答案</summary>

   靠 **Spring AOP 代理**：调用方 → **代理对象**（事务拦截器）→ 开启事务 → 真实对象的业务方法 → 提交/回滚。也就是说注解只是「标记」，生效靠的是「有人（代理）读了这个标记」。自调用绕过了代理 → 没人读 → 失效。

   </details>

2. 为什么 `this.method()` 会让注解失效？`this` 到底是谁？

   <details><summary>参考答案</summary>

   因为 `this` 是**真实对象**，不是代理对象 → 走的是原始方法 → 不经过拦截器 → 事务不生效。同样，省略 `this` 直接写 `addPoints()` 也不行（编译器补的也是 `this`）。

   </details>

3. 为什么 `private`、`final`、`static` 方法上加注解也不行？

   <details><summary>参考答案</summary>

   代理是「覆写方法」实现的（CGLIB 生成子类覆写方法，JDK 动态代理实现接口方法）。`private` 不能覆写；`final`/`static` 不能覆写（`static` 属于类，代理实例调用不到覆写）。所以这些方法上的注解无法被拦截。

   </details>

4. 默认哪些异常会回滚？为什么这么设计？

   <details><summary>参考答案</summary>

   默认只对 **`RuntimeException` 及 `Error`** 回滚，受检异常（`Exception` 的子类如 `IOException`）**不回滚**。设计上是「受检异常 = 业务可预期/可处理」，交给调用方决定；要覆盖需 `rollbackFor = Exception.class`。这也是为什么很多人「catch 了异常」后不回滚。

   </details>

5. 事务的提交发生在方法返回之前还是之后？

   <details><summary>参考答案</summary>

   **在方法返回之后**（提交发生在代理的 finally/after-return 阶段）。所以事务内的数据「返回后还没提交」；也可能出现「方法返回了但提交失败」→ 需要处理。这也解释了为什么事务里 catch 异常吞掉会导致提交（而不是回滚）。

   </details>


## B 组 · 边界

6. 如果你的类没有接口，Spring 用什么方式生成代理？有什么限制？

   <details><summary>参考答案</summary>

   没有接口时用 **CGLIB**（生成子类代理）。限制：① 被代理的类**不能是 final**；② 方法不能是 `final`/`static`/`private`（无法覆写）；③ 需要**无参构造**（部分版本）；④ 自调用仍绕过代理（[上述]）。

   </details>

7. 注入自身 `@Lazy self` 为什么能解决自调用？不加 `@Lazy` 会怎样？

   <details><summary>参考答案</summary>

   注入自身（`@Autowired @Lazy private XxxService self; self.xxx()`）→ `self` 是**代理对象** → 调用经过代理 → 事务生效。不加 `@Lazy` → **循环依赖**（A 依赖自己）→ 启动可能失败（构造器注入必然失败；字段注入+spring 处理可能能启动，但不安全）。所以 `@Lazy` 是必须的。

   </details>

8. `AopContext.currentProxy()` 需要什么前提？为什么默认不开？

   <details><summary>参考答案</summary>

   `AopContext.currentProxy()` 需要 **`@EnableAspectJAutoProxy(exposeProxy = true)`**（暴露当前代理），默认不开是因为：① 有性能开销（每方法一个 ThreadLocal）；② 让「自调用也可用 AOP」= 鼓励写自调用（破坏分层）；③ 依赖 `AopContext` 的静态方法，测试困难。

   </details>

9. `REQUIRED` 和 `REQUIRES_NEW` 的区别是什么？各自什么时候用？

   <details><summary>参考答案</summary>

   `REQUIRED`（默认）= 有事务就加入，没有就新建（**共享同一个事务**，内层回滚会让外层也回滚）；`REQUIRES_NEW` = 总是新建独立事务（**挂起外层**，内层回滚不影响外层）。什么时候用：`REQUIRES_NEW` 用于「必须独立提交」的操作（如记录日志/发通知/扣积分，不影响主业务）。

   </details>

10. 事务里发 MQ 会有什么问题？正确做法是什么？

   <details><summary>参考答案</summary>

   事务里发 MQ 的问题：**消息发出去了，但事务可能回滚**（消息与数据不一致）；或者事务提交后消息没发成功（丢消息）。正确做法：**本地消息表（outbox）**：同一事务里写业务表 + 写 outbox，事务提交后由异步线程/定时任务投递（[同 044](/cases/outbox-practice)）。

   </details>


## C 组 · 极端

11. 如果一次请求要跨三个服务写数据，本地事务还能用吗？不能的话怎么办？

   <details><summary>参考答案</summary>

   本地事务**只管一个库/一个数据源** → 跨三个服务写不能用本地事务（跨服务）。要做「最终一致」：本地消息表 + 幂等消费 + 对账；或者 TCC/Saga。不能用 2PC（性能/可用性差，主链路不可用）。

   </details>

12. 长事务会带来哪三类问题？怎么判断一个事务是不是太长？

   <details><summary>参考答案</summary>

   三类问题：① **连接被长期占用**（连接池耗尽 → 接口变慢/超时）；② **行锁持有时间长**（并发下降 / 锁等待 / 死锁）；③ **回滚段膨胀 + 长事务让 MVCC 版本链变长**（查询变慢）。判断：看事务耗时（APM）、`information_schema.innodb_trx` 里 `trx_started` 超过几秒的事务、连接池的 active 数。

   </details>

13. 如果事务方法里 catch 了异常又没 rethrow，会发生什么？

   <details><summary>参考答案</summary>

   catch 了异常又没 rethrow → Spring **认为方法正常返回** → **提交事务**（而不是回滚）。结果：异常被吞了，数据只有一半就提交了。要回滚必须 `throw` 或者 `TransactionAspectSupport.currentTransactionStatus().setRollbackOnly()`。

   </details>

14. `@Transactional` 加在类上和方法上，优先级怎样？

   <details><summary>参考答案</summary>

   **方法上的注解优先级更高**（覆盖类上的）。类上的 `@Transactional` 相当于「默认值」，方法上的会覆盖它（如传播行为、`rollbackFor`）。注意：类级 + 方法级混用时容易看漏（「咦这个方法为什么没回滚」），建议显式写方法级。

   </details>


## D 组 · 迁移

15. `@Async` 失效的表现和 `@Transactional` 失效有什么共同点？

   <details><summary>参考答案</summary>

   共同点：**都是「靠代理生效」的注解被自调用绕过**（`this.xxx()` → 代理不生效）。表现：`@Async` 失效 = 变成同步执行（不是异步）；`@Transactional` 失效 = 没有事务（没有回滚）。排查方法一致：看调用有没有经过代理。

   </details>

16. 你项目里有没有"同类自调用 + 注解"的隐患？怎么批量排查？

   <details><summary>参考答案</summary>

   批量排查：① **IDE 全局搜**：在同一个类里出现「注解方法 + 自己的方法名调用」（如 `@Async`/`@Transactional` 的方法被同类调用）；② **静态分析/ArchUnit**（规则：`@Transactional` 方法不允许同类自调用）；③ 加 CI 检查；④ 代码评审时关注「注解方法被 this 调用」。重点看 `@Transactional`、`@Async`、`@Cacheable`。

   </details>


---

## 自评标准

| 答出情况 | 对应级别 |
|---|---|
| 说"改成 public / 加注解" | 中级：只记结论 |
| 能说"自调用绕过代理"并给 2 种修正 | 准高级：懂机制 |
| 能说为什么其他修正无效 + 延伸到 MQ/长事务/传播行为 | 高级：懂边界 |
