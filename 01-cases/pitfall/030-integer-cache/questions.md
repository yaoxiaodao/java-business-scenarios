# 030 Integer 缓存 · 追问链（16 问）

> 陷阱题：追问"什么时候看起来正常"，因为这才是 bug 难找的原因。

---

## A 组 · 机制

1. `Integer a = 127, b = 127; a == b` 为什么是 true？

   <details><summary>参考答案</summary>

   因为 **`Integer` 有内部缓存（`IntegerCache`）**：JLS 规定 `-128..127` 范围内的 `Integer` 装箱返回的是**同一个缓存对象** → `a == b` 比较引用 → true。所以 `Integer a = 127` 与 `b = 127` 指向同一对象。

   </details>

2. 这个缓存范围是谁规定的？能改吗？改了有什么风险？

   <details><summary>参考答案</summary>

   是 **Java 语言规范（JLS §5.1.7）** 规定的（`-128..127` 必须缓存），实现是 `IntegerCache` 内部类（默认就是这个范围）。**能改**：`-XX:AutoBoxCacheMax=1000`（把上限调大）或 `Integer.IntegerCache.high` 系统属性。**风险**：只是把边界推远 → 超过新边界的值依然会出错（而且不同 JVM 参数下行为不同，更难排查），不要依赖它来「修 bug」。

   </details>

3. 为什么 `Integer x = 1000; int y = 1000; x == y` 又是 true？

   <details><summary>参考答案</summary>

   因为**一边是基本类型 → 触发自动拆箱**：`x` 被拆成 `int`，然后做**数值比较**（不是引用比较）→ 1000 == 1000 为 true。`Integer` 与 `int` 比较时，`Integer` 会被拆箱（因此也可能出现 NPE：如果 `Integer` 是 null）。

   </details>

4. `Integer` 的 `==` 和 `equals` 分别在比什么？

   <details><summary>参考答案</summary>

   `==` 比较**对象引用/地址**（对 `Integer` 是看是不是同一个对象）；`equals` 比较**值**（`Integer.equals` 比较内部 int 值）。所以 `new Integer(1000).equals(new Integer(1000))` 为 true，而 `==` 为 false。

   </details>

5. `Long`、`Short`、`Character` 有同样的缓存行为吗？

   <details><summary>参考答案</summary>

   有：`Long`/`Short`/`Byte`/`Character` 都有缓存（`Byte` 全部缓存、`Short`/`Long` 也缓存 `-128..127`、`Character` 缓存 0..127）。规则类似。`Double`/`Float` **没有**缓存（所以 `Double == Double` 基本永远 false，除非同一对象）。

   </details>


## B 组 · 边界

6. 为什么这个 bug 在测试环境几乎不会出现？

   <details><summary>参考答案</summary>

   因为测试数据里 `status` 都是 **0/1**、用户 id 都是**小于 128** 的数 → 全在缓存范围内 → `==` 永远 true。只有真实数据超过 128 才会暴露（线上用户 id 都是几百万）。这就是「有时对有时错、看起来随机」的原因。

   </details>

7. 从数据库/JSON 反序列化出来的 `Integer`，踩坑概率更高还是更低？为什么？

   <details><summary>参考答案</summary>

   **更高**（很多踩坑都是这么来的）：从 DB 取出来的 `Integer` 是**新对象**（或不同对象）；JSON 反序列化出来的也是**新对象**（不经过 `Integer.valueOf` 的缓存？—— 要看库，但总之不要依赖它）。所以「反序列化出来的值用 `==` 比」几乎必错。

   </details>

8. `Integer x = null; if (x > 0)` 会发生什么？和本题是同一个根源吗？

   <details><summary>参考答案</summary>

   **NPE**（空指针）：自动拆箱 `x.intValue()` 时 `x` 为 null → `NullPointerException`。和本题**是同一个根源**（自动拆箱/装箱机制）：一边是「缓存导致的引用相等误判」，一边是「null 拆箱导致 NPE」——都是「包装类型与基本类型混用」的坑。

   </details>

9. `Map<Integer, String>` 用 `Integer` 作 key 会不会有问题？为什么？

   <details><summary>参考答案</summary>

   `Map<Integer,String>` 用 `Integer` 作 key **没问题**：`HashMap` 看的是 `hashCode()` 和 `equals()`（`Integer` 都正确实现了值语义）。问题只在**你用 `==` 比较**时。所以「包装类型作 key 安全，作 `==` 不安全」。

   </details>

10. Lombok 生成的 `equals` 会不会有这个问题？

   <details><summary>参考答案</summary>

   不会有这个问题：Lombok 生成的 `equals` 用的是 `Objects.equals`/`==` 对 null 安全（并且是 `equals` 比较值），不是 `==` 比引用。**手写 `equals`/`compare`** 时才会踩。

   </details>


## C 组 · 排查

11. 线上出现"部分用户判断失效，且看起来随机"，你怎么定位到这个问题？

   <details><summary>参考答案</summary>

   排查：① 看「失效」的用户是否有**数值规律**（如 id > 127）；② 搜代码里对 `Integer` 字段/常量的 `==`（IDE 查 `NumberEquality` 检查/SpotBugs）；③ 打印两个变量的 `System.identityHashCode` 看是不是同一对象；④ 修复：改成 `equals` 或改 `int`。

   </details>

12. 如果日志只打印了值（1000 == 1000 为 false），你会怎么解释给同事听？

   <details><summary>参考答案</summary>

   解释：`Integer` 有 `-128~127` 的**缓存池**（装箱时复用同一对象），超出范围每次 `valueOf` 会 `new` 新对象；`==` 比的是对象地址。所以 1000 的两个 `Integer` 是不同对象 → 不等。而和 `int` 比时会被拆箱成值比较 → 又相等。所以结论：**包装类型一律用 `equals`/`Objects.equals`，或直接用 `int`**。

   </details>

13. 怎么批量排查项目里所有可疑的 `==` 包装类型比较？

   <details><summary>参考答案</summary>

   ① IDE：`NumberEquality` 检查（IDEA 自带）；② 静态分析：SpotBugs/ErrorProne/Checkstyle 规则；③ 正则/grep 搜 `==` 附近有 `Integer`/`Long` 的；④ 加 ArchUnit/自定义规则（禁止包装类型用 `==`）；⑤ 代码规范写死「包装类型一律 equals」。

   </details>


## D 组 · 建模

14. 状态、等级这类字段，你会选 `Integer`、`int` 还是 `enum`？依据是什么？

   <details><summary>参考答案</summary>

   **状态/等级这类字段优先用 `int`（值语义）或 `enum`**，不用 `Integer`：① `int` 不存在 null（没有拆箱 NPE）；② `enum` 表达力强、类型安全（不会拿错值）；③ `Integer` 需要判 null（业务上到底允不允许 null？）。唯一用 `Integer` 的场景：**字段可空**（DB 里允许 NULL 的业务含义）。

   </details>

15. `BigDecimal` 的 `equals` 和 `compareTo` 有什么区别？和本题有什么共性？

   <details><summary>参考答案</summary>

   `BigDecimal.equals` **比较「值 + 标度（scale）」**（`1.0` 与 `1.00` 不等）；`compareTo` **只比较数值**（相等返回 0）。**共性**：都是「`==`/`equals` 的语义与直觉不同」→ 都要用**明确的方法**（`compareTo`/`equals`）且知道在比什么。坑：用 `equals` 做金额比较会误判。

   </details>

16. 你项目里有没有"包装类型 + 常量比较"的代码？现在能想到几处？

   <details><summary>参考答案</summary>

   答题要点：① 有没有 `Integer`/`Long` 用 `==` 比；② 有没有 `Integer` 参与运算（拆箱 NPE）；③ 常见场景：状态枚举常量、`Integer` 类型的 id、`Long` 主键。改法：`Objects.equals` 或改 `int`/`enum`；并加静态检查规则防止再犯。

   </details>


---

## 自评标准

| 答出情况 | 对应级别 |
|---|---|
| 只说"要用 equals" | 中级：记结论 |
| 能解释缓存区间与装箱、说明何时隐藏 | 准高级：懂机制 |
| 工程约束 + 拆箱 NPE + 类型选型 | 高级：能防住 |
