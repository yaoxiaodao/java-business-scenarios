import { defineCollection, z } from 'astro:content';
import { glob } from 'astro/loaders';

const cases = defineCollection({
  // 默认 generateId 会把 README.md 的 id 压缩成父目录名（且丢掉题型层级），
  // 这里显式用相对路径做 id，题型目录 / 题目配对都依赖它。
  loader: glob({
    pattern: '**/README.md',
    base: './01-cases',
    generateId: ({ entry }) => entry.replace(/\/README\.md$/, ''),
  }),
  schema: z.object({
    id: z.string(),
    slug: z.string(),
    title: z.string(),
    angle: z.string().default(''),
    /** 维度：business / persistence / middleware / integration / runtime / quality / overview */
    layer: z.string().default('overview'),
    /** 熟练度支架：worked 完整示范 / half 半留白 / full 全留白 */
    stage: z.enum(['worked', 'half', 'full']).default('half'),
    order: z.number().default(99),
    principles: z.array(z.string()).default([]),
  }),
});

const questions = defineCollection({
  loader: glob({ pattern: '**/questions.md', base: './01-cases' }),
  schema: z.object({}),
});

const principles = defineCollection({
  loader: glob({ pattern: '*.md', base: './00-principles' }),
  schema: z.object({
    id: z.string(),
    label: z.string(),
    /** 类目（method / stability / data / domain / performance / evolution / security） */
    group: z.string().default('method'),
    order: z.number().default(99),
    /** 速查卡用：一句话原则 */
    tldr: z.string().default(''),
    /** 速查卡用：关键判据（自检式问句） */
    checks: z.array(z.string()).default([]),
  }),
});

const notes = defineCollection({
  loader: glob({ pattern: '*.md', base: './04-notes' }),
  schema: z.object({
    title: z.string(),
    description: z.string().default(''),
    order: z.number().default(99),
  }),
});

const playbook = defineCollection({
  loader: glob({ pattern: '*.md', base: './02-playbook' }),
  schema: z.object({
    title: z.string(),
    description: z.string().default(''),
    order: z.number().default(99),
  }),
});

export const collections = { cases, questions, principles, notes, playbook };
