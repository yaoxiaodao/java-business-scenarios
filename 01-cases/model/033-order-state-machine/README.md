---
id: "033"
slug: order-state-machine
title: 订单状态机怎么建模
angle: 不要用多个布尔字段拼状态，会长出非法组合
layer: business
stage: half
order: 33
principles: [modeling, idempotency, pitfalls, reconciliation, settlement, transactions, messaging]
---

# 033 · 订单状态机怎么建模

> **引用原理**：`11-建模与数据正确性`、`05-幂等与状态机`
> **本篇是半留白**：错误模型与判据已给，迁移表与并发控制请先自己写。
> **核心反直觉结论**：状态建模的第一原则不是"状态要少"，而是**"非法状态不能存在"**——用多个布尔字段描述流程，一定会长出 `paid=true && closed=true` 这种既收钱又关单的怪物。

---

## 现象（最常见的错误模型）

```sql
-- 反例：用布尔字段拼状态
is_paid     TINYINT   -- 是否已支付
is_closed   TINYINT   -- 是否已关闭
is_refunded TINYINT   -- 是否已退款
```

**它允许多少种组合？** 2³ = 8 种，其中合法的只有 4 种。
剩下 4 种（已退款但未支付、已关闭但已支付…）**在数据库层面完全合法**——只能靠代码约定不去写它们。

**现实后果：**
- 报表要写一堆 `WHERE is_paid=1 AND is_closed=0 AND is_refunded=0`
- 每加一个状态，所有查询都要改（**状态爆炸**）
- 晚到的支付回调把 `is_paid` 置 1，但订单已 `is_closed=1` → **钱收了单没了**

---

## 一、为什么错（建模层）

**布尔字段是"正交维度"的建模方式，而订单流程是"线性时序"的。**
用错维度，就会长出物理上可能、业务上非法的组合。

**正确建模：一个状态枚举 + 一张迁移表。**

```
CREATED ──支付──► PAID ──发货──► SHIPPED ──收货──► COMPLETED
   │               │
   ├──超时/取消──► CLOSED
   │               └──退款──► REFUNDING ──► REFUNDED
   └──支付超时──► CLOSED
```

**规则：状态只能沿箭头前进，不能回退。** 任何不在这张图上的迁移都是非法的。

---

## 二、什么时候必现

| 条件 | 现象 |
|---|---|
| 有异步回调（支付/物流/退款） | 早晚会出现"晚到的回调"撞上已变更的状态 |
| 有多入口改状态（用户取消、系统超时、运营改单） | 并发改状态 → 非法组合 |
| 有对账/报表需求 | 每个报表都要拼条件，且拼错就是错数据 |
| 有退款 | 退款与关单、退款与发货的交叉 |

**为什么测试没问题**：测试只走 happy path，不会同时触发"支付成功"和"超时关单"。

---

## 三、正确模型（先自己写，再看参考）

<details>
<summary>点开：表结构、迁移表、并发控制、扩展</summary>

**① 表结构**

```sql
status      VARCHAR(20)  -- 或 TINYINT + 枚举常量
status_seq  BIGINT       -- 每次状态变更 +1（用于幂等与排序）
updated_at  DATETIME
```

**② 迁移表（代码里要显式维护，不能散落在 if-else）**

```java
Map<Status, Set<Status>> ALLOWED = Map.of(
  CREATED,  Set.of(PAID, CLOSED),
  PAID,     Set.of(SHIPPED, REFUNDING),
  SHIPPED,  Set.of(COMPLETED, REFUNDING),
  REFUNDING,Set.of(REFUNDED),
  COMPLETED,Set.of(),
  CLOSED,   Set.of()
);
```

- 好处：**新增状态只改这张表**，所有校验自动生效
- 加上断言：任何不在 `ALLOWED` 里的迁移都抛异常并记录（这是发现 bug 的信号）

**③ 并发控制：用状态做 CAS，而不是加锁**

```sql
UPDATE orders SET status='PAID', status_seq = status_seq + 1
WHERE id=? AND status='CREATED';
-- 影响 0 行 → 状态已变 → 走"异常分支"（比如已关单，需退款）
```

**这一步是整个建模的核心**：把"能不能迁移"的判断和执行合成一个原子操作。

**④ 状态扩展：不要往主状态里塞太多含义**

当状态超过 8 个时，拆成两个维度：
- **主状态**（流程位置）：CREATED/PAID/SHIPPED/COMPLETED/CLOSED
- **子状态**（业务标记）：REFUNDING/REFUNDED/AFTER_SALE

**判断标准**：如果两个状态可以同时成立（"已发货" + "退款中"），它们就不该是同一个枚举的成员。

**⑤ 历史留痕**

每次迁移写一条 `order_status_log(order_id, from, to, operator, reason, created_at)`。
- 用途：客诉归因、对账、排查"谁改的"
- 代价：多一次写入（可与业务同事务）

</details>

## 四、为什么另一种"修正"不行

<details>
<summary>点开：常见误修</summary>

| 误修 | 为什么不行 |
|---|---|
| 给布尔字段加 `CHECK` 约束 | 能挡一部分非法组合，但组合爆炸后约束写不完 |
| 加 `is_valid` 字段标记"这条记录合法" | 掩盖问题，且要维护 |
| 用状态枚举但仍用"读-判断-写" | 并发下仍会迁移到非法状态（必须 CAS） |
| 用分布式锁保证串行 | 可行但重；能用 CAS 就别上锁（020 的结论） |
| 把状态数量压到越少越好 | 过度合并会让"已发货+退款中"无法表达，反而丢信息 |

</details>

---

## 这道题的评分点

| 层级 | 表现 |
|---|---|
| 中级 | "用一个 status 字段" |
| 准高级 | 有迁移表意识，知道用 CAS 挡并发 |
| 高级 | 区分主/子状态、留痕表、晚到回调的异常分支设计 |

---

## 迁移提示

- 支付单、退款单、售后单 → 同构
- 审批流（多级审批 + 驳回）→ 多一层"回到上一步"，需要显式允许回退边
- 工单（新建/处理中/待用户/已解决/重开）→ 同构，注意"重开"是从终态回到中间态（合法但需审计）
- 会员生命周期（NONE/ACTIVE/EXPIRED/REFUNDED）→ [见 014](/cases/membership)

**遇到任何"有流程的东西"，先画迁移图，再决定存几个字段。**
