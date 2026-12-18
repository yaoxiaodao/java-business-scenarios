import { parseQuestions } from './questions';

export interface GeneratedMeta {
  slug: string;
  title: string;
  angle: string;
  layer: string;
  type: string;
  principles: string[];
  stage?: string;
}

export interface GeneratedCase {
  meta: GeneratedMeta;
  /** 正文（不含 frontmatter），从 `# 标题` 或引用块开始 */
  readme: string;
  /** 追问链 markdown（`## A 组 · 边界` 开头） */
  questions: string;
}

export interface ValidationResult {
  errors: string[];
  warnings: string[];
  stats: { h2: number; sections: string[]; questions: number; answers: number; groups: number };
}

const LAYERS = [
  'business', 'persistence', 'middleware', 'integration',
  'runtime', 'security', 'quality', 'overview',
];
const TYPES = ['design', 'diagnose', 'pitfall', 'model', 'scenario'];

const DESIGN_SECTIONS = ['S1 定性', 'S2 定量', 'S3 找塌陷点', 'S4 单手段加固', 'S5 失效剧本'];

const FORBIDDEN: { re: RegExp; msg: string }[] = [
  { re: /回源\s*(到)?\s*(数据库|DB)/i, msg: '出现「回源数据库」——缓存挂了应熔断，不能回源（原理 03 铁律）' },
  { re: /加机器就行|加机器就能扛|扩容就行/, msg: '出现「加机器就行」这类空话（没有代价与边界）' },
  { re: /上 Redis 就行|加个缓存就行/, msg: '出现「加缓存就行」这类空话（没有代价）' },
];

/**
 * 浏览器端校验：把 AI 产出当「代码」来 lint。
 * 校验不通过 → 把 errors 回喂给模型重试，而不是直接把半成品给用户。
 */
export function validateCase(
  c: GeneratedCase,
  knownPrinciples: string[],
  knownCaseIds: string[],
): ValidationResult {
  const errors: string[] = [];
  const warnings: string[] = [];

  const meta = c.meta ?? ({} as GeneratedMeta);
  if (!meta.title?.trim()) errors.push('meta.title 为空');
  if (!meta.angle?.trim()) errors.push('meta.angle 为空（一句话说清这个场景的独特矛盾）');
  if (!meta.slug?.trim()) errors.push('meta.slug 为空');
  else if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(meta.slug)) {
    errors.push(`meta.slug「${meta.slug}」必须是 kebab-case 英文（只用 a-z0-9-）`);
  }
  if (!LAYERS.includes(meta.layer)) errors.push(`meta.layer「${meta.layer}」非法（应为 ${LAYERS.join('/')}）`);
  if (!TYPES.includes(meta.type)) errors.push(`meta.type「${meta.type}」非法（应为 ${TYPES.join('/')}）`);

  const ps = Array.isArray(meta.principles) ? meta.principles : [];
  const unknown = ps.filter((p) => !knownPrinciples.includes(p));
  if (unknown.length) errors.push(`引用了不存在的原理 id：${unknown.join(', ')}（只能从清单里选）`);
  if (ps.length < 2) errors.push(`principles 至少 2 条（当前 ${ps.length} 条）`);

  /* ---------- 正文结构 ---------- */
  const readme = c.readme ?? '';
  const h2 = [...readme.matchAll(/^##\s+(.+)$/gm)].map((m) => m[1].trim());

  if (meta.type === 'design') {
    for (const need of DESIGN_SECTIONS) {
      if (!h2.some((h) => h.startsWith(need))) errors.push(`缺少二级标题「## ${need}」（答案映射与目录依赖它）`);
    }
  } else if (h2.length < 4) {
    errors.push('正文至少需要 4 个二级标题（按对应题型的模板写）');
  }

  if (!readme.includes('迁移') && !readme.includes('迁移提示')) {
    errors.push('缺少「迁移提示」一节（同构能力的出口）');
  }
  if (!/引用原理/.test(readme)) warnings.push('缺少「> **引用原理**」引用块');
  if (!/反直觉|核心结论/.test(readme)) warnings.push('缺少「核心反直觉结论」那句');
  if (readme.length < 1500) warnings.push(`正文偏短（${readme.length} 字符）`);

  /* ---------- 追问链 ---------- */
  const sections = parseQuestions(c.questions ?? '');
  const qs = sections.reduce((n, s) => n + s.items.length, 0);
  const answered = sections.reduce((n, s) => n + s.items.filter((i) => i.answer?.trim()).length, 0);

  if (meta.type === 'design') {
    if (sections.length < 4) errors.push(`题组数 ${sections.length}，需要 A–D 四组`);
  } else if (sections.length < 3) {
    errors.push(`题组数 ${sections.length}，至少需要 3 组`);
  }
  if (qs < 16) errors.push(`题目共 ${qs} 条，至少需要 16 条`);
  if (answered < qs) {
    errors.push(`有 ${qs - answered} 条题目缺少参考答案（每题都必须有缩进 3 空格的 <details> 参考答案）`);
  }
  for (const s of sections) {
    if (s.items.length < 3) errors.push(`${s.letter} 组只有 ${s.items.length} 题（每组至少 3 题）`);
  }

  /* ---------- 禁用句 ---------- */
  const blob = `${readme}\n${c.questions ?? ''}`;
  for (const f of FORBIDDEN) {
    if (f.re.test(blob)) warnings.push(f.msg);
  }

  /* ---------- 站内引用 ---------- */
  const refs = [...blob.matchAll(/(?:同|见|参)\s(0\d{2})/g)].map((m) => m[1]);
  const dangling = [...new Set(refs)].filter((id) => !knownCaseIds.includes(id));
  if (dangling.length) warnings.push(`引用了不存在的案例编号：${dangling.join(', ')}（导出后会是死文本）`);

  return {
    errors,
    warnings,
    stats: { h2: h2.length, sections: h2, questions: qs, answers: answered, groups: sections.length },
  };
}
