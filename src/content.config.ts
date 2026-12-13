import { defineCollection, z } from 'astro:content';
import { glob } from 'astro/loaders';

const cases = defineCollection({
  loader: glob({ pattern: '**/README.md', base: './01-cases' }),
  schema: z.object({
    id: z.string(),
    slug: z.string(),
    title: z.string(),
    angle: z.string().default(''),
    group: z.string().default('未分类'),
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
    order: z.number().default(99),
  }),
});

export const collections = { cases, questions, principles };
