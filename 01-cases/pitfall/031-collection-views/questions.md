# 031 集合视图 · 追问链（16 问）

> 陷阱题：追问"视图 vs 拷贝"和"什么时候不报错"。

---

## A 组 · 机制

1. `Arrays.asList` 返回的到底是什么类？为什么 `add` 会抛异常？
2. `subList` 是拷贝还是视图？从哪能看出来？
3. 为什么 `subList` 之后原列表增删会抛 `ConcurrentModificationException`？
4. `Arrays.asList` 能 `set` 吗？为什么能？
5. `List.of` 和 `Arrays.asList` 有什么区别？

## B 组 · 边界

6. `Arrays.asList(new int[]{1,2,3}).size()` 是多少？为什么不报错却错了？
7. 什么情况下 `subList` 的修改会真的改到原集合？
8. `Collections.unmodifiableList(list)` 之后，原 list 变了会怎样？
9. 为什么这些 bug 在单元测试里很难暴露？
10. `String.split` 的返回值能直接 `add` 元素吗？

## C 组 · 隐患

11. `bigList.subList(0, 10)` 后只保留子列表，会有什么内存问题？
12. 如果分页返回 `subList` 给上层，上层又改了原集合，会发生什么？
13. 如果 `ResultSet` 被当成"集合快照"使用，会有什么问题？

## D 组 · 迁移

14. `Map.keySet()` / `values()` 是视图吗？修改 Map 会怎样？
15. 你项目里有没有"返回内部集合"的地方？调用方改了会怎样？
16. 你会用什么工程手段避免"修改了不该修改的集合"？

---

## 自评标准

| 答出情况 | 对应级别 |
|---|---|
| 说"包一层 new ArrayList" | 中级：记结论 |
| 能说清视图/拷贝、固定长度 vs 不可变 | 准高级：懂机制 |
| `int[]` 静默错误 + 视图内存泄漏 + 防御性拷贝 | 高级：能防住 |
