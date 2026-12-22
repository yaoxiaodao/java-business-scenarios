package com.jbs.common;

/** 当前请求的登录用户（由 AuthInterceptor 写入，请求结束清掉） */
public final class UserContext {
    private static final ThreadLocal<Long> CURRENT = new ThreadLocal<>();

    private UserContext() {}

    public static void set(Long userId) { CURRENT.set(userId); }

    public static Long get() { return CURRENT.get(); }

    /** 拿不到就 401（默认拒绝） */
    public static long require() {
        Long id = CURRENT.get();
        if (id == null) throw ApiException.unauthorized("未登录");
        return id;
    }

    public static void clear() { CURRENT.remove(); }
}
