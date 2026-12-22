package com.jbs.sync;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.jbs.common.ApiException;
import java.time.LocalDateTime;
import java.util.Set;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class SyncService {
    /** 允许同步的三份数据：进度 / 断点 / 我的案例 */
    public static final Set<String> KINDS = Set.of("progress", "breakpoints", "cases");

    private final UserSyncMapper mapper;
    private final ObjectMapper json;

    public SyncService(UserSyncMapper mapper, ObjectMapper json) {
        this.mapper = mapper;
        this.json = json;
    }

    public SyncDtos.SyncState get(long userId, String kind) {
        checkKind(kind);
        UserSync row = mapper.selectOne(userId, kind);
        return toState(kind, row);
    }

    /**
     * 写一份数据。
     * 返回 ok=更新后的状态；冲突时返回 conflict + 服务端当前状态（客户端合并后重试）。
     */
    @Transactional
    public PutResult put(long userId, String kind, long baseVersion, JsonNode payload) {
        checkKind(kind);
        if (payload == null || payload.isNull()) throw ApiException.badRequest("payload 不能为空");

        String text = serialize(payload);
        LocalDateTime now = LocalDateTime.now();

        UserSync row = mapper.selectForUpdate(userId, kind);
        if (row == null) {
            if (baseVersion != 0) {
                return PutResult.conflict(toState(kind, null)); // 服务端没有，但客户端以为有 → 被删过？
            }
            UserSync ins = new UserSync();
            ins.setUserId(userId);
            ins.setKind(kind);
            ins.setPayload(text);
            ins.setVersion(1L);
            ins.setUpdatedAt(now);
            mapper.insert(ins);
            return PutResult.ok(new SyncDtos.SyncState(kind, payload, 1L, now.toString()));
        }

        if (baseVersion != row.getVersion()) {
            return PutResult.conflict(toState(kind, row));
        }

        long next = row.getVersion() + 1;
        int n = mapper.casUpdate(userId, kind, text, next, now, row.getVersion());
        if (n == 0) {
            // 理论上 FOR UPDATE 已串行化；防御性处理
            return PutResult.conflict(toState(kind, mapper.selectOne(userId, kind)));
        }
        return PutResult.ok(new SyncDtos.SyncState(kind, payload, next, now.toString()));
    }

    private void checkKind(String kind) {
        if (kind == null || !KINDS.contains(kind)) {
            throw ApiException.badRequest("kind 只能是 " + KINDS);
        }
    }

    private SyncDtos.SyncState toState(String kind, UserSync row) {
        if (row == null) return new SyncDtos.SyncState(kind, null, 0L, null);
        JsonNode node;
        try {
            node = json.readTree(row.getPayload());
        } catch (JsonProcessingException e) {
            throw new IllegalStateException("user_sync.payload 不是合法 JSON", e);
        }
        return new SyncDtos.SyncState(kind, node, row.getVersion(),
                row.getUpdatedAt() == null ? null : row.getUpdatedAt().toString());
    }

    private String serialize(JsonNode payload) {
        try {
            return json.writeValueAsString(payload);
        } catch (JsonProcessingException e) {
            throw ApiException.badRequest("payload 不能被序列化");
        }
    }

    /** ok 时 state 有值；conflict 时 state 是服务端当前副本 */
    public record PutResult(boolean ok, SyncDtos.SyncState state) {
        public static PutResult ok(SyncDtos.SyncState s) { return new PutResult(true, s); }
        public static PutResult conflict(SyncDtos.SyncState server) { return new PutResult(false, server); }
    }
}
