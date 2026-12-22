package com.jbs.shared;

import com.jbs.common.UserContext;
import jakarta.validation.Valid;
import java.util.List;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RestController;

@RestController
public class SharedController {
    private final SharedService service;

    public SharedController(SharedService service) {
        this.service = service;
    }

    /* ---- 需要登录（作者自己的管理） ---- */

    @PostMapping("/api/cases/{lid}/share")
    public SharedDtos.ShareResponse share(@PathVariable String lid,
                                          @Valid @RequestBody SharedDtos.ShareRequest req) {
        return service.share(UserContext.require(), lid, req);
    }

    @DeleteMapping("/api/cases/{lid}/share")
    public void revoke(@PathVariable String lid) {
        service.revoke(UserContext.require(), lid);
    }

    @GetMapping("/api/cases/shared")
    public List<SharedDtos.MyShared> mine() {
        return service.listMine(UserContext.require());
    }

    /* ---- 公开（仅链接可见：没有列表接口、没有搜索接口） ---- */

    @GetMapping("/api/public/shared/{slug}")
    public SharedDtos.PublicCase publicGet(@PathVariable String slug) {
        return service.publicGet(slug);
    }

    @PostMapping("/api/public/shared/{slug}/report")
    public void report(@PathVariable String slug, @RequestBody(required = false) SharedDtos.ReportRequest req) {
        service.report(slug, req == null ? "" : req.reason());
    }
}
