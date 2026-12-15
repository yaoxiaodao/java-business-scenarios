# 062 开放平台接口签名 · 追问链（16 问）

> 用法：**合上 README，逐条口述。** 答不上的记进 `03-engine/断点清单.md`。

---

## A 组 · 边界

1. 开放平台没有登录态，怎么证明「这次请求是我发的」？

   <details><summary>参考答案</summary>

   用**共享密钥 + 签名**：请求里带 `appId`、`timestamp`、`nonce`、`signature`；服务端按 appId 取出 secret、按约定拼串（method+path+排序后的参数+timestamp+nonce）用 HMAC 算出签名并比对 → 只有双方知道 secret，所以能证明「是你发的（或持有 secret 的人发的）」且「参数没被改」。

   </details>

2. 签名、时间戳、nonce 分别解决什么问题？缺一个会怎样？

   <details><summary>参考答案</summary>

   **签名**：防**参数被篡改**（改一个字段签名就对不上）；**时间戳**：防**过期重放**（超过窗口就拒）；**nonce**：防**窗口内重放**（同一 nonce 只能用一次）。缺签名 → 可改金额；缺时间戳 → 可无限重放；缺 nonce → 可在窗口内重放同一请求（如重复发货）。

   </details>

3. 为什么 `appId` 不能当凭证？

   <details><summary>参考答案</summary>

   `appId` 是**公开的标识**（谁都能看到/猜到），它只是「名字」不是「凭证」。证明身份需要「**只有双方知道的 secret**」（用 secret 做 HMAC 签名）。只验 appId 存在 = 谁都能冒充（就像只报身份证号不验证身份）。

   </details>

4. 签名为什么要「参数按字典序排序」再拼？不排序行不行？

   <details><summary>参考答案</summary>

   因为服务端要**用同样的方式重算签名**才能比对 → 两边必须用**同一个参数拼接顺序**（字典序是约定俗成的确定性规则）；不排序 → 客户端用参数A顺序算、服务端用B顺序算 → 永远对不上（且不同语言的 map 遍历顺序不同）。所以「排序后拼串」是签名的标准做法。

   </details>

5. 为什么签名要签「method + path + 所有业务参数」，而不只是 body？

   <details><summary>参考答案</summary>

   只签 body 的话：① 攻击者可以**换 path/method**（把同一个签名用到别的接口，如把「查询」的签名用到「退款」）；② 可以改 **timestamp/nonce**（改时间戳延后有效期 / 复用 nonce）；③ query 参数可改。所以要签「**方法 + 路径 + 所有业务参数（query+body）+ timestamp + nonce**」。

   </details>


## B 组 · 失效

6. 只做签名、不做时间戳和 nonce，会被怎么攻击？

   <details><summary>参考答案</summary>

   只做签名 → 截获一次合法请求后可以**无限重放**（请求本身合法、签名也对 → 服务端通过）→ 反复发货/反复退款/反复下单（[同 043](/cases/idempotent-retry)）。所以必须「时间戳 + nonce」。

   </details>

7. 时间戳窗口设 1 天，会有什么问题？设 10 秒呢？

   <details><summary>参考答案</summary>

   1 天 → 被截获后**能重放一天**（窗口太大 = 等于没防；应该 **±5 分钟**量级，通过 NTP 对齐时钟）。10 秒 → 客户端时钟偏差/网络延迟就可能被误拒（失败率高）→ 需要 5 分钟量级容错。实践：±5 分钟（同时要求客户端 NTP 校时）。

   </details>

8. nonce 存内存里（不用 Redis），多实例部署会怎样？

   <details><summary>参考答案</summary>

   **多实例部署会失效**：nonce 存 A 实例内存，请求被负载均衡到 B 实例 → B 没见过该 nonce → 放行 → 重放成功；重启也丢。必须**共享存储**（Redis `SETNX` + TTL），且 TTL ≥ 时间窗（如 10 分钟）。

   </details>

9. 签名比较用 `String.equals` 有什么风险？应该怎么做？

   <details><summary>参考答案</summary>

   `String.equals` 是**短路比较**（第一个字节不同就返回）→ 时间差异可被测量 → 理论上可逐字节猜测签名（**时序攻击**）。应使用**常量时间比较**：`MessageDigest.isEqual(a.getBytes(), b.getBytes())`（JDK 提供）或 `HmacUtils` 的常量时间比较。

   </details>

10. 密钥泄露了怎么办？怎么做到不停机轮换？

   <details><summary>参考答案</summary>

   视为**已泄露** → 立刻**轮换**：① 支持**双密钥**（一个 appId 同时有 oldSecret/newSecret，两个都验通过）→ 通知对方切换到新密钥；② 观察一段时间（确认对方已切）→ 停用旧密钥；③ 全程**不停机**。另外要能**主动吊销**（app 被封/密钥泄露）。

   </details>


## C 组 · 极端

11. 每秒 1 万次调用，nonce 去重存 Redis 有什么问题？怎么压？

   <details><summary>参考答案</summary>

   1 万 QPS × nonce 存储（TTL 10 分钟 = 1 万 × 600 = 600 万条 TTL 记录）→ Redis 内存可控（几 MB 级，每条几十字节）；**压法**：① Redis 集群分片（按 appId/nonce 哈希）；② TTL 刚好等于时间窗口；③ 用 `SET NX EX` 一条命令（不用先查后写）；④ 极端量可以「**请求序号**」替代（每 app 单调递增，服务端记录最大序号，只接受更大的）。

   </details>

12. 如果同一个 appId 的请求是并发的，nonce 方案会有并发问题吗？

   <details><summary>参考答案</summary>

   并发没有大问题：同一 appId 的并发请求 nonce 不同（随机/递增）→ `SETNX` 各自成功；但如果同一 nonce 并发（重放）→ 只有第一个 `SETNX` 成功 → 其他被拒（这就是幂等性，正确行为）。注意：**nonce 生成要足够随机**（UUID/随机数）避免不同请求撞车（撞了会被误拒）。

   </details>

13. 如果要求「防重放」同时不依赖时间戳（如设备时钟不准），怎么设计？

   <details><summary>参考答案</summary>

   不依赖时间戳的防重放：**请求序号（单调递增）**——每个 app 维护一个递增 `seq`，服务端记录「见过最大 seq」（或被拒的窗口），拒绝重复/更小的 seq。代价：**并发/乱序**（先发后到）会误拒 → 需要「滑动窗口」（允许 ±N 的乱序）；要**持久化**（服务端状态）。所以一般还是「时间戳 + nonce」更简单。

   </details>

14. 攻击者截获一个合法请求，能改什么？改完能生效吗？

   <details><summary>参考答案</summary>

   能改**任何被签名的参数**吗？不能 —— 改一个字节签名就对不上（HMAC 抗碰撞）。**没被签名的参数**可以改（这是常见漏洞：只签了 body 没签 path/query → 被改）→ 所以要**签全部参与业务逻辑的字段**；此外**重复的 key、空值、Unicode 归一化**都要在协议里约定好（否则两端算出来的串不同 → 对不上，或被攻击者构造歧义）。

   </details>


## D 组 · 迁移

15. 我们主动调对方（webhook 发出）和对方调我们，签名方向有什么区别？

   <details><summary>参考答案</summary>

   方向相反：**对方调我们** → 对方用**我们给的 secret 签名**，我们用同一个 secret 验签（我们在验证方）；**我们调对方（webhook）** → **我们用 secret 签名**（发出去的请求头带签名 + timestamp + nonce），**对方验**。机制一样，只是「谁签、谁验」反过来（secret 仍由双方共享）。

   </details>

16. 你项目里有没有对外/对内的开放接口？现在是怎么鉴权的？

   <details><summary>参考答案</summary>

   答题要点：① 有没有对外/对内开放接口（第三方、其他系统、webhook）；② 现在怎么鉴权（appId？token？签名？）；③ 有没有时间戳（防过期）和 nonce（防重放）；④ 签名覆盖哪些字段（有没有漏 path/query/timestamp）；⑤ 密钥存在哪、能不能轮换；⑥ 有没有业务幂等键（防重放之外的重复提交）。

   </details>


---

## 自评标准

| 答出情况 | 对应级别 |
|---|---|
| 「appId + secret 拼串 MD5」 | 中级：有想法 |
| HMAC + 时间戳 + nonce + 常量时间比较 | 准高级：懂防护 |
| 双密钥轮换 + Redis nonce + 权限配额 + 与业务幂等配合 | 高级：能设计 |
