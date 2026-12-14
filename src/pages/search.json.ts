import type { APIRoute } from 'astro';
import { getCollection } from 'astro:content';
import { typeOf } from '../lib/caseFiles';
import { TYPES, layerLabel } from '../data/taxonomy';

/** 去掉 Markdown 记号，只留可搜索的纯文本 */
function plain(md: string): string {
  return md
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/<details>|<\/details>|<summary>|<\/summary>/g, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/[#>*`_|]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export const GET: APIRoute = async () => {
  const cases = await getCollection('cases');
  const principles = await getCollection('principles');

  const docs = [
    ...cases.map((c) => ({
      kind: 'case' as const,
      id: c.data.id,
      slug: c.data.slug,
      title: c.data.title,
      meta: `${TYPES[typeOf(c.id) as keyof typeof TYPES]?.label ?? typeOf(c.id)} · ${layerLabel(c.data.layer)}`,
      angle: c.data.angle,
      url: `/cases/${c.data.slug}`,
      text: plain(c.body ?? '').slice(0, 6000),
    })),
    ...principles.map((p) => ({
      kind: 'principle' as const,
      id: `#${p.data.order}`,
      slug: p.data.id,
      title: p.data.label,
      meta: '原理',
      angle: '',
      url: `/principles/${p.data.id}`,
      text: plain(p.body ?? '').slice(0, 6000),
    })),
  ];

  return new Response(JSON.stringify(docs), {
    headers: { 'content-type': 'application/json; charset=utf-8' },
  });
};
