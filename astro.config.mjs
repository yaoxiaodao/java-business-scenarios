import { defineConfig } from 'astro/config';
import vue from '@astrojs/vue';

export default defineConfig({
  site: 'http://localhost:4321',
  integrations: [vue()],
  markdown: {
    shikiConfig: { theme: 'github-light', wrap: true },
  },
});
