# 057 反序列化与文件上传漏洞 · 追问链（16 问）

> 用法：**合上 README，逐条口述。** 答不上的记进 `03-engine/断点清单.md`。

---

## A 组 · 边界

1. 为什么「上传文件到 Web 可访问目录」会变成代码执行？

   <details><summary>参考答案</summary>

   因为「Web 可访问目录」里的文件会被 **Web 容器当脚本/页面处理**（如 `.jsp` 被 Tomcat 编译执行、`.php` 被 Apache 执行）。传一个 `shell.jsp` 到 `webapps/ROOT/upload/` → 通过 URL 访问 `/upload/shell.jsp` → **执行任意代码**（webshell）。所以「存哪里」比「校验什么」更根本。

   </details>

2. 只校验扩展名或 Content-Type，为什么不够？

   <details><summary>参考答案</summary>

   因为两者都是**客户端可控**的：① 扩展名可以改（`shell.jsp` 改成 `shell.jpg`，如果服务端按「原扩展名」保存/回显，可能又变成可执行；双扩展名 `x.jsp.jpg` 在不同解析器下行为不同）；② Content-Type 也是客户端发的（可任意改）；③ `%00` 截断（老版本）→ 绕过；④ 服务端解析也可能按内容猜类型。所以要看**魔数（文件头）+ 白名单 + 不依赖原始名/类型**。

   </details>

3. Java 反序列化（`ObjectInputStream.readObject`）为什么危险？

   <details><summary>参考答案</summary>

   因为 `readObject` 会**按字节流里的类名创建对象**，并调用它们的 `readObject`/`readResolve` 等方法来「恢复对象」→ 攻击者可以构造**对象图**，让这些方法链式触发（gadget chain）执行任意命令。**根本问题：不可信数据里说的「类名」被照做了**。

   </details>

4. 什么是 gadget chain（利用链）？它需要什么条件？

   <details><summary>参考答案</summary>

   **gadget chain** = 一串「能在反序列化过程中被依次调用、最终执行命令」的类方法链（如 `InvokerTransformer` → `Runtime.exec`，经典 commons-collections 链）。它需要：① 类路径上存在可用的 gadget 类（第三方库）；② 允许反序列化不可信数据；③ 没有白名单/过滤。所以「引入的库越多，可用 gadget 越多」。

   </details>

5. 为什么 Jackson/Fastjson 的多态类型也会成为注入点？

   <details><summary>参考答案</summary>

   因为 Fastjson/Jackson 的**多态类型**（`@type` / `@class` / `enableDefaultTyping`）会根据 JSON 里的类名实例化任意类 → 同样可被构造 gadget chain（跟 `readObject` 类似）。所以「JSON 就一定安全」是误区：**开了多态 = 变回反序列化风险**。Fastjson `< 1.2.83` 有多个 autoType RCE 漏洞。

   </details>


## B 组 · 失效

6. 上传时用「UUID 重命名 + 公开 URL」，还有风险吗？

   <details><summary>参考答案</summary>

   有。① 用 UUID 重命名**解决了「路径/名字可操控」**（不会覆盖别人文件、不会用原名当执行文件名）；② **公开 URL** → 任何人可访问（如果里面有敏感内容/可被当 HTML 渲染 → 存储型 XSS/信息泄露）；③ 若「上传目录仍在 Web 根下、可执行」→ 即使用 UUID，**可执行性还在**（UUID 名 + `.jsp` 仍执行）。所以还要：**独立域名/对象存储（不可执行）+ 鉴权下载 + 内容校验**。

   </details>

7. 什么是 zip slip？怎么防？

   <details><summary>参考答案</summary>

   **zip slip**：解压 zip 时，zip 里的文件名可以是 `../../etc/passwd`（带路径穿越）→ 解压程序按路径写 → **写到目标目录之外**（覆盖任意文件）。防：① 解压前/后**校验每个条目的路径**（解析后必须在目标目录内，禁止 `..`/绝对路径）；② 用 `Path.normalize()` 后 `startsWith(baseDir)` 校验；③ 限制解压大小/数量。

   </details>

8. 什么是 zip bomb？怎么防？

   <details><summary>参考答案</summary>

   **zip bomb**：一个「很小的压缩包，解压后几十 GB」（如 42 KB → 4 PB）→ 解压时把磁盘/内存打满 → 服务不可用。防：① 限制**解压后总大小**与**文件数量**（不是只看压缩包大小）；② **流式解压并计数**，超限立即中断；③ 限制压缩比；④ 解压到配额目录/隔离环境。

   </details>

9. 为什么「反序列化只解析成 Map」也会被利用？

   <details><summary>参考答案</summary>

   因为 `readObject` 的危险**发生在「实例化/调用」阶段**（不是「最终得到什么类型」）。即使你最后只把它当 `Map` 用，**在反序列化过程中**已经触发了 gadget 的方法调用 → 命令已经执行了。「解析成什么都没用」，因为伤害在解析过程里。

   </details>

10. Fastjson 开了 `autoType` 会怎样？怎么做才对？

   <details><summary>参考答案</summary>

   `autoType` 允许 JSON 里写 `@type` 指定类名 → 任意类实例化 → RCE。正确做法：① **关闭 autoType**（`ParserConfig.getGlobalInstance().setAutoTypeSupport(false)`，默认就应关闭）；② 升级到安全版本；③ 用 **`safeMode=true`**（完全禁用 autoType，且无例外）；④ 或先用 `JSON.parseObject(json, 明确DTO.class)`（指定目标类，不需要 `@type`）。

   </details>


## C 组 · 极端

11. 如果上传目录可执行且已上线，怎么判断有没有被上传过后门？

   <details><summary>参考答案</summary>

   排查：① **看上传目录下有没有可疑文件**（非业务命名的、非预期类型的、`.jsp/.php/.sh`、最近修改时间）；② 看 **Web 访问日志**有没有访问 `*.jsp`/`*.php` 的请求；③ 对比文件清单（基线比对：新增/修改的文件）；④ 看是否有**外连**（webshell 通常回连 C2）→ 查出网连接/告警；⑤ **应急**：隔离机器、断出网、备份后取证、重装/轮换凭据。

   </details>

12. 如果解析库自身有 RCE 漏洞（如某图片库），你怎么兜底？

   <details><summary>参考答案</summary>

   解析库 RCE（如某图片库的畸形图片漏洞）：① **不在主进程里解析**（放到沙箱/独立服务/低权限容器）；② **用最新版**（补丁）；③ **按魔数+白名单**限制类型（不接受任意格式）；④ **资源限制**（超时/内存/CPU）；⑤ **隔离**（解析服务无内网访问、无凭据）。这是「纵深防御」——即使用了安全库也可能有 0day。

   </details>

13. 如果攻击者上传了能被执行的文件，但系统限制它不能执行，还有什么危害？

   <details><summary>参考答案</summary>

   即使不能执行，也有危害：① **存储型 XSS**（HTML/SVG 被浏览器渲染）；② **钓鱼**（托管攻击者的页面）；③ **文件覆盖/存储滥用**（占用磁盘/流量）；④ **绕过分发**（你的域名被用来传播恶意内容 → 品牌风险/被拉黑）；⑤ 若上传的是压缩包/文档 → 被下载后用户中毒。所以「不能执行」不够，还要「不能渲染 + 可追溯 + 可删除」。

   </details>

14. 内网服务之间传的对象可以反序列化吗？为什么？

   <details><summary>参考答案</summary>

   内网之间也**不要默认可信**（否则内网一台机器被拿下就能横向移动）。如果必须用 Java 序列化（如跨服务 RPC/Redis 里存对象）：① 用 **`ObjectInputFilter`/`resolveClass` 白名单**（只允许预期的类）；② 加签名/加密（防篡改）；③ 更优：**换协议**（JSON + 明确 DTO，禁用多态）。

   </details>


## D 组 · 迁移

15. 导入 Excel/CSV 和大文件上传，在安全上的共同点是什么？

   <details><summary>参考答案</summary>

   共同点：**都是「接受外部内容 + 内容里有可执行结构 / 路径可操控」**：① 都要**先看内容（魔数）再判断类型**；② 都要**重命名/隔离存储**；③ 都要**限制大小/数量**（防 bomb）；④ 都要**防路径穿越**（zip slip）；⑤ 都要**二次处理**（图片重编码）和**异步扫描**。

   </details>

16. 你项目里上传文件存在哪？有没有「用原始文件名」或「存 Web 根下」？

   <details><summary>参考答案</summary>

   答题要点：① 文件存哪（本地？Web 根下？对象存储？）；② 文件名怎么处理（原文件名？UUID？）；③ 有没有按魔数校验、类型白名单；④ 上传目录能不能执行（独立域名/无执行权限）；⑤ 下载要不要鉴权；⑥ 有没有大小限制；⑦ ZIP/EXCEL 导入有没有 zip slip/bomb 防护。

   </details>


---

## 自评标准

| 答出情况 | 对应级别 |
|---|---|
| 知道要校验后缀 | 中级：直觉 |
| 知道魔数校验、独立存储域、禁用反序列化 | 准高级：懂防护 |
| zip slip/bomb、ObjectInputFilter、多态白名单 | 高级：能设计 |
