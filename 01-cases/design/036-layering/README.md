---
id: "036"
slug: layering
title: 代码分层与领域建模怎么划边界
angle: 分层的目的是「只改一处」，不是「画五个 package」
layer: quality
stage: half
order: 36
principles: [layering, modeling, pitfalls]
---

# 036 · 代码分层与领域建模怎么划边界

> **引用原理**：`14-分层与边界`、`11-建模与数据正确性`、`10-陷阱与失效模式`
> **本篇是半留白**：错误结构与判据已给，正确分层与迁移路径请先自己写。
> **核心反直觉结论**：**分层不是越多越好**。绝大多数业务系统的正确选择是"三层 + 把不变量收进一个地方"，而不是硬套 DDD 的四层五层——**过度分层的维护成本和"代码乱"一样高**。

---

## 现象（一个必然会烂掉的 Service）

```java
@Service
public class OrderService {
    public void create(OrderDTO dto) {
        // 1. 参数校验（业务规则藏在 if 里）
        if (dto.getItems().isEmpty()) throw new BizException("空订单");
        if (dto.getAmount().compareTo(BigDecimal.ZERO) < 0) throw new BizException("金额异常");

        // 2. 查数据
        User u = userMapper.selectById(dto.getUserId());
        Coupon c = couponMapper.selectById(dto.getCouponId());

        // 3. 算价（规则散落）
        BigDecimal total = dto.getItems().stream()
            .map(i -> i.getPrice().multiply(BigDecimal.valueOf(i.getQty())))
            .reduce(BigDecimal.ZERO, BigDecimal::add);
        if (c != null && total.compareTo(new BigDecimal("200")) >= 0) {
            total = total.subtract(new BigDecimal("30"));
        }

        // 4. 写库（事务 + 远程调用混在一起）
        orderMapper.insert(...);
        stockService.deduct(...);     // ← 远程调用在事务里
        couponService.use(c.getId());
        mqTemplate.send("order.created", ...);

        // 5. 通知（第三方 SDK 直接渗入）
        wxPayClient.createPrepay(...);
    }
}
```

**它会长成 3000 行**，因为每一类变化都往这里加。

---

## 一、为什么错（机制层）

| 症状 | 根本原因 | 后果 |
|---|---|---|
| 规则散落在 `if` 里 | **没有"不变量"的归属地** | 同一规则在多处重复，改动漏一处就出错 |
| 事务里调 RPC | 边界没划（应用层 vs 集成层） | 连接被长期占用（[见 028](/cases/conn-pool)）、事务超时 |
| 换支付渠道要改 Service | 缺少防腐层（ACL） | 第三方 SDK 渗入核心逻辑 |
| 单测要启动 Spring | 领域逻辑依赖框架 | 测试慢 → 没人跑 → 不敢改 |
| 字段改名改 8 个文件 | DTO/VO/DO 无脑映射 | 映射 bug，且影响面巨大 |

**共同本质：变化点没有被隔离。**

---

## 二、什么时候"必须"拆（判据）

不是所有项目都该上领域层。**满足以下任一条才拆：**

1. 有不变量需要保护（不超卖、金额守恒、状态只能合法迁移）
2. 有 ≥ 3 个外部系统要适配（支付/物流/短信/风控）
3. 同一规则在两个以上入口被使用（下单、退款、改单都要算价）
4. 团队 ≥ 3 人同时改同一模块

**都不满足时：三层 + 把规则收进一个 `XxxCalculator` / 领域服务**就够了，别建四层。

---

## 三、正确结构（先自己写，再看参考）

<details>
<summary>点开：参考分层与每层职责</summary>

**推荐结构（两层业务 + 两个边界）**

```
interfaces/        Controller、DTO、参数校验（只做协议转换）
application/       用例编排：加载聚合、调用领域、开启事务、发事件
domain/            实体、值对象、不变量、领域服务（无框架依赖）
   Order, Money, OrderStatus, PriceCalculator, OrderRepository(接口)
infrastructure/    Mapper、第三方适配器、MQ 实现（实现 domain 的接口）
```

**关键规则：**

| 规则 | 原因 |
|---|---|
| `domain` 不 import Spring / MyBatis / HTTP | 才能毫秒级单测 |
| 事务边界在 `application` 层 | 一个用例 = 一个事务 |
| 远程调用移出事务 | [见 028](/cases/conn-pool)（连接被占） |
| 第三方 SDK 只出现在 `infrastructure` 的 adapter 里 | 换渠道不改核心 |
| DTO 只在 `interfaces` 层出现 | 领域模型不被协议污染 |

**不变量放哪（最关键的一步）**

```java
public class Order {
    public void pay(Money amount) {
        if (status != CREATED) throw new IllegalStateException("状态不允许支付");
        if (!amount.equals(payableAmount)) throw new IllegalStateException("金额不符");
        this.status = PAID;
    }
}
```

- 规则写在实体里 → **任何入口都绕不过**
- 规则写在 Service 里 → 换个入口就漏（这是"越权修改状态"的根源，[见 033](/cases/order-state-machine)）

**编译期护栏（比规范更可靠）**
- ArchUnit 测试：禁止 `domain` 依赖 `infrastructure`
- 代码扫描：`application` 层禁止出现 `Mapper` 类型
- **规矩写成测试，才能被 CI 拦住**

</details>

## 四、迁移路径（先自己写，再看参考）

<details>
<summary>点开：从上帝 Service 拆出来，怎么不炸</summary>

**原则：一次只拆一个关注点，每步都能独立发布。**

1. **先抽不变量**（收益最大、风险最低）
   把散落的 `if` 收进实体方法或 Calculator，加单测。行为不变，只是搬家。
2. **再把远程调用移出事务**
   `stockService.deduct` 移到事务提交后（本地消息表，[见 024](/cases/distributed-transaction)）。
3. **再抽防腐层**
   `wxPayClient` → `PaymentGateway` 接口 + Adapter，Service 只依赖接口。
4. **最后才考虑拆领域层**
   如果 1–3 做完后规则仍然散落，再引入 `domain` 包。

**为什么这个顺序**：前三步都是"行为不变的重构"，可以随时回滚；而一上来拆包会同时改动依赖关系和行为，出问题时无法定位。

</details>

---

## 这道题的评分点

| 层级 | 表现 |
|---|---|
| 中级 | 能说出 Controller/Service/Mapper 三层 |
| 准高级 | 知道不变量要收口、远程调用要移出事务、第三方要防腐 |
| 高级 | 能给出"什么时候不该拆"、迁移顺序、用 ArchUnit 把规矩变成 CI |

---

## 迁移提示

- 单体改微服务 → 先按"不变量聚合"切边界，再按团队切（[见 036](/cases/layering) 的反面：按表切必烂）
- 引入多支付/多物流 → 防腐层
- 团队扩张 → 边界决定沟通成本（康威定律）
- 老系统重构 → 绞杀者模式（新老并行，逐步替换，[见 026](/cases/gray-migration)）

**遇到任何"这代码不敢动"，先问：不变量写在哪？变化点隔离了吗？**
