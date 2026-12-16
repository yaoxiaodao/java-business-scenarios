---
id: "018"
slug: memory-leak
title: 内存持续上涨 / OOM 怎么排查
angle: 先分清是「泄漏」还是「就是不够」，两者的处理完全相反
layer: runtime
stage: half
order: 18
principles: [diagnosis, memory, tradeoff, concurrency]
---

# 018 · 内存持续上涨 / OOM 怎么排查

> **引用原理**：`09-排查路径`、`04-批处理与内存`
> **本篇是半留白**：T0/T1 已写完，T2/T3 请先自己写再展开。
> **核心反直觉结论**：内存问题的第一个判断不是"谁占的"，而是**"Full GC 之后能不能降下来"**——能降是"不够用"，不能降才是"泄漏"，两者的处置完全相反。

---

## 现象

> "会员服务每天涨 200 MB，两天后 OOM 重启一次。重启后内存又慢慢涨。堆 4 GB，机器 8 GB。GC 日志里 Full GC 越来越频繁，但每次只能回收一点点。"

**题干已给的关键线索：**
1. **重启后重复上涨** → 排除偶发大对象，倾向"持续累积"
2. **Full GC 只能回收一点** → 有对象**一直被强引用**（这才是泄漏的定义）
3. **两天 OOM 一次** → 泄漏速率约 100 MB/天，属于"慢性"，不是突发

---

## T0 止血

| 动作 | 说明 | 代价 |
|---|---|---|
| **先扩容 / 加堆** | 争取时间，不改代码 | 治标，但能撑住业务 |
| **滚动重启**（不是全量重启） | 逐个重启，避免全部同时冷启动打爆 DB | 每次有一台在冷启动 |
| **打开 `-XX:+HeapDumpOnOutOfMemoryError`** | 下次 OOM 自动留证据 | 需要磁盘空间（堆大小） |
| **手动 dump 一份当前堆** | 不用等 OOM | `jmap` 会造成 STW，挑低峰 |

> 关键：**现在就去 dump，别等下次 OOM**。因为泄漏的对象可能只在特定时刻存在。

---

## T1 分流

```
内存上涨
├── Full GC 后能降到基线？ ──是──► 不是泄漏：容量不足 / 峰值太大 / 缓存没上限
└── 否 ──► 
    ├── 堆内对象涨（jmap -histo） ──► 应用对象泄漏
    └── 堆内正常但 RSS 涨 ──► 堆外：Direct ByteBuffer / Metaspace / 线程栈 / JNI / 本地缓存
```

**这一步回答了两个不同的问题：**
- **"不够用"** → 调大堆、加缓存上限、优化单次处理内存（[见 004](/cases/excel-export)）
- **"泄漏"** → 找强引用链，改代码

**它们处置相反**：不够用而去找泄漏，会白查一星期；泄漏而去调大堆，只会让 OOM 来得更晚更猛。

---

## T2 定位（先自己写，再看参考）

<details>
<summary>点开：参考定位步骤</summary>

**1. 先看 GC 日志（判断"能不能回收"）**

```bash
jstat -gcutil <pid> 1000 10
```
- `O`（老年代占比）持续上涨且 Full GC 后不降 → 泄漏
- Full GC 后能降但很快又满 → 缓存没上限 / 单次批处理太大

**2. 看对象分布（`jmap -histo:live`）**

```bash
jmap -histo:live <pid> | head -30
```
`-histo:live` 会先触发一次 Full GC，看到的都是"活对象"。
重点看：**instance 数量异常的类**，而不是"字节数最大"的类（大 `byte[]` 可能是正常的图片/文件缓冲）。

**3. 抓堆快照，看支配树（MAT / JProfiler）**

- `jmap -dump:live,format=b,file=/tmp/heap.hprof <pid>`
- MAT 的 **Dominator Tree**：谁真正占内存（不是谁的引用最多）
- 用 **Path to GC Roots**：为什么它不能被回收（排除弱引用/软引用）

**4. 两个 dump 对比（最有效）**

间隔 30–60 分钟各 dump 一次，对比同一个类的实例数增长。
**增长最快的那个类，就是泄漏点**——比看单次快照准得多。

**5. 堆外三兄弟**
- `Metaspace`：动态生成类（CGLIB/反射/热部署）→ `jstat -gc` 看 `MC/MU`
- `Direct ByteBuffer`：NIO / 大文件 / Netty → `-XX:MaxDirectMemorySize` + `BufferPoolMXBean`
- 线程栈：线程数暴涨（每线程 1 MB）→ `jstack | grep -c 'java.lang.Thread.State'`

</details>

## T3 根因与预防（先自己写，再看参考）

<details>
<summary>点开：六大经典泄漏源 + 预防</summary>

| 泄漏源 | 机制 | 判据 |
|---|---|---|
| **静态集合当缓存** | `static Map` 只进不出 | `jmap` 里 HashMap 实例数持续涨 |
| **ThreadLocal 没 remove** | 线程池复用线程 → 值永远活着 | dump 里 ThreadLocalMap 大 |
| **监听器/回调注册未注销** | 被注册中心强引用 | 对应 Listener 数量线性增长 |
| **连接/流未关闭** | socket 缓冲 + 对象 | `lsof` 句柄涨 |
| **本地缓存无上限** | Caffeine 没设 `maximumSize` | 缓存条目数随 key 数增长 |
| **类加载器泄漏**（热部署） | 老 ClassLoader 无法回收 | Metaspace 持续涨 |

**预防（把泄漏变成可发现）：**
1. **本地缓存必须设上限 + TTL**（`maximumSize` + `expireAfter`）
2. **ThreadLocal 必须 try/finally remove**
3. 堆内存使用率告警（Full GC 后仍 > 85% 持续 10 分钟）
4. OOM 自动 dump（`-XX:+HeapDumpOnOutOfMemoryError -XX:HeapDumpPath=...`）
5. 定期比对两个 dump 的类实例数（每周一次，提前发现慢性泄漏）

</details>

---

## 这道题的评分点

| 层级 | 表现 |
|---|---|
| 中级 | "内存泄漏了，用 MAT 分析" |
| 准高级 | 先分清泄漏 vs 不够用，会用 `jmap -histo:live` |
| 高级 | 提到两次 dump 对比、堆外三兄弟、防泄漏的编码规范 |

---

## 迁移提示

- 句柄泄漏：`lsof -p` → 增长类型（socket/file）
- 线程泄漏：`jstack` 数状态分布 → 找创建点
- 连接泄漏：连接池 `active` 只增不减 → 找未 close 的路径
- 磁盘缓慢写满：`du -sh` 逐层 + `lsof | grep deleted`

**遇到任何"资源持续上涨"，先问：能不能回收？不能回收才叫泄漏。**
