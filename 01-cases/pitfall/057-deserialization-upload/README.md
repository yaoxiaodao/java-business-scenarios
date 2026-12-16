---
id: "057"
slug: deserialization-upload
title: 反序列化与文件上传漏洞
angle: 上传的不是文件，是「会被执行的东西」
layer: security
stage: half
order: 57
principles: [security, pitfalls, time]
---

# 057 · 反序列化与文件上传漏洞

> **引用原理**：`19-安全边界`、`10-陷阱与失效模式`
> **本篇是半留白**：现象与判据已给，正确做法请先自己写。
> **核心反直觉结论**：这两类漏洞的共同点——**「你接受的内容里有「可执行结构」」**。上传的文件可能被当成脚本执行；反序列化的**对象图**可能触发任意方法调用（gadget chain）。防法：**不让执行、按内容校验、禁止反序列化不可信数据**。

---

## 现象

```java
// ① 文件上传：把用户传的文件存到 Web 可访问目录，用原名
File f = new File("/data/upload/" + file.getOriginalFilename());
file.transferTo(f);                       // 传 shell.jsp → 直接能访问/执行

// ② 反序列化：把请求体/参数里的字节反序列化成对象
Object o = new ObjectInputStream(input).readObject();   // ← 可控数据 + 反序列化
```

**看起来只是「存个文件」「转个对象」**，但两者都可能变成「**攻击者执行任意代码**」。

---

## 一、为什么错（机制层）

**文件上传**

1. **存到了 Web 可执行目录**：`webapps/ROOT/upload/shell.jsp` → 通过 URL 访问就能执行
2. **按扩展名/Content-Type 校验**，都不难绕过（改扩展名、改 Content-Type、双扩展名 `x.jsp.jpg`、`0x00` 截断）
3. **文件可以被当 HTML 渲染** → 存储型 XSS
4. **解析库漏洞**（图片/PDF/ZIP 解析 → 解析器漏洞）

**反序列化（Java）**

**根因**：`ObjectInputStream.readObject` 会根据数据里的类名**创建任意对象**，并调用它们的 `readObject`/`readResolve` 等方法；攻击者构造**对象图（gadget chain）**让「这些方法」触发任意命令执行（利用 commons-collections 等库的 gadget）。**根本问题：数据里说了「我要哪个类」，程序就照做了**。

**类似面**：Fastjson/Jackson 的 `@type`/`enableDefaultTyping`、XMLDecoder、XStream、`readObject`、`SpEL`/`OGNL` 表达式。

---

## 二、什么时候必现

| 场景 | 风险 |
|---|---|
| 上传目录在 Web 根下 / 可执行 | **必现**（上传即可执行） |
| 只校验扩展名或 Content-Type | 可绕过 |
| 上传文件可被下载且能渲染 | 存储型 XSS |
| `ObjectInputStream.readObject` 处理外部数据 | **反序列化 RCE** |
| Jackson 开了 `enableDefaultTyping` / Fastjson `@type` | 同上（gadget chain） |
| 允许上传 ZIP 并解压（zip slip: `../`） | 目录穿越写入任意文件 |

**为什么测试没发现**：测试只上传 `a.png`、只用正常对象 → 正常路径全绿。

---

## 三、正确做法（先自己写，再看参考）

<details>
<summary>点开：两类漏洞的防护</summary>

**文件上传（八条）**

1. **不要存本地可执行目录**：存对象存储（私有 bucket）/ 独立域名（静态资源域）——**不给执行权限**
2. **重命名**：用 UUID/内容哈希，**丢弃原始文件名**（保留原名只作展示字段）
3. **按魔数校验**（文件头字节），不只看扩展名；**白名单**类型
4. **限制大小**（服务端 + 网关两层）与**数量/频率**
5. **图片/视频二次处理**（重新编码，剥掉 EXIF / 内嵌脚本）
6. **异步病毒扫描**（上传后隔离区，扫描通过才可下载）
7. **下载走鉴权**（签名 URL / 代理下载），不要「路径即公开」
8. **ZIP 解压要防 zip slip**（禁止 `..`，解压后校验路径在目标目录内）；**限制解压后总大小**（zip bomb）

**反序列化（四条）**

1. **不要反序列化不可信数据**（最佳解）——用 JSON + 明确 DTO（且**禁用**多态类型）
2. 若必须多态：**白名单**类（Jackson `@JsonTypeInfo` + `BasicPolymorphicTypeValidator`；Fastjson 开 `safeMode`/关闭 autoType）
3. **不用 `ObjectInputStream`**（除非内部可信数据）；必须用时用**过滤器**（`ObjectInputFilter`/`resolveClass` 白名单）
4. **不接外部表达式**（SpEL/OGNL/模板）；必须用 → 白名单方法/变量（不要 `eval`）

</details>

## 四、为什么另一种「修正」不行

<details>
<summary>点开：常见误修</summary>

| 误修 | 为什么不行 |
|---|---|
| 「扩展名白名单就安全了」 | 改扩展名/双扩展名/`%00` 截断/绕过解析器 |
| 「Content-Type 白名单」 | 客户端可以改，服务端解析也可能依内容猜 |
| 「把 `.jsp` 加到黑名单」 | 还有 `.jspx`/`.php`/`.html`（XSS）/ `.war`…；黑名单永远漏 |
| 「反序列化只解析为 Map/Object」 | `readObject` 先按数据里的类名实例化 → 还是会被利用 |
| 「用 Fastjson 就安全」 | 老版本有 autoType RCE，必须升级 + 关 autoType/safeMode |
| 「内网传来的数据反过来可信」 | 内网也能被攻击/中间人；深防原则下同样要校验 |
| 「上传要过 WAF」 | WAF 是概率拦截，不是代码安全 |

</details>

---

## 这道题的评分点

| 层级 | 表现 |
|---|---|
| 中级 | 知道「要校验文件后缀」 |
| 准高级 | 知道按魔数校验、独立域名、重命名、禁用反序列化 |
| 高级 | 提到 zip slip、bomb、二次编码、ObjectInputFilter、多态类型白名单 |

---

## 迁移提示

- 头像/图片/附件上传 → 同构（一定要重命名 + 独立存储域）
- 导入 Excel/ZIP/CSV → 同构（zip slip、bomb、大文件）
- 第三方回调/开放平台收到的对象 → 同样要校验（不要直接 `readObject`）
- 后台的「表达式/规则引擎/模板」→ 同构（SpEL/OGNL/模板注入）

**遇到任何「我们接受外部内容」，先问三句：它会被执行吗？它按什么被校验？谁有权下载/解压？**
