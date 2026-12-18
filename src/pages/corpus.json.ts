import type { APIRoute } from 'astro';
import { getCollection } from 'astro:content';
import { typeOf } from '../lib/caseFiles';
import { METHOD_BRIEF, HARD_RULES, CASE_CONTRACT } from '../data/method';
import { PRINCIPLE_GROUPS } from '../data/principleGroups';
import { LAYERS, TYPES, TYPE_ORDER } from '../data/taxonomy';

/**
 * 构建时导出的「方法论语料」：AI 的系统提示词的数据源。
 * 新增原理/案例后重新 build，AI 自动认得它们——不用改提示词。
 */
export const GET: APIRoute = async () => {
  const principles = (await getCollection('principles')).sort((a, b) => a.data.order - b.data.order);
  const cases = (await getCollection('cases')).sort((a, b) => a.data.order - b.data.order);

  const body = {
    method: METHOD_BRIEF,
    rules: HARD_RULES,
    contract: CASE_CONTRACT,
    groups: PRINCIPLE_GROUPS.map((g) => ({ id: g.id, label: g.label, question: g.question })),
    principles: principles.map((p) => ({
      id: p.data.id,
      order: p.data.order,
      label: p.data.label,
      group: p.data.group ?? 'method',
      tldr: p.data.tldr,
      checks: p.data.checks,
    })),
    cases: cases.map((c) => ({
      id: c.data.id,
      slug: c.data.slug,
      title: c.data.title,
      angle: c.data.angle,
      layer: c.data.layer,
      type: typeOf(c.id),
    })),
    layers: Object.entries(LAYERS).map(([id, label]) => ({ id, label })),
    types: TYPE_ORDER.map((t) => ({ id: t, label: TYPES[t].label, template: TYPES[t].template })),
  };

  return new Response(JSON.stringify(body), {
    headers: { 'content-type': 'application/json; charset=utf-8' },
  });
};
