package com.jbs.sync;

import java.time.LocalDateTime;

/** user_sync 行（复合主键 user_id + kind，所以不用 BaseMapper，改为注解 SQL） */
public class UserSync {
    private Long userId;
    private String kind;
    private String payload;
    private Long version;
    private LocalDateTime updatedAt;

    public Long getUserId() { return userId; }
    public void setUserId(Long userId) { this.userId = userId; }
    public String getKind() { return kind; }
    public void setKind(String kind) { this.kind = kind; }
    public String getPayload() { return payload; }
    public void setPayload(String payload) { this.payload = payload; }
    public Long getVersion() { return version; }
    public void setVersion(Long version) { this.version = version; }
    public LocalDateTime getUpdatedAt() { return updatedAt; }
    public void setUpdatedAt(LocalDateTime updatedAt) { this.updatedAt = updatedAt; }
}
