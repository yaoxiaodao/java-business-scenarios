# 053 注入与 XSS · 追问链（16 问）

> 用法：**合上 README，逐条口述。** 答不上的记进 `03-engine/断点清单.md`。

---

## A 组 · 边界

1. 为什么「参数化查询」能防 SQL 注入，而「过滤引号」不能？

   <details><summary>参考答案</summary>

   因为参数化的做法是**「先编译 SQL 结构，再把值作为参数绑定」** → 数据库把「值」永远当值（不会被当作语法解析）→ 无论值里有什么字符都不会变成 SQL。而「过滤引号」是「猜攻击者会用哪个字符」→ 绕过方式无穷（编码、大小写、注释、`0x` 十六进制）→ 永远有漏。**参数化是结构性的，过滤是概率性的**。

   </details>

2. `${}` 和 `#{}` 在 MyBatis 里有什么区别？哪些场景必须用 `${}`？

   <details><summary>参考答案</summary>

   `#{}` = **预编译占位符**（参数化，值不会被当 SQL 语法）→ 安全；`${}` = **字符串直接替换**（拼接）→ 注入点。必须用 `${}` 的场景：**表名、列名、排序字段**（SQL 结构无法参数化）→ 这些必须**白名单**（不能接受任意字符串）。

   </details>

3. 为什么 `ORDER BY ${sort}` 是注入点？它不能参数化，怎么办？

   <details><summary>参考答案</summary>

   `ORDER BY ${sort}` 是注入点：**`ORDER BY` 后面是「标识符/结构」，不能参数化**（预编译只绑定值，不绑定标识符）。所以要**白名单映射**：`ALLOWED_SORT.getOrDefault(sort, "create_time")` → 只允许枚举的列名；同理 `DESC/ASC` 也要白名单。

   </details>

4. SQL 注入和 XSS 的共同点是什么（一句话）？

   <details><summary>参考答案</summary>

   共同点：**「数据」被当成了「代码/语法」的一部分**（没有区分边界）→ 所以解法也是同一个：**让值和结构分开**——SQL 用**参数化**，HTML 用**转义**（或 DOM API），shell 用**数组参数**。

   </details>

5. 「存储型 XSS」和「反射型 XSS」的区别是什么？哪个更危险？

   <details><summary>参考答案</summary>

   **存储型**：恶意内容**存到数据库**，之后别人访问页面时被触发（危害大，可长期影响所有访问者）；**反射型**：恶意内容在 **URL 参数**里，服务器把它直接写回页面（需要诱导受害者点链接）。存储型更危险（不需要诱导，一次注入影响所有访问者）。

   </details>


## B 组 · 失效

6. 为什么「过滤 `<script>`」挡不住 XSS？举两个绕过方式。

   <details><summary>参考答案</summary>

   因为「过滤 `<script>`」是**黑名单** → 绕过手法很多：① 大小写/嵌套标签（`<scr<script>ipt>`）；② 事件属性（`<img src=x onerror=alert(1)>`、`<svg onload=...>`）；③ 编码（`&#x3c;script&#x3e;`）；④ 属性内注入（`" onmouseover="...`）；⑤ `javascript:` 伪协议。**唯一可靠的是「输出转义」或「富文本白名单」**。

   </details>

7. 前端框架（Vue/React）默认转义，什么时候仍然会 XSS？

   <details><summary>参考答案</summary>

   Vue/React **默认会对 `{{ }}` 做 HTML 转义**（所以一般安全）；但有两个例外：① **`v-html` / `dangerouslySetInnerHTML`**（直接注入 HTML → 危险）；② 动态拼进属性/URL/JS（如 `:href="url"` 里 `javascript:`）。所以「框架默认安全」不代表「你随便写都安全」。

   </details>

8. 富文本编辑器允许 HTML，怎么防 XSS？什么库/白名单机制？

   <details><summary>参考答案</summary>

   富文本要**允许部分 HTML**（不能全转义，否则图片/加粗都没了）→ 用**白名单**：只允许固定的标签（`p/b/i/ul/li/a/img`）和属性（`href/src`），其它全部剥掉。用成熟库：**OWASP Java HTML Sanitizer / DOMPurify**（不要自己写正则过滤）。属性还要校验协议（`javascript:` 拒绝）。

   </details>

9. 为什么在 `onclick` / `href` / CSS 里做转义和 HTML 里不一样？

   <details><summary>参考答案</summary>

   因为**转义规则是「上下文相关」的**：HTML 文本里要转 `<>&`；属性值里还要处理引号（并给属性加引号）；JS 字符串里要处理引号/换行；URL 里要 URL 编码。用同一个转义函数（如只做 HTML 转义）放到 `onclick` 里 → 依然能注入（因为 JS 里 `<` 不特殊，但引号/括号特殊）。所以要用**「对应上下文的转义」**（OWASP Encoder 那种）。

   </details>

10. 日志打印用户输入（如「用户 xxx 登录失败」）会有什么风险？

   <details><summary>参考答案</summary>

   风险：① **日志注入**（用户输入含换行 → 伪造日志行/CRLF 注入）、② **敏感数据进日志**、③ **日志过大**（用户输入几 MB → 打爆磁盘）、④ 日志平台把用户输入当 HTML 渲染 → 管理后台 XSS。对策：**Rendering 时转义/截断**；日志用参数化（`log.info("user {}", id)`，不要拼接）；敏感字段脱敏。

   </details>


## C 组 · 极端

11. 如果把用户输入拼进 `Runtime.exec("ping " + ip)`，会怎样？正确写法是什么？

   <details><summary>参考答案</summary>

   `Runtime.exec` 会把整个字符串交给 shell 解析 → `;`、`&&`、`|` 会被当成多条命令 → 执行任意命令（`ip = "127.0.0.1; rm -rf /"`）。正确：① **用 `ProcessBuilder` + 字符串数组**（不经过 shell 解析）`new ProcessBuilder("ping","-c","1", ip).start()`；② **白名单/格式校验**（ip 用正则校验格式）；③ 更优：**用 Java 库做这件事**（不用外部命令）。

   </details>

12. 官方账号发了一条被 XSS 的消息，影响面有多大？怎么兜底？

   <details><summary>参考答案</summary>

   官方账号发 XSS 消息 → **所有看到这条消息的用户都会中招**（大规模），而且可能被用来**传播**（自动转发/爬取他人信息），危害远大于「带个 cookie 的钓鱼」。兜底：① 立刻**下线/删除**该条内容；② **内容转义/白名单**（下次不再发生）；③ **CSP** 限制脚本执行；④ 通知用户/失效会话（如果 cookie 被取走 → 强制重登）。

   </details>

13. 注入已经发生了，你可能从哪些迹象发现（日志/监控）？

   <details><summary>参考答案</summary>

   迹象：① **WAF 告警/拦截日志**（大量 `' or 1=1` / `<script>` 模式）；② **SQL 异常日志**（语法错误 → 可能是注入尝试）；③ 慢查询突增（`OR 1=1` 全表扫）；④ **登录/数据异常**（大量数据被导出、管理员异常操作）；⑤ 用户在页面看到奇怪内容。发现后：**止血**（WAF 规则/限流/关接口）→ 定位代码 → 修复 → 轮换可能泄露的凭证。

   </details>

14. 如果必须支持动态表名（分表），怎么避免注入？

   <details><summary>参考答案</summary>

   动态表名不能参数化 → 必须**白名单**：把表名映射到常量（`ALLOWED_TABLES.get(tableName)`），**不接受任意字符串**；其它部分仍参数化。更好的做法：**不要在 SQL 里动态拼表名**（用分表中间件/框架支持的分表键路由，或在 DAO 层用枚举）。核心：**无法参数化时 = 白名单（枚举）**。

   </details>


## D 组 · 迁移

15. 命令注入、模板注入（SSTI）、日志注入，和 SQL 注入的共同点是什么？

   <details><summary>参考答案</summary>

   共同点：**都是「值被当成了语法」** → 解法都是「**分开**」：① 命令注入 → 数组参数 + 不经过 shell；② 模板注入（SSTI/SpEL/OGNL）→ 不要把用户输入拼进表达式（用参数或白名单模板）；③ 日志注入 → 转义/参数化日志；④ LDAP/NoSQL 注入 → 参数化/白名单字段名。

   </details>

16. 你项目里有没有拼接 SQL 的地方？怎么批量排查？

   <details><summary>参考答案</summary>

   排查清单：① 搜 `${`（MyBatis 的 `${}` 注入点）；② 搜 `"SELECT ` / `"UPDATE ` / `String.format("SELECT` 这种「字符串拼接 SQL」；③ 搜 `jdbcTemplate.query("..." +`；④ 搜 `createStatement`/`executeQuery`（无参数化）；⑤ 搜 `Runtime.exec` / `ProcessBuilder` 拼参数；⑥ 搜 `v-html`/`dangerouslySetInnerHTML`/`innerHTML`；⑦ 搜「排序字段、表名直接来自参数」的地方。加静态检查/规则进 CI。

   </details>


---

## 自评标准

| 答出情况 | 对应级别 |
|---|---|
| 知道「过滤特殊字符」 | 中级：直觉做法 |
| 知道「参数化 + 上下文无关的转义」 | 准高级：懂机制 |
| 知道 SOP/白名单/绕过面/日志注入 | 高级：能落地 |
