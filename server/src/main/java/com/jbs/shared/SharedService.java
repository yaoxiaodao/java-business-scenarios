package com.jbs.shared;

import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.jbs.common.ApiException;
import com.jbs.user.User;
import com.jbs.user.UserMapper;
import java.security.SecureRandom;
import java.time.LocalDateTime;
import java.util.List;
import java.util.Set;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class SharedService {
    private static final Set<String> LAYERS = Set.of(
            "business", "persistence", "middleware", "integration",
            "runtime", "security", "quality", "overview");
    private static final Set<String> TYPES = Set.of("design", "diagnose", "pitfall", "model", "scenario");
    private static final String[] DESIGN_SECTIONS = {
            "## S1 定性", "## S2 定量", "## S3 找塌陷点", "## S4 单手段加固", "## S5 失效剧本"};
    private static final Pattern GROUP_HEAD = Pattern.compile("(?m)^##\\s+[A-Z]\\s*组\\s*·");
    private static final Pattern QUESTION = Pattern.compile("(?m)^\\d+\\.\\s+");
    private static final String ALPHABET = "abcdefghijkmnpqrstuvwxyz23456789"; // 去掉易混淆的 l/o/0/1
    private static final SecureRandom RANDOM = new SecureRandom();

    private final SharedCaseMapper mapper;
    private final UserMapper userMapper;
    private final ObjectMapper json;

    public SharedService(SharedCaseMapper mapper, UserMapper userMapper, ObjectMapper json) {
        this.mapper = mapper;
        this.userMapper = userMapper;
        this.json = json;
    }

    /* ---------------- 分享（同一 lid 再次分享 → 更新，slug 不变） ---------------- */

    @Transactional
    public SharedDtos.ShareResponse share(long userId, String lid, SharedDtos.ShareRequest r) {
        if (lid == null || lid.isBlank() || lid.length() > 64) throw ApiException.badRequest("lid 不合法");
        validate(r);

        LocalDateTime now = LocalDateTime.now();
        SharedCase cur = mapper.selectOne(new LambdaQueryWrapper<SharedCase>()
                .eq(SharedCase::getUserId, userId).eq(SharedCase::getLid, lid));

        if (cur != null) {
            cur.setTitle(r.title().trim());
            cur.setAngle(r.angle() == null ? "" : r.angle().trim());
            cur.setLayer(r.layer());
            cur.setType(r.type());
            cur.setPrinciples(writeJson(r.principles() == null ? List.of() : r.principles()));
            cur.setReadme(r.readme());
            cur.setQuestions(r.questions());
            cur.setStatus("ok");               // 撤销后重新分享 = 复活同一链接
            cur.setUpdatedAt(now);
            mapper.updateById(cur);
            return new SharedDtos.ShareResponse(cur.getSlug(), cur.getTitle(), now.toString());
        }

        SharedCase sc = new SharedCase();
        sc.setUserId(userId);
        sc.setLid(lid);
        sc.setTitle(r.title().trim());
        sc.setAngle(r.angle() == null ? "" : r.angle().trim());
        sc.setLayer(r.layer());
        sc.setType(r.type());
        sc.setPrinciples(writeJson(r.principles() == null ? List.of() : r.principles()));
        sc.setReadme(r.readme());
        sc.setQuestions(r.questions());
        sc.setStatus("ok");
        sc.setCreatedAt(now);
        sc.setUpdatedAt(now);

        // slug 冲突（概率极低）：重试几次
        for (int i = 0; i < 5; i++) {
            sc.setSlug(randomSlug(10));
            try {
                mapper.insert(sc);
                return new SharedDtos.ShareResponse(sc.getSlug(), sc.getTitle(), now.toString());
            } catch (DuplicateKeyException e) {
                // 可能是 slug 冲突，也可能是同一用户并发分享同一 lid（(user_id, lid) 唯一）
                SharedCase again = mapper.selectOne(new LambdaQueryWrapper<SharedCase>()
                        .eq(SharedCase::getUserId, userId).eq(SharedCase::getLid, lid));
                if (again != null) throw ApiException.conflict("这篇案例正在分享中，请重试");
            }
        }
        throw new IllegalStateException("生成分享链接失败");
    }

    /** 撤销分享：status=hidden，公开链接失效（数据保留，重新分享可复活） */
    @Transactional
    public void revoke(long userId, String lid) {
        SharedCase cur = mapper.selectOne(new LambdaQueryWrapper<SharedCase>()
                .eq(SharedCase::getUserId, userId).eq(SharedCase::getLid, lid));
        if (cur == null) return;
        cur.setStatus("hidden");
        cur.setUpdatedAt(LocalDateTime.now());
        mapper.updateById(cur);
    }

    public List<SharedDtos.MyShared> listMine(long userId) {
        return mapper.selectList(new LambdaQueryWrapper<SharedCase>()
                        .eq(SharedCase::getUserId, userId).eq(SharedCase::getStatus, "ok")
                        .orderByDesc(SharedCase::getUpdatedAt))
                .stream()
                .map(c -> new SharedDtos.MyShared(c.getLid(), c.getSlug(), c.getTitle(), c.getUpdatedAt().toString()))
                .toList();
    }

    /* ---------------- 公开读（仅链接可见，无列表/无搜索） ---------------- */

    public SharedDtos.PublicCase publicGet(String slug) {
        if (slug == null || slug.isBlank()) throw ApiException.badRequest("slug 为空");
        SharedCase c = mapper.selectOne(new LambdaQueryWrapper<SharedCase>()
                .eq(SharedCase::getSlug, slug).eq(SharedCase::getStatus, "ok"));
        if (c == null) throw new ApiException(org.springframework.http.HttpStatus.NOT_FOUND, "链接不存在或已撤销");
        User u = userMapper.selectById(c.getUserId());
        return new SharedDtos.PublicCase(
                c.getSlug(), c.getTitle(), c.getAngle(), c.getLayer(), c.getType(),
                readJson(c.getPrinciples()), c.getReadme(), c.getQuestions(),
                u == null ? "匿名" : u.getUsername(), c.getUpdatedAt().toString());
    }

    @Transactional
    public void report(String slug, String reason) {
        // 只记录；slug 不存在也返回成功（不给探测者反馈）
        mapper.insertReport(slug, reason == null ? "" : reason.trim(), LocalDateTime.now());
    }

    /* ---------------- 校验（服务端是最后一道：客户端能改 JS，这里不能省） ---------------- */

    private void validate(SharedDtos.ShareRequest r) {
        if (!LAYERS.contains(r.layer())) throw ApiException.badRequest("layer 非法");
        if (!TYPES.contains(r.type())) throw ApiException.badRequest("type 非法");
        if (r.readme().length() < 200) throw ApiException.badRequest("正文太短（至少 200 字符）");
        if (r.readme().length() > 60_000 || r.questions().length() > 60_000) {
            throw ApiException.badRequest("内容过大（单篇上限 60000 字符）");
        }
        if (r.principles() != null && r.principles().size() > 12) throw ApiException.badRequest("principles 过多");
        if (r.principles() != null) {
            for (String p : r.principles()) {
                if (p == null || !p.matches("[a-z0-9-]{2,40}")) throw ApiException.badRequest("principles 含非法 id");
            }
        }
        if ("design".equals(r.type())) {
            for (String sec : DESIGN_SECTIONS) {
                if (!r.readme().contains(sec)) throw ApiException.badRequest("正文缺少小节：" + sec);
            }
        }
        long groups = GROUP_HEAD.matcher(r.questions()).results().count();
        long qs = QUESTION.matcher(r.questions()).results().count();
        if (groups < 3) throw ApiException.badRequest("自测题至少需要 3 个题组");
        if (qs < 12) throw ApiException.badRequest("自测题至少需要 12 题（当前 " + qs + "）");
    }

    private String randomSlug(int n) {
        StringBuilder sb = new StringBuilder(n);
        for (int i = 0; i < n; i++) sb.append(ALPHABET.charAt(RANDOM.nextInt(ALPHABET.length())));
        return sb.toString();
    }

    private String writeJson(List<String> list) {
        try { return json.writeValueAsString(list); }
        catch (JsonProcessingException e) { throw new IllegalStateException(e); }
    }

    private List<String> readJson(String s) {
        try { return json.readValue(s == null ? "[]" : s, new TypeReference<List<String>>() {}); }
        catch (JsonProcessingException e) { return List.of(); }
    }
}
