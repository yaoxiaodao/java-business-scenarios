---
id: "019"
slug: transactional
title: "@Transactional 为什么没生效"
angle: 注解不是魔法，它靠代理，而代理会被自调用绕过
layer: persistence
stage: worked
order: 19
principles: [pitfalls, idempotency, transactions]
---

# 019 · `@Transactional` 为什么没生效

> **引用原理**：`10-陷阱与失效模式`、`05-幂等与状态机`
> **本篇是陷阱题的完整示范**：按「为什么错 → 何时必现 → 正确写法 → 哪种修正无效」走一遍。
> **核心反直觉结论**：90% 的"事务没生效"不是配置问题，而是**调用没有经过代理对象**——`this.method()` 走的是原始对象。

---

## 现象（面试官会给的代码）

```java
@Service
public class OrderService {

    @Transactional
    public void createOrder(OrderDTO dto) {
        orderMapper.insert(dto.toOrder());
        this.addPoints(dto.getUserId());   // ← 自调用
    }

    @Transactional(propagation = Propagation.REQUIRES_NEW)
    public void addPoints(Long userId) {
        pointMapper.insert(userId, 10);
        if (true) throw new RuntimeException("模拟失败");
    }
}
```

**问题：`addPoints` 抛异常，但 `createOrder` 插入的订单没有回滚（反之亦然，取决于你怎么期待）。**

---

## 一、为什么错（机制层）

**事务靠代理实现，调用链是：**

```
调用方 → [Spring 生成的代理对象] → 事务拦截器开启事务 → 真实对象的方法 → 提交/回滚
```

而 `this.addPoints()` 里的 `this` 是**真实对象**，不是代理 → **不经过拦截器** → `REQUIRES_NEW` 不生效，`@Transactional` 整段失效。

**一句话总结：** 注解只是"标记"，生效靠的是"有人读了这个标记"——自调用时没人读。

---

## 二、什么时候必现 / 什么时候隐藏

| 调用方式 | 是否经过代理 | 结果 |
|---|---|---|
| 外部类调用 `orderService.addPoints()` | ✅ | 生效 |
| 同类内 `this.addPoints()` | ❌ | 不生效 |
| 同类内直接 `addPoints()`（省略 this） | ❌ | 不生效（编译器补 `this`） |
| `private` / `final` / `static` 方法 | ❌ | 代理无法覆写 |
| 注入自身 `self.addPoints()` | ✅ | 生效 |

**为什么测试没发现：** 单测里如果直接 `new OrderService()` 测，所有事务注解本来都不生效；而集成测试常常"只测 happy path"，不测异常回滚。

---

## 三、正确写法（按推荐顺序）

**写法 A · 拆到另一个 Bean（最干净）**

```java
@Service
public class PointService {
    @Transactional(propagation = Propagation.REQUIRES_NEW)
    public void addPoints(Long userId) { ... }
}
// OrderService 注入 PointService 调用 → 经过代理
```

**写法 B · 注入自身代理**

```java
@Autowired @Lazy private OrderService self;
self.addPoints(userId);
```
> 必须 `@Lazy` 或用 `AopContext.currentProxy()`（需开 `exposeProxy`），否则循环依赖启动失败。

**写法 C · 用 `TransactionTemplate` 显式控制**

```java
transactionTemplate.execute(status -> { ... });
```
> 适合"事务边界需要动态决定"的场景，边界最清晰。

---

## 四、为什么另外几种"修正"不行

| 看似可行的修正 | 为什么无效 |
|---|---|
| 把 `addPoints` 改成 `public` | 它已经是 public，问题在**调用方** |
| 加 `@EnableTransactionManagement` | 默认已开启，且不是这个原因 |
| 换成 `@Transactional(rollbackFor = Exception.class)` | 只解决"受检异常不回滚"，不解决代理绕过 |
| 加 `synchronized` | 解决并发，不解决事务边界 |
| 把两个方法合成一个大事务 | 能"看起来对"，但 `REQUIRES_NEW` 的语义（独立提交）丢失，且长事务问题更大 |

---

## 五、这道题真正的延伸考点（面试官会继续问）

**1. 为什么默认只对 `RuntimeException` 回滚？**
Spring 的约定：受检异常被视为"业务可处理"，交给调用方决定。要覆盖就写 `rollbackFor = Exception.class`。

**2. 事务里发 MQ 会怎样？**
消息先发出去（可能还被消费了），事务后回滚 → **消息与数据不一致**。
正确做法：本地消息表（同事务写入）+ 异步投递（见 `05-幂等与状态机`）。

**3. 长事务为什么危险？**
连接被长期占用（连接池耗尽 → 表现为接口变慢，[见 017](/cases/slow-api)）、行锁持有时间长（并发下降）、回滚段膨胀。
判据：事务里**不能有 RPC、不能有大循环、不能等用户输入**。

**4. 事务提交是在方法返回之后吗？**
是。所以"事务方法内 return 之后紧接着的日志"里，事务可能还没提交。也是为什么 `@Transactional` 方法上不能 `try-catch` 后吞掉异常。

---

## 这道题的评分点

| 层级 | 表现 |
|---|---|
| 中级 | "加个注解就好了 / 检查是不是 public" |
| 准高级 | 说出"自调用绕过代理" |
| 高级 | 给出三种写法优劣 + 说出为什么其他修正无效 + 延伸到 MQ 与长事务 |

---

## 迁移提示

同一个机制（自调用绕过代理）还会咬这些注解：

- `@Async`（异步没生效，变成同步）
- `@Cacheable`（缓存没生效，每次都查库）
- `@Retryable`（重试没生效，一次失败就抛）
- 自定义 AOP 切面（日志/权限/审计全都静默失效）

**遇到任何"注解不生效"，第一反应永远是：这次调用经过代理了吗？**
