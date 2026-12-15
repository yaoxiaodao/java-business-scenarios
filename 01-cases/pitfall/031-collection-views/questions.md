# 031 集合视图 · 追问链（16 问）

> 陷阱题：追问"视图 vs 拷贝"和"什么时候不报错"。

---

## A 组 · 机制

1. `Arrays.asList` 返回的到底是什么类？为什么 `add` 会抛异常？

   <details><summary>参考答案</summary>

   返回的是 `Arrays` 的内部类 **`Arrays$ArrayList`**（一个**固定大小**的 List，它直接包装传入的数组）。它没有实现 `add/remove`（`AbstractList` 默认抛 `UnsupportedOperationException`）。**它不是 `java.util.ArrayList`**，所以不能强转成 `ArrayList`。

   </details>

2. `subList` 是拷贝还是视图？从哪能看出来？

   <details><summary>参考答案</summary>

   是**视图**（`ArrayList.SubList`，内部持有原 List 的引用 + offset/size，共享同一份数组）。从哪看出来：① 改 subList 会改原 list（见「`subList().clear()` 会删原集合的元素」）；② 原 list 结构性变化后 subList 操作会抛 `ConcurrentModificationException`（`modCount` 校验）。

   </details>

3. 为什么 `subList` 之后原列表增删会抛 `ConcurrentModificationException`？

   <details><summary>参考答案</summary>

   因为 `subList` 持有原 list 的 `modCount` **快照**；原 list 增删会 `modCount++` → 之后对 subList 做读/写时会校验 `modCount` 不一致 → 抛 CME。目的是「**快速失败**」（避免读到错乱的数据）。所以视图的有效期是「原集合不再结构变化」。

   </details>

4. `Arrays.asList` 能 `set` 吗？为什么能？

   <details><summary>参考答案</summary>

   **能 `set`**：`Arrays$ArrayList` 虽然不能改长度，但 `set` 会直接写回它包装的**原数组**（所以原数组也会变）。这也说明它不是「副本」而是「数组的视图」——这是最容易踩的隐藏行为。

   </details>

5. `List.of` 和 `Arrays.asList` 有什么区别？

   <details><summary>参考答案</summary>

   `List.of` 是 **JDK 9+ 的不可变集合**：连 `set` 都抛 `UnsupportedOperationException`，且**不允许 null**（`List.of(null)` 直接 NPE）。`Arrays.asList` 是「固定大小但可 `set`」（且允许 null）。二者都**不能 add/remove**，但语义不同。

   </details>


## B 组 · 边界

6. `Arrays.asList(new int[]{1,2,3}).size()` 是多少？为什么不报错却错了？

   <details><summary>参考答案</summary>

   是 **1**（不是 3）。因为 `Arrays.asList` 的签名是 `List<T> asList(T... a)` → 传入 `int[]` 会被当成**一个元素**（`T` 是 `int[]`）→ 得到 `List<int[]>`，size=1。**不报错但结果全错**（最阴的一类）。要 `List<Integer>` 要用 `IntStream.of(1,2,3).boxed().collect(...)` 或手动装箱。

   </details>

7. 什么情况下 `subList` 的修改会真的改到原集合？

   <details><summary>参考答案</summary>

   `subList` 的 `set/clear/remove` 等**修改操作会作用在原集合上**（它共享同一份数组）。例如 `list.subList(0,2).clear()` 会真的删掉原 list 的前两个元素（不是删子列表）。这是视图的「写穿透」。

   </details>

8. `Collections.unmodifiableList(list)` 之后，原 list 变了会怎样？

   <details><summary>参考答案</summary>

   `unmodifiableList` 也是**视图（包装）**，不是拷贝 → 原 list 变了，这个不可变视图**也变**（只是你不能通过它改）。所以「不可变」只保证「你改不了」而不是「它不变化」。要真正快照需要 `List.copyOf`/`new ArrayList<>(...)`。

   </details>

9. 为什么这些 bug 在单元测试里很难暴露？

   <details><summary>参考答案</summary>

   因为单测往往是「单接口、小数据、只读遍历」→ 只读遍历 `asList` 完全正常；`subList` 也正常。只有**走到「add/remove」路径**或**原集合被改**才会抛异常。要暴露：① 专门写「改结构」的用例；② 用 `int[]` 这种「静默错」的输入；③ 属性测试。

   </details>

10. `String.split` 的返回值能直接 `add` 元素吗？

   <details><summary>参考答案</summary>

   不能。`String.split` 返回的是**数组**（`String[]`）→ 不能 `add`。想变成可变的 List 要 `new ArrayList<>(Arrays.asList(split result))` 或 `Arrays.stream(...).collect(Collectors.toList())`。常见写法 `Arrays.asList(str.split(","))` 之后又 `add` → 抛异常。

   </details>


## C 组 · 隐患

11. `bigList.subList(0, 10)` 后只保留子列表，会有什么内存问题？

   <details><summary>参考答案</summary>

   **内存泄漏**：`subList` 视图**强引用原 list**（共享数组）→ 即使你只保留 10 个元素的子列表，原 list 的整个数组也无法被回收（如果原列表很大，就会泄漏一大块内存）。要避免：`new ArrayList<>(bigList.subList(0, 10))`（拷贝一份）后丢弃原 list。

   </details>

12. 如果分页返回 `subList` 给上层，上层又改了原集合，会发生什么？

   <details><summary>参考答案</summary>

   上层拿到 `subList` 视图，又去改原集合 → 上层再操作这个视图 → `ConcurrentModificationException`（视图失效）。所以**永远不要返回内部集合的视图给上层**（返回不可变/拷贝）。

   </details>

13. 如果 `ResultSet` 被当成"集合快照"使用，会有什么问题？

   <details><summary>参考答案</summary>

   `ResultSet` 是**游标（流）**，不是快照：① 边读边被修改/连接关了就不能读了；② 拿到后如果不关连接会占用连接；③ 默认 `ResultSet` 只能向前、一次性读完（`next()`）。要「快照」得读完进内存（但这又回到内存问题）或做缓存。所以它和「集合快照」语义完全不同。

   </details>


## D 组 · 迁移

14. `Map.keySet()` / `values()` 是视图吗？修改 Map 会怎样？

   <details><summary>参考答案</summary>

   `Map.keySet()`/`values()`/`entrySet()` 都是**视图**：**修改 Map 会反映到视图上**（如 `keySet().remove()` 会删 Map 的条目——反过来也一样）。在遍历 `keySet` 时修改 Map（结构性）会抛 `ConcurrentModificationException`。所以「返回 keySet 给外部」= 暴露了 Map 内部结构。

   </details>

15. 你项目里有没有"返回内部集合"的地方？调用方改了会怎样？

   <details><summary>参考答案</summary>

   答题要点：① 返回集合的接口（`getXxxList()`）是否返回了 `list` 本体/视图 → 调用方一改就污染内部状态；② 正确做法：返回 `List.copyOf(list)`/`Collections.unmodifiableList`（但要清楚它是视图）；③ 用 `subList` 返回分页结果给上层同样有风险；④ 排查：搜索返回类型是 `List`/`Map` 的 `return this.xxx`。

   </details>

16. 你会用什么工程手段避免"修改了不该修改的集合"？

   <details><summary>参考答案</summary>

   ① **防御性拷贝**（`List.copyOf`/`new ArrayList<>`）在「返回给外部」和「接收外部集合」两处都做；② 返回**不可变**视图（但要知道它仍是视图 → 要不可变快照就用 `List.copyOf`）；③ 禁止 `Arrays.asList`/`SubList` 做可变操作（静态检查：`.add(` 在同一表达式）；④ 用 **Guava/Java 不可变集合**（`ImmutableList`）表达意图；⑤ 单元测试覆盖「修改返回值不影响内部状态」。

   </details>


---

## 自评标准

| 答出情况 | 对应级别 |
|---|---|
| 说"包一层 new ArrayList" | 中级：记结论 |
| 能说清视图/拷贝、固定长度 vs 不可变 | 准高级：懂机制 |
| `int[]` 静默错误 + 视图内存泄漏 + 防御性拷贝 | 高级：能防住 |
