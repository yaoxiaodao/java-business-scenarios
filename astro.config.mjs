import { defineConfig } from 'astro/config';
import vue from '@astrojs/vue';

/**
 * 部署到子路径时（GitHub Pages 项目站）：
 *   BASE_PATH=/java-business-scenarios npm run build
 * 本地开发 / 根路径部署：不设 BASE_PATH（即 '/'）
 */
const rawBase = process.env.BASE_PATH || '/';
const base = rawBase === '/' ? '/' : rawBase.replace(/\/+$/, '') + '/';
const prefix = base === '/' ? '' : base.replace(/\/$/, '');

/** 把 markdown 里的 /xxx 链接（内容里的「同 001」「原理 NN」等）加上 base 前缀 */
function rehypeBaseLinks() {
  if (!prefix) return () => {};
  const fix = (node) => {
    if (node.type === 'element') {
      for (const attr of ['href', 'src']) {
        const v = node.properties?.[attr];
        if (typeof v === 'string' && v.startsWith('/') && !v.startsWith('//')) {
          node.properties[attr] = prefix + v;
        }
      }
    }
    if (node.children) for (const c of node.children) fix(c);
  };
  return (tree) => fix(tree);
}

export default defineConfig({
  site: process.env.SITE_URL || 'https://yaoxiaodao.github.io',
  base,
  integrations: [vue()],
  // 原理合并后的旧地址：不能 404（站外/笔记里可能还有旧链接）
  redirects: {
    '/principles/indexing': prefix + '/principles/search-index',
    '/principles/capacity': prefix + '/principles/capacity-cost',
    '/principles/rollout': prefix + '/principles/compatibility',
    '/principles/map': prefix + '/map',
  },
  markdown: {
    shikiConfig: { theme: 'github-light', wrap: true },
    rehypePlugins: [rehypeBaseLinks],
  },
});
