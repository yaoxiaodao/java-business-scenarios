import type { APIRoute } from 'astro';
import { getCollection } from 'astro:content';
import { typeOf } from '../lib/caseFiles';
import { TYPES, layerLabel } from '../data/taxonomy';
import { u } from '../lib/paths';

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
  const notes = await getCollection('notes');
  const playbook = await getCollection('playbook');

  const docs = [
    ...cases.map((c) => ({
      kind: 'case' as const,
      id: c.data.id,
      slug: c.data.slug,
      title: c.data.title,
      meta: `${TYPES[typeOf(c.id) as keyof typeof TYPES]?.label ?? typeOf(c.id)} · ${layerLabel(c.data.layer)}`,
      angle: c.data.angle,
      url: u(`/cases/${c.data.slug}`),
      text: plain(c.body ?? '').slice(0, 6000),
    })),
    ...principles.map((p) => ({
      kind: 'principle' as const,
      id: `#${p.data.order}`,
      slug: p.data.id,
      title: p.data.label,
      meta: '原理',
      angle: '',
      url: u(`/principles/${p.data.id}`),
      text: plain(p.body ?? '').slice(0, 6000),
    })),
    ...playbook.map((n) => ({
      kind: 'note' as const,
      id: 'playbook',
      slug: n.id,
      title: n.data.title,
      meta: '表达层',
      angle: n.data.description,
      url: u(`/playbook/${n.id}`),
      text: plain(n.body ?? '').slice(0, 8000),
    })),
    ...notes.map((n) => ({
      kind: 'note' as const,
      id: 'note',
      slug: n.id,
      title: n.data.title,
      meta: '工具页',
      angle: n.data.description,
      url: u(n.id === '术语表' ? '/glossary' : '/compare'),
      text: plain(n.body ?? '').slice(0, 8000),
    })),
  ];

  return new Response(JSON.stringify(docs), {
    headers: { 'content-type': 'application/json; charset=utf-8' },
  });
};
