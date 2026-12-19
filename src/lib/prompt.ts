import type { ChatMessage } from './ai';

export interface CorpusPrinciple {
  id: string;
  order: number;
  label: string;
  group: string;
  tldr: string;
  checks: string[];
}
export interface CorpusCase {
  id: string;
  slug: string;
  title: string;
  angle: string;
  layer: string;
  type: string;
}
export interface Corpus {
  method: string;
  rules: string[];
  contract: string;
  groups: { id: string; label: string; question: string }[];
  principles: CorpusPrinciple[];
  cases: CorpusCase[];
  layers: { id: string; label: string }[];
  types: { id: string; label: string; template: string }[];
}

export interface QARound {
  question: string;
  answer: string;
}

/** 系统提示词：方法论 + 硬规则 + 原理清单 + 已有案例 + 输出契约 */
export function buildSystem(c: Corpus): string {
  const groups = c.groups
    .map((g) => `- ${g.label}（${g.id}）—— 回答「${g.question}」`)
    .join('\n');

  const principles = c.principles
    .map(
      (p) =>
        `#${p.order} ${p.id} ${p.label} ｜${p.tldr}\n    判据：${p.checks.slice(0, 3).join(' / ')}`,
    )
    .join('\n');

  const cases = c.cases
    .map((x) => `${x.id} ${x.title}（${x.slug}｜${x.type}｜${x.layer}）— ${x.angle}`)
    .join('\n');

  return `你是「Java 业务场景思维训练库」的案例生成助手。

这个库的价值观（你的输出必须体现）：
- 不背答案，练推导；面试高级岗的分野是「能做取舍」而不是「知道名词」。
- 每个手段必须写出代价；每个结论必须写出失效方向；降级方向必须更保守。
- 敢说「这里不需要」比会说「这里需要」更值钱。

【方法论】
${c.method}

【硬规则】
${c.rules.map((r, i) => `${i + 1}. ${r}`).join('\n')}

【原理清单（principles 只能从这里选 id）】
${principles}

【原理类目（layer 不等于 group；layer 见下）】
${groups}

【已有案例（可以写成「同 001」这种形式引用）】
${cases}

【输出契约】
${c.contract}`;
}

const CLARIFY_SCHEMA = `只输出 JSON（不要 markdown 围栏、不要解释），格式：
{
  "understanding": "一句话复述你理解到的场景（含你猜的量级）",
  "type": "design | diagnose | pitfall | model | scenario",
  "layer": "business | persistence | middleware | integration | runtime | security | quality | overview",
  "similar": [{"id": "001", "why": "为什么类似"}],
  "principles": ["derivation", "tradeoff"],
  "questions": [
    {
      "id": "q1",
      "question": "要确认什么",
      "why": "这个信息改变哪个决策",
      "options": [{"label": "选项A（推荐）", "desc": "这个选择意味着什么"}, {"label": "选项B", "desc": "..."}]
    }
  ],
  "done": false
}
规则：
- 每轮最多 3 个问题（越少越好），每个问题 2–4 个备选，**第一个备选是你推荐的默认值**。
- **必须简短**：question ≤ 30 字，每个 option 的 label ≤ 12 字、desc ≤ 20 字，understanding ≤ 40 字。不要写长段落。
- 严格只输出一个 JSON 对象，不要任何解释文字。
- 问题必须是「能改变方案走向」的（量级 / 时效 / 唯一不可让的约束 / 能否异步 / 数据量）。
- 如果用户的信息已经够生成一篇合格案例，就输出 "done": true 且 "questions": []。
- 不要在第一轮就给完整方案，也不要问「你还有什么要补充的」这种泛问题。`;

export function clarifyMessages(
  c: Corpus,
  scenario: string,
  rounds: QARound[],
  lastMeta: { understanding?: string } = {},
): ChatMessage[] {
  const qa =
    rounds.length > 0
      ? '\n\n你已经问过并得到回答：\n' +
        rounds.map((r, i) => `${i + 1}. 问：${r.question}\n   答：${r.answer}`).join('\n')
      : '';
  const hint = lastMeta.understanding ? `\n\n你上一轮的复述：${lastMeta.understanding}` : '';

  return [
    { role: 'system', content: buildSystem(c) },
    {
      role: 'user',
      content: `用户的场景描述：\n「${scenario}」${qa}${hint}\n\n请判断：信息够不够？不够就问下一轮（最多 3 个问题，每个带备选）；够了就 done=true。\n\n${CLARIFY_SCHEMA}`,
    },
  ];
}

const README_SCHEMA = `只输出 JSON（不要 markdown 围栏、不要解释），格式：
{
  "meta": {
    "slug": "kebab-case-english-slug",
    "title": "中文标题（不含编号）",
    "angle": "一句话说清这个场景的独特矛盾",
    "layer": "business | persistence | middleware | integration | runtime | security | quality | overview",
    "type": "design | diagnose | pitfall | model | scenario",
    "principles": ["derivation", "tradeoff"],
    "stage": "half"
  },
  "readme": "案例正文 markdown（不含 frontmatter，从引用块开始）"
}
注意：
- readme 的二级标题（design 题）必须原样是「## S1 定性 / ## S2 定量 / ## S3 找塌陷点 / ## S4 单手段加固 / ## S5 失效剧本」，最后要有「## 迁移提示」。
  （其他题型按对应模板写 4 个以上二级标题。）
- S4/S5 用 <details><summary>点开：...</summary> ... </details> 折叠，折叠内小标题用 **L1 · ...** 而不是 ###。
- 数字是假设时要写明「假设」。
- 只写正文，**不要**在这一步输出追问链（下一步再生成）。
- **长度控制**：正文合计 1500–2600 字，S1–S5 每节 150–350 字；不要写超长段落或重复总结。`;

const QUIZ_SCHEMA = (part: string) => `只输出 JSON（不要 markdown 围栏、不要解释），格式：
{
  "questions": "追问链 markdown 片段"
}
要求：
- 这次只写两个组：${part === 'AB' ? '「## A 组 · 边界」和「## B 组 · 失效」' : '「## C 组 · 极端量级」和「## D 组 · 迁移」'}，每组 4 题（共 8 题）。
- 每组内题目编号从 1 开始；题干下面空一行，缩进 3 空格写：
     <details><summary>参考答案</summary>
  
     答案正文（2–4 句，说清判据与取舍）
  
     </details>
- 每题都必须有参考答案。
- 题目要针对案例正文里的具体取舍与代价，不要泛泛而谈。
- 只输出这两组，不要写其他组。`;

export function readmeMessages(
  c: Corpus,
  scenario: string,
  rounds: QARound[],
): ChatMessage[] {
  const qa =
    rounds.length > 0
      ? '\n\n确认到的信息：\n' +
        rounds.map((r, i) => `${i + 1}. ${r.question}\n   回答：${r.answer}`).join('\n')
      : '';
  return [
    { role: 'system', content: buildSystem(c) },
    {
      role: 'user',
      content: `场景：\n「${scenario}」${qa}\n\n信息已经足够。第一步：先生成**案例正文**（meta + readme）。追问链下一步再生成。\n\n${README_SCHEMA}`,
    },
  ];
}

/** 追问链分两批（A/B 与 C/D），避免一次性输出太长被截断 */
export function quizMessages(
  c: Corpus,
  scenario: string,
  rounds: QARound[],
  meta: unknown,
  readme: string,
  part: 'AB' | 'CD',
): ChatMessage[] {
  const qa =
    rounds.length > 0
      ? '\n\n确认到的信息：\n' +
        rounds.map((r, i) => `${i + 1}. ${r.question}\n   回答：${r.answer}`).join('\n')
      : '';
  return [
    { role: 'system', content: buildSystem(c) },
    {
      role: 'user',
      content: `场景：\n「${scenario}」${qa}\n\n已生成的案例正文如下（元信息：${JSON.stringify(
        meta,
      )}）：\n\n-------\n${readme}\n-------\n\n现在第二步：基于这篇正文生成追问链的**其中两个组**。\n\n${QUIZ_SCHEMA(part)}`,
    },
  ];
}

export function repairMessages(
  c: Corpus,
  original: ChatMessage[],
  bad: string,
  errors: string[],
): ChatMessage[] {
  return [
    ...original,
    { role: 'assistant', content: bad.length > 6000 ? bad.slice(0, 6000) + '\n…(截断)' : bad },
    {
      role: 'user',
      content: `你上一次的输出没有通过站内校验，错误如下：\n${errors.map((e, i) => `${i + 1}. ${e}`).join('\n')}\n\n请**只输出修正后的完整 JSON**（同样不要围栏、不要解释），修复以上全部错误。`,
    },
  ];
}
