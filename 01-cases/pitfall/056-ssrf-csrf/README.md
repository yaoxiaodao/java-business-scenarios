---
id: "056"
slug: ssrf-csrf
title: SSRF 与 CSRF：让服务器替你做事
angle: 你以为在跑自己的代码，其实在替攻击者发请求
layer: security
stage: half
order: 56
principles: [security, pitfalls, adversarial]
---

# 056 · SSRF 与 CSRF：让服务器替你做事

> **引用原理**：`19-安全边界`、`10-陷阱与失效模式`
> **本篇是半留白**：现象与判据已给，正确做法请先自己写。
> **核心反直觉结论**：这两类漏洞的共同点是——**「请求的方向」被攻击者利用了**。SSRF 让**服务器去访问内网**（突破网络边界），CSRF 让**用户的浏览器带着 cookie 去发请求**（突破身份边界）。防法都是：**不相信「请求是谁发起的」和「去哪」**。

---

## 现象

```java
// ① SSRF：前端传一个 url，服务端去拉取（图片抓取/回调/预览）
@PostMapping("/fetch")
public String fetch(String url) {
    return restTemplate.getForObject(url, String.class);   // ← 传什么都访问
}

// ② CSRF：浏览器会自动带上 Cookie，哪怕请求来自别的站点
//    攻击页面里：<img src="https://bank.com/transfer?to=evil&amount=10000">
```

**同样「正常」的代码**，一个让服务器成了一台代理，一个让用户的 cookie 替你签了字。

---

## 一、为什么错（机制层）

**SSRF（Server-Side Request Forgery）**

**根因**：服务端把「用户给的 URL」当成可信地址去请求 → 攻击者让它访问**内网**：
`http://127.0.0.1:6379/`、`http://169.254.169.254/latest/meta-data/`（云元数据）、`http://internal.admin/`。
**危害**：内网扫描、读取云凭据、打内网服务（内网通常没有鉴权，信任边界靠网络）。

**CSRF（Cross-Site Request Forgery）**

**根因**：浏览器会在**跨站请求中自动带上目标站的 Cookie** → 而且服务端无法仅凭「请求合法」区分是不是用户自己点的。
**前提**：① 用 Cookie 做会话；② 接口只校验「已登录」没有其他校验；③ 请求参数可预测。
**危害**：以受害者身份做操作（转账、改密码、绑邮箱）。

---

## 二、什么时候必现

| 场景 | 是否有风险 |
|---|---|
| 服务端按用户传的 URL 抓取（图片/网页/回调） | **SSRF 必现** |
| 服务端做「URL 预览 / webhook 测试」 | SSRF 必现 |
| Cookie 会话 + 无 CSRF token + 可预测参数 | CSRF 必现 |
| 用 `Authorization: Bearer`（JWT）而不靠 Cookie | **CSRF 不成立**（浏览器不会自动带自定义头） |
| 用 `SameSite=Lax/Strict` Cookie | 大幅缓解（跨站不带 cookie） |

**为什么测试没发现**：测试只用了合法 URL（`https://example.com/a.png`），没人试 `http://127.0.0.1:8080/admin`；CSRF 只在「有浏览器 + 第三方站点」时出现，单测调接口永远「合法」。

---

## 三、正确做法（先自己写，再看参考）

<details>
<summary>点开：两类漏洞的防护</summary>

**SSRF 的防护（按强度排序）**

1. **不要接受任意 URL**——最佳解：**白名单**（允许的域名/URL 规则）、或改成「上传到对象存储，你只读自己存储桶的 key」
2. **必须校验**：只允许 `http/https`；**DNS 解析后校验 IP**（不能在 DNS 解析前校验，否则用 DNS rebinding / 域名解析到 127.0.0.1 绕过）
3. **禁止内网段**：`127.0.0.0/8`、`10/8`、`172.16/12`、`192.168/16`、`169.254/16`（云元数据）、`::1`、`fc00::/7`
4. **禁止跟随重定向**（`site.requestFactory`/`followRedirects(false)`）；必须跟则每一跳重新校验
5. **网络层隔离**（最有效）：出网代理/防火墙只放行白名单目标；metadata 服务要关（或用 IMDSv2/需 token）
6. **限制协议与端口**（不访问 `file://`、`gopher://`、`dict://`、非 80/443）

**CSRF 的防护**

1. **SameSite Cookie**（Lax/Strict）——现代浏览器的最低要求
2. **CSRF Token**（同步令牌：页面里嵌一个随机 token，提交时校验）——经典解法
3. **校验 `Referer`/`Origin`**（辅助）
4. **不用 Cookie 做会话**（用 `Authorization: Bearer`）——天然免疫
5. **对敏感操作二次校验**（密码/短信验证码）——最终兜底
6. **不要用 GET 做状态变更**（`<img src>` 就能打）

</details>

## 四、为什么另一种「修正」不行

<details>
<summary>点开：常见误修</summary>

| 误修 | 为什么不行 |
|---|---|
| 「SSRF 里禁止 `127.0.0.1` 字符串」 | 可以用 `http://2130706433/`（十进制 IP）、`0x7f000001`、`[::1]`、`localhost` 绕过 |
| 「校验 URL 参数里的 host 不是内网」 | **DNS rebinding**：解析时是你的域名（公网 IP），真正连接时解析成内网 |
| 「只允许 http 就安全」 | HTTP 也能打内网（端口/路径可操控） |
| 「接口有登录校验，所以不怕 CSRF」 | CSRF 的请求**本来就是用户已登录**的浏览器带的（校验会通过） |
| 「CSRF token 放 URL 里/可预测」 | 可被猜到/泄露（Referer、日志）→ 必须随机 |
| 「只在前端校验来源」 | 前端可绕过 |

</details>

---

## 这道题的评分点

| 层级 | 表现 |
|---|---|
| 中级 | 知道「有 SSRF / CSRF 这回事」 |
| 准高级 | 知道白名单、DNS 解析后校验；知道 SameSite/CSRF token |
| 高级 | 提到 DNS rebinding、重定向重校验、网络层隔离、Bearer 天然免疫 |

---

## 迁移提示

- 服务端抓取（图片/网页/回调/预览/PDF 生成）→ SSRF
- Webhook 测试/调试接口 → SSRF（最容易被忘）
- 任何「请求别人的 URL」的功能 → 先问「能不能只允许白名单」
- 任何「改状态」的接口 → 先问「能不能只用 POST + token」

**遇到任何「用户给了地址/服务端去请求」，先问：它能访问内网吗？**
