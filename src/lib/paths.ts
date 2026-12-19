/**
 * 部署到子路径（如 GitHub Pages 项目站 https://user.github.io/repo/）时，
 * 站内所有绝对链接/请求都要带上 base。构建时用环境变量切换：
 *   BASE_PATH=/java-business-scenarios npm run build
 */
const RAW = (import.meta.env.BASE_URL || '/').replace(/\/+$/, '');

/** 站点的路径前缀（根部署时是空串） */
export const BASE = RAW === '/' ? '' : RAW;

/** 把站内绝对路径加上 base 前缀（幂等：已经带前缀的不重复加） */
export const u = (p: string): string => {
  if (!BASE || !p.startsWith('/')) return p;
  if (p === BASE || p.startsWith(BASE + '/')) return p;
  return BASE + p;
};

/** 去掉 pathname 的 base 前缀（用于「当前页高亮」比较） */
export const stripBase = (pathname: string): string => {
  if (!BASE) return pathname;
  const p = pathname.startsWith(BASE) ? pathname.slice(BASE.length) : pathname;
  return p || '/';
};
