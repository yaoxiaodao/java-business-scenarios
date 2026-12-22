package com.jbs.sync;

import com.jbs.common.UserContext;
import jakarta.validation.Valid;
import java.util.LinkedHashMap;
import java.util.Map;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/sync")
public class SyncController {
    private final SyncService syncService;

    public SyncController(SyncService syncService) {
        this.syncService = syncService;
    }

    @GetMapping("/{kind}")
    public SyncDtos.SyncState get(@PathVariable String kind) {
        return syncService.get(UserContext.require(), kind);
    }

    @PutMapping("/{kind}")
    public ResponseEntity<Map<String, Object>> put(@PathVariable String kind,
                                                   @Valid @RequestBody SyncDtos.PutRequest req) {
        SyncService.PutResult r = syncService.put(UserContext.require(), kind, req.baseVersion(), req.payload());
        Map<String, Object> body = new LinkedHashMap<>();
        if (r.ok()) {
            body.put("kind", r.state().kind());
            body.put("version", r.state().version());
            body.put("updatedAt", r.state().updatedAt());
            return ResponseEntity.ok(body);
        }
        body.put("error", "版本冲突：服务端已被更新");
        body.put("server", r.state());
        return ResponseEntity.status(HttpStatus.CONFLICT).body(body);
    }
}
