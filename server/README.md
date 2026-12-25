# jbs-server · 账号与进度同步后端

> 可选组件：不启动它，站点依然完全可用（进度存浏览器本地）。
> 栈：Spring Boot 3.5 + MyBatis-Plus 3.5 + MySQL 8.4 + Flyway（建表）。

## 本地跑起来（4 步）

```bash
# 1) 起 MySQL（容器，端口 13306 避开本机 MySQL）
docker compose -f server/docker-compose.yml up -d

# 2) 起后端（8080）
cd server && ./mvnw spring-boot:run        # 或 mvn spring-boot:run
#   打包：./mvnw -DskipTests package && java -jar target/jbs-server-0.1.0.jar

# 3) 起前端（另开一个终端）
cd .. && npm run dev                         # http://localhost:4321

# 4) 打开 http://localhost:4321/account → 注册 → 立即同步
```

- Flyway 会在首次启动时自动建表（`db/migration/V1__init.sql`）
- 连接串在 `src/main/resources/application.yml`（默认 `localhost:13306/jbs`，`jbs/jbs_pass`）
- 允许跨域的前端地址：`jbs.cors.allowed-origins`（默认 4321 / 4399）

## 线上部署（已上线）

- **地址**：http://101.201.114.128/jbs/ （静态站 + 同源 API，都在 80 端口的 nginx 后面）
  - 前端：`/var/www/jbs/`（`BASE_PATH=/jbs` 构建的 `dist/`）
  - 后端：systemd 服务 `jbs-server` → `/usr/bin/java -Xms128m -Xmx320m -jar /opt/jbs/jbs-server.jar`（监听 127.0.0.1:8080，**不对外开 8080**）
  - 反向代理：`/etc/nginx/snippets/jbs.conf`（在 `/etc/nginx/conf.d/algoviz.conf` 的 server 块里 `include`），`/jbs/api/` → `http://127.0.0.1:8080/api/`
  - 配置：`/opt/jbs/jbs.env`（600，含 DB 账号密码与 `JAVA_OPTS`）
  - 数据库：库 `jbs`、用户 `jbs@localhost`；表由 Flyway 自动建
  - 入口页 `/var/www/index.html` 已加第三张卡片

重新发布（改完后端 / 前端）：

```bash
# 后端：本地打包 → 上传 → 重启
cd server && ./mvnw -q -DskipTests package
workbench upload target/jbs-server-0.1.0.jar /opt/jbs/ -i e8b431c842d44b289694e5f78671908e -r cn-beijing -f
workbench exec -i <id> -r cn-beijing -c "sudo cp /opt/jbs/jbs-server-0.1.0.jar /opt/jbs/jbs-server.jar && sudo systemctl restart jbs-server"

# 前端：BASE_PATH 构建 → 打包 → 上传解压
BASE_PATH=/jbs npx astro build && tar czf /tmp/jbs-web.tar.gz -C dist .
workbench upload /tmp/jbs-web.tar.gz /tmp/ -i <id> -r cn-beijing -f
workbench exec -i <id> -r cn-beijing -c "sudo rm -rf /var/www/jbs && sudo mkdir -p /var/www/jbs && sudo tar xzf /tmp/jbs-web.tar.gz -C /var/www/jbs && sudo chown -R www-data:www-data /var/www/jbs"

# 常用排查
systemctl status jbs-server; journalctl -u jbs-server -n 50 --no-pager
```

> 2 核 2G 内存 + MySQL，JVM 堆限 320M；**启动约 17 秒**（不是卡住，等 `Started JbsApplication`）。

## 接口（6 个）

| 方法 | 路径 | 说明 |
|---|---|---|
| POST | `/api/auth/register` | 注册 → `{token, username, expiresAt}` |
| POST | `/api/auth/login` | 登录 → 同上 |
| POST | `/api/auth/logout` | 注销当前 token |
| GET | `/api/me` | 当前用户（需 `Authorization: Bearer <token>`） |
| GET | `/api/sync/{kind}` | 读一份数据 → `{kind, payload, version, updatedAt}`（没有时 `version: 0`） |
| PUT | `/api/sync/{kind}` | 写一份数据 `{baseVersion, payload}`；版本不匹配返回 **409** + 服务端副本 |
| GET | `/api/health` | 探活 |
| POST | `/api/cases/{lid}/share` | 分享自己的案例（登录）；同一 lid 再分享 = 更新，**slug 不变** |
| DELETE | `/api/cases/{lid}/share` | 撤销分享（status=hidden，公开链接 404）；再分享会复活同一链接 |
| GET | `/api/cases/shared` | 我分享过的（给「我的案例」打标） |
| GET | `/api/public/shared/{slug}` | **公开**读（仅链接可见；没有列表、没有搜索接口） |
| POST | `/api/public/shared/{slug}/report` | 举报（公开，写 `shared_report` 表，只记录不处理） |

`kind` 只能是 `progress` / `breakpoints` / `cases`（写错返回 400）。

## 设计要点（为什么这么写）

- **表只有三张**：`users`、`auth_token`、`user_sync`。
- **密码**：BCrypt（`spring-security-crypto`，只要 BCrypt 不要整套过滤器链）；用户名唯一靠**数据库唯一索引**，不靠「先查再插」。
- **令牌**：32 字节随机串，数据库只存 **SHA-256**；注销即删；`expiresAt` 过期即失效（30 天）。
- **同步并发**：`version` 做 CAS —— `SELECT ... FOR UPDATE` 把同一 `(user_id, kind)` 串行化，再 `UPDATE ... WHERE version = ?`；客户端带 `baseVersion`，不匹配返回 409 让客户端合并重试（不会「后写覆盖先写」）。
- **payload 存文本**：前端原样存 localStorage 的 JSON，服务端只校验是合法 JSON —— 不锁死前端结构，以后加字段不用改表。
- **上下文**：`AuthInterceptor` 解析 token → 写 `UserContext`（ThreadLocal）；`UserContextCleaner` 在请求结束时**一定 `remove()`**（线程池复用线程，不清会串号）。
- **默认拒绝**：`/api/**` 一律要 token，只有 `/api/auth/**`、`/api/health`、`/api/public/**` 放开。
- **分享是「仅链接可见」（unlisted）**：slug 是 10 位随机串（去掉了 l/o/0/1）；`(user_id, lid)` 唯一 → 同一篇再分享只更新内容不改链接；
  撤销 = `status=hidden`（不物理删，重新分享可复活）。**公开侧没有任何「列出全部」或「搜索」的接口**。
- **服务端校验**：分享前重校验（layer/type 合法、design 必须含 `## S1 定性`…`## S5 失效剧本`、≥3 题组、≥12 题、正文 200–60000 字符、principles 格式）。
  客户端能改 JS，这道不省。

## 还没做（下一步）

- 登录失败限流（现在可以无限试密码）
- 邮箱验证 / 找回密码
- 可选：OAuth（GitHub/Google）、分享链接（只读 `/s/{id}`）
