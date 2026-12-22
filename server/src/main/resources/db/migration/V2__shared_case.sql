-- 用户案例的「仅链接可见」分享（unlisted）
CREATE TABLE shared_case (
  id         BIGINT       NOT NULL AUTO_INCREMENT,
  user_id    BIGINT       NOT NULL,
  lid        VARCHAR(64)  NOT NULL,          -- 对应前端「我的案例」的 lid（同一篇再次分享 → 更新同一条，链接不变）
  slug       VARCHAR(16)  NOT NULL,          -- 随机链接令牌（/share?slug=xxxx）
  title      VARCHAR(200) NOT NULL,
  angle      VARCHAR(500) NOT NULL DEFAULT '',
  layer      VARCHAR(32)  NOT NULL,
  type       VARCHAR(32)  NOT NULL,
  principles VARCHAR(500) NOT NULL DEFAULT '[]', -- JSON 数组文本
  readme     MEDIUMTEXT   NOT NULL,
  questions  MEDIUMTEXT   NOT NULL,
  status     VARCHAR(16)  NOT NULL DEFAULT 'ok',  -- ok | hidden（下架/撤销后公开接口 404）
  created_at DATETIME     NOT NULL,
  updated_at DATETIME     NOT NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uk_shared_user_lid (user_id, lid),
  UNIQUE KEY uk_shared_slug (slug),
  KEY idx_shared_user (user_id)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4;

CREATE TABLE shared_report (
  id         BIGINT       NOT NULL AUTO_INCREMENT,
  slug       VARCHAR(16)  NOT NULL,
  reason     VARCHAR(500) NOT NULL DEFAULT '',
  created_at DATETIME     NOT NULL,
  PRIMARY KEY (id),
  KEY idx_report_slug (slug)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4;
