---
id: "044"
slug: outbox-practice
title: 本地消息表怎么落地（分布式事务实操）
angle: 原理好懂，难在「投递线程挂了谁发现」
layer: middleware
stage: half
order: 44
principles: [dtx, idempotency, diagnosis, reconciliation, compatibility, messaging]
---

# 044 · 本地消息表怎么落地（分布式事务实操）

> **引用原理**：`12-分布式事务与最终一致`、`05-幂等与状态机`
> **本篇是半留白**：表结构与投递机制已给，可靠性细节请先自己写。
> **核心反直觉结论**：本地消息表**不难写，难在运维**——投递线程挂了、消息体升级了、表涨到 10 亿行、老消息被消费端拒绝而无限重试。真正决定成败的是这四个"非功能点"，不是那段 20 行代码。

---

## 场景

> "下单成功后要通知：仓库（发货）、积分（加积分）、营销（触发复购）。跨三个服务，不能丢，不能重复加积分。"

**先用 024 的结论定性**：不追求跨服务原子性，追求"最终一致 + 可对账"。
**选型**：本地消息表（业务与消息同库同事务）。

---

## 一、表结构（能直接照抄）

```sql
CREATE TABLE outbox (
  id            BIGINT PRIMARY KEY AUTO_INCREMENT,
  msg_key       VARCHAR(64)  NOT NULL,      -- 业务唯一键，消费端幂等用
  topic         VARCHAR(64)  NOT NULL,
  payload       JSON         NOT NULL,
  schema_ver    INT          NOT NULL DEFAULT 1,
  status        TINYINT      NOT NULL,      -- 0=PENDING 1=SENT 2=FAILED 3=DEAD
  retry_count   INT          NOT NULL DEFAULT 0,
  next_retry_at DATETIME(3)  NOT NULL,
  created_at    DATETIME(3)  NOT NULL,
  updated_at    DATETIME(3)  NOT NULL,
  UNIQUE KEY uk_msg_key (msg_key),
  KEY idx_scan (status, next_retry_at)
);
```

**四个字段各自解决一个问题：**

| 字段 | 解决什么 |
|---|---|
| `msg_key` 唯一索引 | 同一业务事件不会被写两次（防重复生产） |
| `status` | 区分待投/已投/失败/死信，便于对账 |
| `next_retry_at` + `retry_count` | 指数退避，避免失败消息疯狂重试（[同 042](/cases/retry-storm)） |
| `schema_ver` | **消息体升级后，旧消息还能被正确消费** |

---

## 二、投递机制（先自己写，再看参考）

<details>
<summary>点开：四种投递实现与取舍</summary>

| 方式 | 做法 | 代价 |
|---|---|---|
| **定时扫表** | 每 200 ms 扫 `status=0 AND next_retry_at<=now`，批量投递 | 有延迟；扫表有 DB 压力（要索引 + 限量） |
| **binlog 订阅** | Canal 监听 outbox 表变更 → 直接投 MQ | 无轮询开销、延迟低；**需要额外组件** |
| **事务消息**（RocketMQ） | 半消息 + 本地事务回查 | 不依赖自建表；**绑定特定 MQ** |
| **延迟队列自身** | 写入 MQ 延迟消息 + 本地状态 | 丢消息则状态不一致（不推荐单独用） |

**推荐组合：**
- 小规模/自研 → 定时扫表（简单可控）
- 有 Canal/DTS → binlog 订阅（最优雅，延迟与成本最优）
- 已用 RocketMQ → 事务消息（少一套表）

**扫表的关键细节（面试常追问）：**
1. `SELECT ... LIMIT 200` + **主键游标**，不要用 offset（[见 004](/cases/excel-export)）
2. 投递失败**不回滚业务**，只更新 `retry_count` 和 `next_retry_at`
3. 用 `UPDATE ... WHERE id=? AND status=0` 抢占（防多实例重复投）
4. 多实例部署必须**有抢占机制**，否则同一批消息被投 N 次

</details>

## 三、四个非功能点（这一段才是重点）

<details>
<summary>点开：运维层面的四个坑</summary>

**① 投递线程挂了 → 消息永远 PENDING**

- 监控：`SELECT COUNT(*) WHERE status=0 AND created_at < now()-5min`（积压年龄，不只是数量）
- 告警：**滞留时间** > 60 s 就告警（比数量敏感）
- 兜底：投递线程也要有"心跳"，用独立进程/线程池并监控其存活

**② 消息体升级 → 旧消息消费失败**

- `schema_ver` + 消费端**双版本兼容**（先支持新老，再下线老）
- 禁止"删字段式"升级（老消息里还有）
- 最稳：**只加字段，不删不改语义**

**③ 表涨到 10 亿行 → 扫表变慢**

- 定期归档：`SENT` 且 `updated_at < now()-7d` → 搬到历史表/删除
- 分区表（按天）或直接 `DELETE ... LIMIT` 分批清理
- **`idx_scan` 必须存在**，否则扫表全表扫（003 关单的教训）

**④ 消费端一直失败 → 无限重试**

- `retry_count >= N` → `status=DEAD` + 告警 + 人工入口
- 死信必须可**重放**（修完 bug 后能重新投递）
- **不要**因为死信就回滚业务（业务早已成功）

</details>

## 四、一致性怎么验证（对账）

| 对账项 | 查什么 | 差异含义 |
|---|---|---|
| 业务表 vs outbox | 有订单无消息 | 漏写（应同事务，说明有代码绕过了） |
| outbox vs 消费端 | 有 SENT 但下游无记录 | 消息丢失或消费失败未记录 |
| 积分总额 | `SUM(积分流水)` vs 对账基准 | 重复消费或漏消费 |
| 死信数量 | 持续增长 | 消费端有系统性 bug |

**面试加分点**：主动说"**outbox 的意义一半在于能被对账**"——因为它把"消息是否发出"变成了一个可查询的数据库状态，而不是黑盒。

---

## 这道题的评分点

| 层级 | 表现 |
|---|---|
| 中级 | 能写出"业务+消息同事务"的代码 |
| 准高级 | 知道扫表要索引、要抢占、要退避 |
| 高级 | 说清四个非功能点（积压年龄、schema 升级、归档、死信重放）与对账 |

---

## 迁移提示

- 跨库同步（用户中心/商品中心）→ 同构
- CDC 到数仓 → 直接订阅 binlog
- 通知类（短信/推送）→ 同构，容忍更长延迟
- 事件驱动架构（EDA）→ 同构，但要加"事件版本"与"重放能力"

**遇到任何"必须通知到但可能失败"，先问：消息状态可查吗？积压能被发现吗？重放安全吗？**
