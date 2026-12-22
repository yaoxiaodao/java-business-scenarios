-- 账号 + 登录令牌 + 三份同步数据
CREATE TABLE users (
  id            BIGINT       NOT NULL AUTO_INCREMENT,
  username      VARCHAR(64)  NOT NULL,
  password_hash VARCHAR(100) NOT NULL,
  created_at    DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uk_users_username (username)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4;

-- 只存令牌的 SHA-256（不存明文）；一条记录 = 一个登录会话
CREATE TABLE auth_token (
  token_hash CHAR(64) NOT NULL,
  user_id    BIGINT   NOT NULL,
  expires_at DATETIME NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (token_hash),
  KEY idx_auth_token_user (user_id),
  CONSTRAINT fk_auth_token_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4;

-- 三份进度：progress / breakpoints / cases
-- payload 直接存前端 localStorage 的 JSON 文本；version 用于并发冲突检测（CAS）
CREATE TABLE user_sync (
  user_id    BIGINT      NOT NULL,
  kind       VARCHAR(32) NOT NULL,
  payload    LONGTEXT    NOT NULL,
  version    BIGINT      NOT NULL DEFAULT 1,
  updated_at DATETIME(3) NOT NULL,
  PRIMARY KEY (user_id, kind),
  CONSTRAINT fk_user_sync_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4;
