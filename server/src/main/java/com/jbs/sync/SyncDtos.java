package com.jbs.sync;

import com.fasterxml.jackson.databind.JsonNode;
import jakarta.validation.constraints.NotNull;

public final class SyncDtos {
    private SyncDtos() {}

    /** 当前（服务端）状态 */
    public record SyncState(String kind, JsonNode payload, long version, String updatedAt) {}

    /** PUT 请求：baseVersion 是客户端“我上次看到/写入的版本”，0 表示服务端还没有 */
    public record PutRequest(@NotNull Long baseVersion, @NotNull JsonNode payload) {}
}
