---
id: "038"
slug: circular-dependency
title: Spring 循环依赖与初始化顺序踩坑
angle: 能启动不代表没问题，顺序错了会在运行时才炸
layer: quality
stage: half
order: 38
principles: [pitfalls, layering]
---

# 038 · Spring 循环依赖与初始化顺序踩坑

> **引用原理**：`10-陷阱与失效模式`、`14-分层与边界`
> **本篇是半留白**：三种表现与机制已给，正确修法与判断请先自己写。
> **核心反直觉结论**：**循环依赖能被"解掉"，但通常不该被解掉**——它几乎总是边界划错（两个类互相需要，说明职责纠缠在一起）。先能启动、后能运行、最后才该考虑"该不该存在"，顺序反了就是埋雷。

---

## 现象（三种，从"炸"到"静默出错"）

**① 启动直接失败**

```
The dependencies of some of the beans in the application context form a cycle:
   orderService ─┐
     ↓            │
   userService ───┘
```

**② 能启动，但初始化时 NPE**

```java
@Service
public class A {
    @Autowired B b;
    @PostConstruct
    void init() { b.doWork(); }     // B 的字段还没注入完 → NPE
}
```

**③ 能启动、能运行，但"某个配置没生效"**

```java
@Component
public class CacheWarmer implements ApplicationRunner {
    // 在别的 Bean 初始化前就跑，读到的是默认值
}
```

**最危险的是 ② 和 ③**：没有报错，只是在某个时刻结果不对。

---

## 一、为什么错（机制层）

**Spring 的三级缓存（解决 setter/字段注入的循环依赖）**

```
singletonObjects          一级：完整对象
earlySingletonObjects     二级：提前暴露的早期引用（未填充属性）
singletonFactories        三级：ObjectFactory（用于生成早期引用）
```

**它只能解决"字段/Setter 注入"的循环，解决不了构造器注入的循环**——因为构造对象时就需要依赖，无法"先暴露空壳"。

**所以：**

| 注入方式 | 循环依赖 | 原因 |
|---|---|---|
| 字段 `@Autowired` | 通常能启动 | 三级缓存能提前暴露引用 |
| Setter | 通常能启动 | 同上 |
| **构造器** | **启动失败** | 无法先创建空壳 |
| `@Async` / AOP 代理 | 可能隐藏更深的问题 | 代理对象与目标对象不一致 |

**`@Lazy` 能"解掉"**：注入一个代理，真正调用时才初始化。
代价：**问题被推迟到运行时**（如果那个 Bean 初始化失败或依赖未就绪，你在业务时间点才发现）。

---

## 二、什么时候必现

| 条件 | 表现 |
|---|---|
| 两个 Service 互相调用（A→B→A） | 启动失败或能启动但语义混乱 |
| 构造器注入 + 循环 | 必失败（Spring 明确不解决） |
| `@PostConstruct` 里调用另一个 Bean 的方法 | 初始化顺序未定义 → 偶发 NPE |
| `@Async` 自调用（019） | 代理绕过 + 循环依赖叠加 |
| 用 `@Lazy` "解决"循环 | 延迟到运行时爆炸 |

---

## 三、正确修法（先自己写，再看参考）

<details>
<summary>点开：四种修法与推荐顺序</summary>

**① 先判断"这个循环该不该存在"（最重要）**

A 需要 B、B 需要 A，通常意味着：
- 有一个隐藏的"第三个概念"没被抽出来（→ 抽公共服务/领域服务）
- 或者职责边界划错了（→ 按 036 的判据重划边界）

**80% 的循环依赖，正确答案是"抽出一个 C"，而不是 `@Lazy`。**

**② 抽公共服务（最常用）**

```
// 反例：A、B 互相依赖
A: 校验用户 + 下单
B: 校验用户 + 退款

// 正解：抽出 UserValidator，A、B 都依赖它（依赖方向单向）
```

**③ 改成事件/回调（解耦方向）**

```java
// A 下单后需要 B 做事，但 A 不该依赖 B
applicationEventPublisher.publishEvent(new OrderCreatedEvent(id));
// B 监听（B 依赖 A 的事件，A 不知道 B）
```
- 代价：从"直接调用"变成"最终一致"，异常不会回传（必须配补偿，[见 024](/cases/distributed-transaction)）。

**④ 用 `@Lazy`（最后手段，且必须写注释说明）**

```java
@Autowired @Lazy private B b;   // 仅为打破启动循环，业务上确实互相需要
```
- 必须配测试覆盖"首次调用路径"，因为初始化错误会被推迟。

**⑤ 初始化顺序：用 `@DependsOn` 或 `ApplicationRunner` 显式声明**

- `@PostConstruct` 里不要依赖其他 Bean 的"已初始化状态"
- 需要"所有 Bean 就绪后执行" → 用 `ApplicationRunner` / `SmartInitializingSingleton`

</details>

## 四、为什么另一种"修正"不行

<details>
<summary>点开：常见误修</summary>

| 误修 | 为什么不行 |
|---|---|
| 全改成字段注入让 Spring 去解 | 能启动，但语义循环还在；单测更难写（无法构造） |
| 用 `@Lazy` 一把梭 | 把启动期错误变成运行期错误，排查成本 ×10 |
| 关掉循环依赖检查（`allow-circular-references=true`） | 只是关掉告警，问题仍在 |
| 把方法改成 `static` 工具类绕过注入 | 静态方法无法被 Mock，测试更难 |
| 合并成一个类 | 类变大，规则分散（036 的反模式） |

</details>

---

## 这道题的评分点

| 层级 | 表现 |
|---|---|
| 中级 | 知道用 `@Lazy` 或改字段注入 |
| 准高级 | 知道三级缓存、知道构造器注入解决不了 |
| 高级 | 先判断"该不该存在"、会抽公共服务/事件解耦、知道初始化顺序的正确声明方式 |

---

## 迁移提示

- 模块间循环引用（Maven）→ 同源：边界划错
- 微服务互相调用 → 更严重（运行时循环调用 + 雪崩），优先改成事件
- 前端组件循环 import → 同源
- 插件/扩展点 → 用接口 + 注册表打破双向依赖

**遇到任何"循环依赖"，先问：这两个类为什么会互相需要？中间缺了什么概念？**
