package com.jbs.shared;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;
import java.util.List;

public final class SharedDtos {
    private SharedDtos() {}

    /** 前端把自己的案例（本地 JSON）发上来分享 */
    public record ShareRequest(
            @NotBlank @Size(max = 200) String title,
            @Size(max = 500) String angle,
            @NotBlank String layer,
            @NotBlank String type,
            List<String> principles,
            @NotBlank String readme,
            @NotBlank String questions) {}

    /** 分享成功：slug 拼进前端 /share?slug= */
    public record ShareResponse(String slug, String title, String updatedAt) {}

    /** 公开读（不含 userId） */
    public record PublicCase(String slug, String title, String angle, String layer, String type,
                             List<String> principles, String readme, String questions,
                             String author, String updatedAt) {}

    /** 我分享过的（给我的案例列表打标） */
    public record MyShared(String lid, String slug, String title, String updatedAt) {}

    public record ReportRequest(@Size(max = 500) String reason) {}
}
