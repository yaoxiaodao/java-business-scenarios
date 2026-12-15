# 018 内存泄漏 / OOM · 追问链（16 问）

> 排查题：追问的是判断依据，不是名词。

---

## A 组 · 路径

1. 内存涨了，第一个判断是什么？为什么它决定了后面所有动作？

   <details><summary>参考答案</summary>

   第一个判断是 **Full GC 之后能不能降回基线**：能降 → 是「**不够用/峰值大/缓存无上限**」（容量问题，调大堆/加缓存上限/优化单次内存）；不能降 → 是「**泄漏**」（对象一直被强引用）。两者处置完全相反（找泄漏 vs 扩容量），所以必须先分清。

   </details>

2. Full GC 后老年代能降回基线，说明什么？该怎么办？

   <details><summary>参考答案</summary>

   说明不是泄漏，而是**容量不足/峰值太大/缓存没有上限**（如本地缓存没设 size）。处置：① 检查缓存是否无上限（Caffeine 必须设 `maximumSize` + TTL）；② 分析峰值时的对象构成（是不是一次批处理把一堆对象读进堆）；③ 调大堆/加机器只能治标，要找「峰值时谁在占」。

   </details>

3. 为什么建议现在就 dump，而不是等下次 OOM？

   <details><summary>参考答案</summary>

   因为**泄漏的对象可能只在特定时刻存在**（比如某个定时任务期间、某个缓存被填充时），等 OOM 时可能已经被回收/变形，或者 OOM 触发的 dump 因磁盘满/进程被杀而拿不到。**现在就 dump**（`jmap -dump:live`）+ 打开 `-XX:+HeapDumpOnOutOfMemoryError` 保底。注意 dump 会 STW，挑低峰。

   </details>

4. `jmap -histo:live` 里的 `live` 是什么意思？为什么重要？

   <details><summary>参考答案</summary>

   `-histo:live` 会**先触发一次 Full GC**，然后只统计「活对象」。区别：不带 live 会把可回收的对象也算进去（你看到大量垃圾，误判）。带 live 看到的才是「真正泄漏的强引用对象」，所以关键看 `-histo:live`。

   </details>

5. 为什么要对比两次 dump，而不是只分析一次？

   <details><summary>参考答案</summary>

   因为单次 dump 只能看「谁大」，**看不出「谁在增长」**。对比两次（间隔 30–60 分钟）→ **实例数增长最快的那个类就是泄漏点**。单次 dump 里最大的 `byte[]` 可能是正常的缓冲（如大文件/图片），只有「持续增长」才说明泄漏。

   </details>


## B 组 · 判据

6. 静态 Map 做缓存，最典型的症状是什么？

   <details><summary>参考答案</summary>

   最典型症状：`jmap -histo:live` 里 **HashMap/HashSet 的实例数或 size 持续增长**，Key 是业务对象（用户 ID/请求 ID），条目数只进不出。判断：如果它是静态 Map 且没有 eviction/上限 → 必然泄漏（随时间线性增长到 OOM）。

   </details>

7. ThreadLocal 在线程池里为什么会泄漏？正确写法是什么？

   <details><summary>参考答案</summary>

   **线程池复用线程**：ThreadLocal 的值挂在 `Thread` 的 `ThreadLocalMap` 里，线程不销毁 → 值永远不被回收（即使 `ThreadLocal` 本身被 GC，Entry 还留 value → 经典泄漏）。正确写法：`try { ... } finally { tl.remove(); }`；或用 `InheritableThreadLocal` 小心传递。

   </details>

8. 堆内对象正常但 RSS 一直涨，你会先怀疑哪些东西？

   <details><summary>参考答案</summary>

   堆内对象正常但 RSS 涨 → 查**堆外**：① **Direct ByteBuffer**（NIO/Netty，`-XX:MaxDirectMemorySize`）；② **Metaspace**（动态代理/CGLIB 生成的类多 → 类加载器泄漏）；③ **线程栈**（线程数暴涨 × 1 MB）；④ JNI/本地库/glibc malloc 碎片；⑤ 内存映射文件。用 `NativeMemoryTracking`（`-XX:NativeMemoryTracking=summary`）定位。

   </details>

9. Metaspace 持续上涨通常意味着什么？

   <details><summary>参考答案</summary>

   **动态生成类过多**（CGLIB 代理、反射、`ScriptEngine`、热部署）→ 每种新生成的类都占 Metaspace 且不易卸载。常见于「每次请求都创建新的代理/ClassLoader」或「热部署没卸载旧类加载器」。排查：`jstat -gc` 看 `MC/MU` 持续涨；`-XX:+TraceClassLoading`/MAT 看类加载器引用。

   </details>

10. `jmap` 看到最大的 `byte[]`，能直接断定它是元凶吗？为什么？

   <details><summary>参考答案</summary>

   不能。`byte[]` 是**最普通的数据载体**（文件缓冲、图片、序列化结果、日志拼接临时对象），大小最大不代表泄漏。要看的是 **Path to GC Roots**（谁引用着它，是不是永远不会释放）以及 **它是否持续增长**（两次 dump 对比）。

   </details>


## C 组 · 极端

11. 如果 dump 文件 8 GB，机器内存不够分析，怎么办？

   <details><summary>参考答案</summary>

   8 GB dump 要先能分析：① 用 **MAT 的索引服务/`MemoryAnalyzer` 命令行**（`ParseHeapDump` 生成索引后再用）；② 若机器内存不够，**在更大的机器上分析**（或上云临时机）；③ 用 **`jmap -histo:live` 先粗筛**（不用 dump 就能看类统计）；④ 用 **JFR 持续录制**（低开销，事后导出分析）。

   </details>

12. 如果泄漏只在每天某个时间点发生（比如定时任务跑完），你怎么抓？

   <details><summary>参考答案</summary>

   抓「那个时间点」的现场：① **提前设定自动 dump**（如定时任务前后各 dump 一次，或加 `-XX:+HeapDumpOnOutOfMemoryError`）；② 用 **JFR/`jcmd GC.heap_dump` 在任务点前后各 dump**；③ 在该任务的入口/出口打日志看对象增长；④ 如果是「任务跑完才涨」，可能是任务把结果缓存/事件留在了静态结构里（如 `static List`）。

   </details>

13. 如果是容器（Pod）被 OOMKilled，你在容器里看不到任何 Java 报错，怎么查？

   <details><summary>参考答案</summary>

   容器 OOMKilled 时进程**直接被内核杀掉**（没有 Java OOM 异常、没有 dump、JVM 日志可能被截断）。查法：① `kubectl describe pod` / `kubectl get events` 看到 `OOMKilled`（确认是内存不是磁盘）；② 容器限额 vs 堆大小（**堆外 + 元空间 + 线程栈** 是否超了 limit）；③ 提前开 `-XX:+HeapDumpOnOutOfMemoryError` 并挂载持久化卷（否则 dump 随容器消失）；④ 看 `dmesg` 的 OOM killer 记录；⑤ 用「`-Xmx` = limit 的 60–70%」留余量。

   </details>

14. 如果怀疑是第三方库泄漏，你怎么证明？

   <details><summary>参考答案</summary>

   证明：① **两次 dump 对比**看到该库相关的类/集合持续增长；② **关掉该库（或某个功能）跑一天**看是否还涨（A/B 对比）；③ 用 MAT 的 `Path to GC Roots` 看根是不是该库的静态字段/缓存；④ 看该库的版本是否有已知泄漏 issue（升级验证）；⑤ **最小复现**：写一个只调该库的小程序跑循环看内存曲线。

   </details>


## D 组 · 预防

15. 本地缓存必须配置哪两个参数？为什么两个都要？

   <details><summary>参考答案</summary>

   **`maximumSize`（容量上限）+ `expireAfter`（过期时间）**，两个都要：只有上限 → 热点数据被挤掉但冷却数据不淘汰；只有 TTL → 高 QPS 下短时间仍能塞进很多 → 内存峰值不可控。两者结合才能让**内存有界且命中率高**。

   </details>

16. 你会设计什么监控来提前发现"慢性泄漏"？

   <details><summary>参考答案</summary>

   监控：① **堆使用率（Full GC 后）** 持续上升趋势（不是瞬时值）→ 告警「Full GC 后 > 85% 持续 10 分钟」；② **老年代增长率**（每小时涨多少 MB）→ 慢性泄漏的早期信号；③ Full GC 频率/停顿时间；④ **Metaspace/RSS**（堆外）；⑤ 定期（每周）自动 dump 对比类实例数。

   </details>


---

## 自评标准

| 答出情况 | 对应级别 |
|---|---|
| 只说"用 MAT 分析" | 中级：知道工具 |
| 能分泄漏/不够用，会用 histo:live，会双 dump 对比 | 准高级：有方法 |
| 覆盖堆外三兄弟 + 编码规范预防 | 高级：有体系 |
