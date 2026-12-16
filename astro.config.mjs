import { defineConfig } from 'astro/config';
import vue from '@astrojs/vue';

export default defineConfig({
  site: 'http://localhost:4321',
  integrations: [vue()],
  // 原理合并后的旧地址：不能 404（站外/笔记里可能还有旧链接）
  redirects: {
    '/principles/indexing': '/principles/search-index',
    '/principles/capacity': '/principles/capacity-cost',
    '/principles/rollout': '/principles/compatibility',
    '/principles/map': '/map',
  },
  markdown: {
    shikiConfig: { theme: 'github-light', wrap: true },
  },
});
