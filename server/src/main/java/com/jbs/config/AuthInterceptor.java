package com.jbs.config;

import com.jbs.auth.AuthService;
import com.jbs.common.UserContext;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.web.servlet.HandlerInterceptor;

/** 校验 Authorization: Bearer <token>；拿不到/过期 → 401 */
public class AuthInterceptor implements HandlerInterceptor {
    private final AuthService authService;

    public AuthInterceptor(AuthService authService) {
        this.authService = authService;
    }

    @Override
    public boolean preHandle(HttpServletRequest request, HttpServletResponse response, Object handler) {
        if ("OPTIONS".equalsIgnoreCase(request.getMethod())) return true; // CORS 预检不带 token
        String auth = request.getHeader("Authorization");
        if (auth == null || !auth.startsWith("Bearer ")) {
            throw com.jbs.common.ApiException.unauthorized("缺少 Authorization: Bearer <token>");
        }
        long userId = authService.resolveToken(auth.substring(7).trim());
        UserContext.set(userId);
        return true;
    }
}
