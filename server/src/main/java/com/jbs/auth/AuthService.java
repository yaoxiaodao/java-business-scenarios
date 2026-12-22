package com.jbs.auth;

import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import com.jbs.common.ApiException;
import com.jbs.user.User;
import com.jbs.user.UserMapper;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.security.SecureRandom;
import java.time.LocalDateTime;
import java.util.Base64;
import java.util.HexFormat;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class AuthService {
    private static final SecureRandom RANDOM = new SecureRandom();

    private final UserMapper userMapper;
    private final AuthTokenMapper tokenMapper;
    private final PasswordEncoder passwordEncoder;
    private final long tokenTtlDays;

    public AuthService(UserMapper userMapper, AuthTokenMapper tokenMapper,
                       PasswordEncoder passwordEncoder,
                       @Value("${jbs.auth.token-ttl-days:30}") long tokenTtlDays) {
        this.userMapper = userMapper;
        this.tokenMapper = tokenMapper;
        this.passwordEncoder = passwordEncoder;
        this.tokenTtlDays = tokenTtlDays;
    }

    /** 注册（用户名唯一靠数据库唯一索引兜底，不靠先查后插） */
    @Transactional
    public AuthDtos.TokenResponse register(AuthDtos.Credentials c) {
        User u = new User();
        u.setUsername(c.username().trim());
        u.setPasswordHash(passwordEncoder.encode(c.password()));
        u.setCreatedAt(LocalDateTime.now());
        try {
            userMapper.insert(u);
        } catch (DuplicateKeyException e) {
            throw ApiException.conflict("用户名已被占用");
        }
        return issueToken(u);
    }

    @Transactional
    public AuthDtos.TokenResponse login(AuthDtos.Credentials c) {
        User u = userMapper.selectOne(new LambdaQueryWrapper<User>().eq(User::getUsername, c.username().trim()));
        // 用户不存在也走一次 encode 的耗时路径没必要做到极致；这里直接返回同一句话，避免暴露"用户名是否存在"
        if (u == null || !passwordEncoder.matches(c.password(), u.getPasswordHash())) {
            throw ApiException.unauthorized("用户名或密码不正确");
        }
        return issueToken(u);
    }

    @Transactional
    public void logout(String rawToken) {
        tokenMapper.deleteById(sha256(rawToken));
    }

    /** 解析 token → userId；过期 / 不存在 / 格式不对 → 401 */
    public long resolveToken(String rawToken) {
        if (rawToken == null || rawToken.isBlank()) throw ApiException.unauthorized("token 为空");
        AuthToken t = tokenMapper.selectById(sha256(rawToken));
        if (t == null) throw ApiException.unauthorized("token 无效");
        if (t.getExpiresAt().isBefore(LocalDateTime.now())) {
            tokenMapper.deleteById(t.getTokenHash());
            throw ApiException.unauthorized("token 已过期，请重新登录");
        }
        return t.getUserId();
    }

    public AuthDtos.MeResponse me(long userId) {
        User u = userMapper.selectById(userId);
        if (u == null) throw ApiException.unauthorized("用户不存在");
        return new AuthDtos.MeResponse(u.getId(), u.getUsername());
    }

    private AuthDtos.TokenResponse issueToken(User u) {
        byte[] buf = new byte[32];
        RANDOM.nextBytes(buf);
        String raw = Base64.getUrlEncoder().withoutPadding().encodeToString(buf);
        LocalDateTime now = LocalDateTime.now();
        LocalDateTime expiresAt = now.plusDays(tokenTtlDays);

        AuthToken t = new AuthToken();
        t.setTokenHash(sha256(raw));
        t.setUserId(u.getId());
        t.setExpiresAt(expiresAt);
        t.setCreatedAt(now);
        tokenMapper.insert(t);

        return new AuthDtos.TokenResponse(raw, u.getUsername(), expiresAt.toString());
    }

    static String sha256(String s) {
        try {
            MessageDigest md = MessageDigest.getInstance("SHA-256");
            return HexFormat.of().formatHex(md.digest(s.getBytes(StandardCharsets.UTF_8)));
        } catch (NoSuchAlgorithmException e) {
            throw new IllegalStateException(e);
        }
    }
}
