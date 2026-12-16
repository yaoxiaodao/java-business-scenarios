---
id: "031"
slug: collection-views
title: Arrays.asList / subList 改不动也删不掉
angle: 它们是「视图」，不是「新集合」
layer: persistence
stage: half
order: 31
principles: [pitfalls, memory, concurrency]
---

# 031 · `Arrays.asList` / `subList` 改不动也删不掉

> **引用原理**：`10-陷阱与失效模式`、`04-批处理与内存`
> **本篇是半留白**：三个报错与机制已给，正确写法与隐患请先自己写。
> **核心反直觉结论**：`asList` 和 `subList` 返回的是**视图（view）**——它们不复制数据，而是**指向原集合的一段**。所以"改它"会改原集合，"改原集合"会让它错乱，而"增删它"则直接抛异常。

---

## 现象（三段报错，都很常见）

```java
// ① Arrays.asList 之后 add
List<String> list = Arrays.asList("a", "b");
list.add("c");                    // UnsupportedOperationException

// ② subList 之后改原集合
List<String> all = new ArrayList<>(List.of("a","b","c","d"));
List<String> sub = all.subList(0, 2);   // [a,b]
all.add("e");
sub.get(0);                       // ConcurrentModificationException

// ③ subList 之后想 remove
List<Integer> nums = new ArrayList<>(List.of(1,2,3,4));
nums.subList(0, 2).clear();       // 这个反而合法（会删原集合的元素）
```

---

## 一、为什么错（机制层）

| API | 返回的东西 | 底层实现 |
|---|---|---|
| `Arrays.asList(arr)` | 固定大小的 `Arrays$ArrayList`（**不是** `java.util.ArrayList`） | 直接包装原数组，`add/remove` 没实现 → 抛异常 |
| `List.of(...)` | 不可变集合（JDK 9+） | 任何修改都抛异常 |
| `list.subList(a, b)` | 原列表的**视图**，共享同一份数组 | 持有 `modCount` 快照；原列表结构性修改后视图失效 → CME |

**三个关键区别：**

1. `Arrays.asList` 是**固定长度**（长度由数组决定），所以不能增删，**但可以 `set`**（会写回原数组）。
2. `List.of` 是**完全不可变**，连 `set` 都抛异常。
3. `subList` 是**可写视图**：`set/clear` 会作用在原列表上；但原列表一改结构，视图就抛 CME。

> 一句话记忆：**`asList` 改得了值改不了长度；`List.of` 什么都不改；`subList` 改得了原集合但怕原集合自己变。**

---

## 二、什么时候必现 / 什么时候隐藏

| 写法 | 结果 |
|---|---|
| 本地小数据、只读遍历 | **完全正常**（所以测试常漏） |
| 走了 `add/remove` 分支 | 必现 `UnsupportedOperationException` |
| `subList` + 后续对原集合增删 | 必现 `ConcurrentModificationException` |
| `Arrays.asList(intArray)` | **静默错误**：`int[]` 被当成**一个元素**，得到 `List<int[]>` 长度 1 |

最后一条最阴险：**它不报错**，只是结果不对。

---

## 三、正确写法（先自己写，再看参考）

<details>
<summary>点开：三种正确姿势</summary>

**① 需要可变的 List**

```java
List<String> list = new ArrayList<>(Arrays.asList("a","b"));   // 拷贝一份
List<String> list2 = new ArrayList<>(List.of("a","b"));
```

**② 需要原集合的一个独立子列表（脱离原集合）**

```java
List<String> sub = new ArrayList<>(all.subList(0, 2));
```

**③ 需要"只读视图"且不希望拷贝**

```java
List<String> readOnly = Collections.unmodifiableList(all);   // 显式只读
```

**性能取舍（面试常追问）：**
- `new ArrayList<>(subList)` 会**拷贝**（O(k) 时间 + 内存）
- 保留视图省内存，但要求"原集合不再结构变化"
- 分页场景：用 `subList` 做视图很快，但**遍历时别修改原集合**

</details>

## 四、为什么另一种"修正"不行

<details>
<summary>点开：常见误修</summary>

| 误修 | 为什么不行 |
|---|---|
| 把变量类型声明成 `ArrayList` 强转 | 运行时 `ClassCastException`（实际是 `Arrays$ArrayList`） |
| 用 `Arrays.asList` 后 `set` 成功就以为能改结构 | `set` 能改，`add` 不能，混淆更危险 |
| `subList` 后 `clear` 原集合再继续用子列表 | CME（视图失效） |
| 用 `List.of` 然后想加元素 | 完全不可变，必抛异常 |
| `int[]` 用 `Arrays.asList` 之后再 `size()` | 得到 1，逻辑全错（**不报错**） |

</details>

---

## 五、延伸考点

1. **`Collections.unmodifiableList` 也不是拷贝**：它仍是视图，原集合变了它会跟着变（只是你不能改它）。
2. **`subList` 的内存泄漏**：视图强引用原集合 → 从大列表 `subList(0,10)` 后只保留视图，会导致整个大列表无法回收（**这是 018 里"看起来泄漏"的一个真实来源**）。
3. **`Arrays.asList` 与 `List.of` 都不可 `add`**，但 `List.of` 连 `null` 都不允许（`add(null)` 直接 NPE）。
4. **`String.split` 返回数组** → 常与 `Arrays.asList` 组合，注意上面第一条。

---

## 这道题的评分点

| 层级 | 表现 |
|---|---|
| 中级 | "加个 new ArrayList 包一下" |
| 准高级 | 能说清"视图 vs 拷贝"，区分固定长度与不可变 |
| 高级 | 提到 `int[]` 静默错误、视图导致的内存泄漏、`unmodifiableList` 也是视图 |

---

## 迁移提示

同类"视图/引用"陷阱：

- `Map.keySet()/values()/entrySet()` 都是视图（改 Map 会反映）
- `ByteBuffer.slice()` / `duplicate()` 共享底层数组
- `String.substring`（JDK 7 之前共享数组，之后拷贝）
- 数据库 `ResultSet` 的游标（不是快照）

**遇到任何"集合被改了/改不动/删了别的元素"，先问：这是拷贝还是视图？**
