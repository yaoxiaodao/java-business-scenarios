---
id: "030"
slug: integer-cache
title: Integer 用 == 比较为什么有时对有时错
angle: "-128~127 之间是缓存对象，之外是不同对象"
layer: business
stage: half
order: 30
principles: [pitfalls, modeling, concurrency]
---

# 030 · `Integer` 用 `==` 比较为什么有时对有时错

> **引用原理**：`10-陷阱与失效模式`、`11-建模与数据正确性`
> **本篇是半留白**：错误写法与机制已给，触发条件与修正请先自己写。
> **核心反直觉结论**：这不是"偶尔的玄学 bug"，而是**「小整数缓存」这个规范造成的确定性行为**——`-128~127` 走缓存，`128` 及以上每次 `new` 新对象。所以它**在小数据量的测试环境永远是对的，在线上数据量大了才出错**。

---

## 现象（最容易让人崩溃的一类 bug）

```java
Integer a = 127, b = 127;
System.out.println(a == b);        // true

Integer c = 128, d = 128;
System.out.println(c == d);        // false  ← ???
```

**更真实的版本：**

```java
// 权限/等级判断，本地测试用户 id 都是小数字时一切正常
if (user.getLevel() == LEVEL_VIP) { ... }   // LEVEL_VIP 是 Integer

// 上线后，部分用户判断失效，且"看起来随机"（取决于 id 大小与是否被装箱复用）
```

---

## 一、为什么错（机制层）

三个事实叠加：

1. **`==` 对引用类型比较的是对象地址**，不是值。
2. **JLS 规定 `Integer` 必须缓存 `-128~127`**（`IntegerCache`），在该范围内的装箱返回**同一个对象**。
3. `Integer c = 128` 是**自动装箱**（`Integer.valueOf(128)`），超出缓存范围就 `new` 一个新对象。

**所以：**

| 表达式 | 结果 | 原因 |
|---|---|---|
| `Integer a=127, b=127; a==b` | `true` | 都在缓存里，同一个对象 |
| `Integer c=128, d=128; c==d` | `false` | 超出缓存，各自 new |
| `Integer x=1000; int y=1000; x==y` | `true` | 一边是基本类型 → **自动拆箱**，比的是值 |
| `Long 1L == Long 1L` | `true` | `Long` 也有缓存（`-128~127`） |

> **关键点**：`x == y` 只要有一边是基本类型，就会拆箱比较——**这会让问题更难发现**，因为"有时候对"。

---

## 二、什么时候必现 / 什么时候隐藏

| 条件 | 表现 |
|---|---|
| 值在 `-128~127` | **永远相等**（测试环境、小 id、状态码 0/1/2 都在这范围） |
| 值超出范围且是两个独立装箱结果 | **不相等**（线上、真实 id、金额分、时间戳） |
| 一边是基本类型 | 拆箱，按值比较（"看起来正常"） |
| 从数据库/JSON 反序列化 | 通常是新对象 → 更容易踩 |

**为什么测试没发现**：测试数据里 status 都是 0/1，用户 id 都小于 128。

---

## 三、正确写法（先自己写，再看参考）

<details>
<summary>点开：三种写法与各自适用</summary>

**① 用 `equals`**

```java
if (LEVEL_VIP.equals(user.getLevel())) { ... }   // 常量在前，避免 NPE
```

**② 用基本类型 `int`**

```java
private int level;                                // 首选：值语义就该用值类型
if (user.getLevel() == LEVEL_VIP) { ... }
```

**③ 用 `Objects.equals`（可能为 null 时）**

```java
if (Objects.equals(user.getLevel(), LEVEL_VIP)) { ... }
```

**推荐顺序：② → ① → ③**。
**能用 `int` 就用 `int`**——把"可能为 null"和"比较"两件事解耦，是最省心的做法。

**工程手段（比个人记忆更可靠）：**
- 静态检查：ErrorProne / SpotBugs / IDEA `NumberEquality` 检查
- 代码规约：`Integer` 一律用 `equals`，禁止 `==`
- 领域建模：状态/等级用 `enum` 或 `int`，不用 `Integer`

</details>

## 四、为什么另一种"修正"不行

<details>
<summary>点开：常见误修</summary>

| 误修 | 为什么不行 |
|---|---|
| 把 `==` 改成 `!=` | 同一个 bug 换个方向 |
| 把值都限制在 127 以内 | 治标且不可控（真实 id 会增长） |
| 用 `Integer.valueOf(a).intValue() == b` | 能用但绕；等价于拆箱，可读性差 |
| 加 `-XX:AutoBoxCacheMax=1000` | **危险**：只是把边界推远，超过 1000 依然出错，而且这是全局 JVM 参数，影响不可预期 |
| 改成 `a - b == 0` | 会引入溢出与拆箱，更糟 |

</details>

---

## 五、延伸考点（面试官会继续问）

1. **`Long` 也有缓存**（`-128~127`），`Long.valueOf(127).equals(...)` 同理。
2. **`Integer` 的 `equals` 与 `compareTo`**：`new BigDecimal` 类比[见 022](/cases/money-precision)（`1.0` 与 `1.00` 用 `equals` 不等）。
3. **自动拆箱 NPE**：`Integer x = null; if (x > 0)` → NPE。这是同一枚硬币的另一面。
4. **`HashMap<Integer, ...>` 的 key**：装箱对象作为 key 时依赖 `hashCode/equals`，所以没问题——**问题只在用 `==` 时**。

---

## 这道题的评分点

| 层级 | 表现 |
|---|---|
| 中级 | "要用 equals" |
| 准高级 | 能解释 `-128~127` 缓存与自动装箱 |
| 高级 | 能说清"什么时候看起来正常"、给出工程约束手段、延伸到拆箱 NPE |

---

## 迁移提示

同类"值语义 vs 引用语义"陷阱：

- `BigDecimal` 的 `==`（比较引用）与 `equals`（比较值+标度）
- `String` 的 `==`（字面量会进常量池，所以有时为 true）
- `Integer` 作为 `Map` key 混合 `int` 时
- 包装类字段用 `==` 比较（Lombok 生成的 `equals` 是对的，手写常量比较容易错）

**遇到任何"有时对有时错"的日志或分支，先怀疑 `==` 用在了包装类型上。**
