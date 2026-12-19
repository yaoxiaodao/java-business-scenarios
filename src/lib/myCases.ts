import type { GeneratedCase } from './validateCase';

export interface MyCase extends GeneratedCase {
  /** 本地 id（时间戳） */
  lid: string;
  /** 原始输入的场景描述 */
  scenario: string;
  /** 追问确认的问答（保留，便于回顾「当时为什么这么定」） */
  qa: { question: string; answer: string }[];
  createdAt: number;
  /** 导出时用的编号（在站内最后编号基础上递增） */
  order: number;
}

const KEY = 'jbs:myCases';

export function getMyCases(): MyCase[] {
  if (typeof localStorage === 'undefined') return [];
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return [];
    const arr = JSON.parse(raw);
    return Array.isArray(arr) ? arr : [];
  } catch {
    return [];
  }
}

export function saveMyCase(c: MyCase): void {
  const all = getMyCases().filter((x) => x.lid !== c.lid);
  all.unshift(c);
  localStorage.setItem(KEY, JSON.stringify(all.slice(0, 30)));
}

export function removeMyCase(lid: string): void {
  localStorage.setItem(KEY, JSON.stringify(getMyCases().filter((x) => x.lid !== lid)));
}

export function updateMyCase(lid: string, patch: Partial<MyCase>): void {
  const all = getMyCases().map((x) => (x.lid === lid ? { ...x, ...patch } : x));
  localStorage.setItem(KEY, JSON.stringify(all));
}

/** 组装成可直接放进 01-cases/<type>/<order>-<slug>/ 的 README.md（含 frontmatter） */
export function toReadmeFile(c: MyCase): string {
  const fm = [
    '---',
    `id: "${String(c.order).padStart(3, '0')}"`,
    `slug: ${c.meta.slug}`,
    `title: ${c.meta.title}`,
    `angle: ${c.meta.angle}`,
    `layer: ${c.meta.layer}`,
    `stage: ${c.meta.stage ?? 'half'}`,
    `order: ${c.order}`,
    `principles: [${c.meta.principles.join(', ')}]`,
    '---',
  ].join('\n');
  const body = c.readme.trimStart();
  return `${fm}\n\n${body.startsWith('#') ? body : `# ${c.meta.title}\n\n${body}`}\n`;
}

export function toQuestionsFile(c: MyCase): string {
  return c.questions.trimStart() + '\n';
}

export function download(filename: string, content: string): void {
  const blob = new Blob([content], { type: 'text/markdown;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}
