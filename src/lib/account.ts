/**
 * 账号（可选）：后端默认跑在 http://localhost:8080（server/ 目录里的 Spring Boot）。
 * 地址与 token 都存在浏览器本地；不登录时站点功能完全不受影响。
 */
export interface Auth {
  token: string;
  username: string;
  expiresAt?: string;
}

const AUTH_KEY = 'jbs:auth';
const API_KEY = 'jbs:api';
const LOCAL_BASE = 'http://localhost:8080';
/** 站点部署前缀（构建时 BASE_PATH 决定）：'' 或 '/jbs' */
const BASE = (import.meta.env.BASE_URL || '/').replace(/\/+$/, '');

/**
 * 默认 API 地址：
 *  - 本地开发（localhost/127.0.0.1）→ 直连 Spring Boot 8080（跨端口，走 CORS）
 *  - 线上（同源部署，nginx 把 <BASE>/api/ 反代到后端）→ 用 <BASE>，拼上 /api/... 就是同源接口
 */
function defaultApiBase(): string {
  if (typeof location !== 'undefined') {
    const h = location.hostname;
    if (h === 'localhost' || h === '127.0.0.1') return LOCAL_BASE;
  }
  return BASE;
}

function readLS(key: string): string | null {
  if (typeof localStorage === 'undefined') return null;
  try { return localStorage.getItem(key); } catch { return null; }
}

export function apiBase(): string {
  const v = readLS(API_KEY) ?? defaultApiBase();
  return v.replace(/\/+$/, '');
}

export function setApiBase(v: string): void {
  localStorage.setItem(API_KEY, v.trim().replace(/\/+$/, ''));
}

export function getAuth(): Auth | null {
  const raw = readLS(AUTH_KEY);
  if (!raw) return null;
  try {
    const a = JSON.parse(raw) as Auth;
    return a?.token ? a : null;
  } catch { return null; }
}

export function saveAuth(a: Auth): void {
  localStorage.setItem(AUTH_KEY, JSON.stringify(a));
}

export function clearAuth(): void {
  localStorage.removeItem(AUTH_KEY);
}

export class ApiError extends Error {
  constructor(message: string, public status: number, public body?: unknown) {
    super(message);
  }
}

/** 带 token 的 JSON 请求；401 时清掉本地登录态并抛出（让 UI 回到未登录） */
export async function api<T>(
  path: string,
  opts: { method?: string; body?: unknown } = {},
): Promise<T> {
  const auth = getAuth();
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (auth?.token) headers.Authorization = `Bearer ${auth.token}`;

  const res = await fetch(apiBase() + path, {
    method: opts.method ?? 'GET',
    headers,
    body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
  });

  const text = await res.text();
  let data: unknown = null;
  if (text) { try { data = JSON.parse(text); } catch { data = text; } }

  if (!res.ok) {
    if (res.status === 401 && path.startsWith('/api/sync')) clearAuth();
    const msg = (data && typeof data === 'object' && 'error' in data)
      ? String((data as { error: unknown }).error)
      : `HTTP ${res.status}`;
    throw new ApiError(msg, res.status, data);
  }
  return data as T;
}
