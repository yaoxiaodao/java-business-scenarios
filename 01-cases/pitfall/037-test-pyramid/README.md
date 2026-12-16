---
id: "037"
slug: test-pyramid
title: 测试怎么写才有效（而不是摆样子）
angle: 测试的价值不是覆盖率，是「改错时敢不敢动」
layer: quality
stage: half
order: 37
principles: [testing, pitfalls, compatibility]
---

# 037 · 测试怎么写才有效（而不是摆样子）

> **引用原理**：`15-测试策略`、`10-陷阱与失效模式`
> **本篇是半留白**：错误写法与判据已给，各层测什么请先自己写。
> **核心反直觉结论**：**给"纯转发"的 Service 写单测，测的是 Mock 框架，不是你的代码。** 真正该被测的是不变量（不超卖、金额守恒、状态合法），而这些往往一条测试都没有。

---

## 现象（大量项目都长这样）

```java
// 摆样子的测试：断言 Mock 返回了 Mock
@Test
void createOrder_should_insert() {
    when(orderMapper.insert(any())).thenReturn(1);
    orderService.create(dto);
    verify(orderMapper).insert(any());     // ← 你测的是"我调用了它"
}

// 真正的规则，一条测试都没有
// - 库存 0 时会不会超卖？
// - 满减后金额是否为负？
// - 已关闭的订单能不能被支付回调改成已支付？
```

**覆盖率 90%，但线上仍出事故**——因为覆盖的是"调用路径"，不是"规则边界"。

---

## 一、为什么错（机制层）

| 问题 | 原因 | 后果 |
|---|---|---|
| 只测 happy path | 规则边界（0/负数/越界状态）没测 | 线上第一笔异常数据就炸 |
| 测实现细节（`verify(insert)`） | 断言了"怎么做的"而不是"结果是什么" | 重构就红，于是大家不敢重构 |
| 依赖 H2 测 MySQL 逻辑 | 方言/隔离级别不同 | 本地绿、上线炸 |
| 共享测试数据、不清理 | 执行顺序影响结果 | 单独跑绿、全量跑红，最后被 skip |
| 用 `LocalDate.now()` | 时间不可控 | 月末/午夜必挂，被视为"偶发" |

**共同本质：测试没有对准"不变量"，而是对准了"代码形状"。**

---

## 二、什么时候必现

| 条件 | 表现 |
|---|---|
| 有金额/额度/库存等**守恒型规则** | 没测边界 → 资损 |
| 有**状态机**（033） | 没测非法迁移 → 数据错乱 |
| 有**并发**（025） | 只测单线程 → 线上超卖 |
| 有**外部依赖**（支付/短信） | 没做契约测试 → 对方改字段就炸 |
| 用 H2 | SQL 语义差异 → 上线才发现 |

---

## 三、各层写什么（先自己写，再看参考）

<details>
<summary>点开：分层策略与示例</summary>

**单元测试（毫秒级，最多量）**

只测**纯逻辑**：领域实体、Calculator、状态机、算法。

```java
@Test
void applyDiscount_should_not_exceed_amount() {
    Money total = Money.of("100");
    Money discounted = calc.apply(total, new BigDecimal("0.9"));
    assertThat(discounted).isLessThanOrEqualTo(total);
}

@Test
void pay_should_reject_when_closed() {
    Order o = closedOrder();
    assertThatThrownBy(() -> o.pay(Money.of("10")))
        .isInstanceOf(IllegalStateException.class);
}
```

**关键：不启动 Spring，不连数据库** —— 才能毫秒级、才能被经常跑。

**集成测试（秒级，适量）**

测 **SQL / 事务 / 序列化 / MQ 投递**，用 Testcontainers 起真实 MySQL：

```java
@Testcontainers
class StockMapperIT {
    @Container static MySQLContainer<?> db = new MySQLContainer<>("mysql:8.0");

    @Test
    void casDeduct_should_prevent_oversell() {
        // 并发 100 线程各扣 1，总库存 10 → 成功数必须 ≤ 10
    }
}
```

**为什么不用 H2**：`ON DUPLICATE KEY UPDATE`、隔离级别、`FOR UPDATE` 行为都不同，测出来的"绿"是假的。

**契约测试（对外接口）**

对方改字段你就炸 → 用 WireMock 固化请求/响应结构。

**端到端（分钟级，极少）**

只覆盖"下单→支付→回调→发货"这类关键链路，3~5 条即可。

</details>

## 四、怎么让测试被真正维护（先自己写，再看参考）

<details>
<summary>点开：可持续的三条机制</summary>

**1. 每个线上 bug 换一个测试**
修 bug 时先写一个"必现的失败测试"，再修。**这是唯一能防止同类问题复发的机制**，也是团队测试质量的真实指标。

**2. 测试速度设上限**
单测全量 < 10 秒，否则没人跑。
手段：不启动 Spring、并行执行、只对慢测试加 `@Tag("slow")` 并放进 CI 独立阶段。

**3. 把"规矩"变成测试**
- ArchUnit：`domain` 不许依赖 `infrastructure`（[见 036](/cases/layering)）
- 事务边界检查：`application` 层方法必须有 `@Transactional`（自定义规则）
- 命名检查：`*IT` 才允许连容器

**覆盖率怎么用（一句话）**：
> 用来**找没被测的分支**（尤其异常/补偿路径），不要当 KPI。当 KPI 就会催生大量"调用即断言"的空测试。

</details>

---

## 这道题的评分点

| 层级 | 表现 |
|---|---|
| 中级 | 能写 `@Test` + Mockito |
| 准高级 | 知道分层测什么、知道 H2 不可靠、知道测边界而非路径 |
| 高级 | 强调不变量优先、bug→测试的机制、测试速度上限、规矩进 CI |

---

## 迁移提示

- 遗留系统加测试 → 先给"最危险的不变量"补集成测试（不要从覆盖率最低的类开始）
- 前端/客户端 → 同构（规则用单测，交互用少量 E2E）
- 数据任务/报表 → 集成测试 > 单元测试（逻辑就是 SQL）
- 契约变更 → 消费者驱动契约（Pact）

**遇到任何"不敢改"的代码，先问：它的不变量有测试吗？**
