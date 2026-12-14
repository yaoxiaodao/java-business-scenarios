export interface Breakpoint {
  id: string;
  slug: string;
  caseTitle: string;
  letter: string;
  label: string;
  qid: string;
  text: string;
  /** 答案所在章节锚点（自动推导，可能缺省） */
  answerHref?: string;
  answerLabel?: string;
  status: 'open' | 'fixed';
  createdAt: number;
}

export interface CaseProgress {
  readAt?: number;
  quiz?: { total: number; stuck: number; at: number };
}

type ProgressMap = Record<string, CaseProgress>;

const BP_KEY = 'jbs:breakpoints';
const PG_KEY = 'jbs:progress';

const hasStore = (): boolean => typeof localStorage !== 'undefined';

function read<T>(key: string, fallback: T): T {
  if (!hasStore()) return fallback;
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

function write(key: string, value: unknown): void {
  if (!hasStore()) return;
  localStorage.setItem(key, JSON.stringify(value));
}

/* ---------------- 断点 ---------------- */

export const getBreakpoints = (): Breakpoint[] => read<Breakpoint[]>(BP_KEY, []);

export function addBreakpoint(
  bp: Omit<Breakpoint, 'id' | 'status' | 'createdAt'>,
): boolean {
  const all = getBreakpoints();
  const dup = all.some((x) => x.slug === bp.slug && x.qid === bp.qid && x.status === 'open');
  if (dup) return false;
  all.unshift({ ...bp, id: uid(), status: 'open', createdAt: Date.now() });
  write(BP_KEY, all);
  return true;
}

export function setBreakpointStatus(id: string, status: Breakpoint['status']): void {
  write(BP_KEY, getBreakpoints().map((b) => (b.id === id ? { ...b, status } : b)));
}

export function removeBreakpoint(id: string): void {
  write(BP_KEY, getBreakpoints().filter((b) => b.id !== id));
}

export function openCount(): number {
  return getBreakpoints().filter((b) => b.status === 'open').length;
}

/** 导出为 Markdown，方便贴进笔记/复习清单 */
export function exportMarkdown(): string {
  const all = getBreakpoints();
  const open = all.filter((b) => b.status === 'open');
  const lines: string[] = ['# 断点清单', '', `未清 ${open.length} / 共 ${all.length}`, ''];
  for (const b of open) {
    lines.push(`- [ ] **${b.qid}** ${b.text}`);
    lines.push(`  - 出处：${b.caseTitle} · ${b.label}`);
    if (b.answerHref) lines.push(`  - 去补：${b.answerHref}`);
  }
  const fixed = all.filter((b) => b.status === 'fixed');
  if (fixed.length) {
    lines.push('', '## 已清', '');
    for (const b of fixed) lines.push(`- [x] **${b.qid}** ${b.text}`);
  }
  return lines.join('\n');
}

export function exportBreakpoints(): string {
  return JSON.stringify(getBreakpoints(), null, 2);
}

export function importBreakpoints(json: string): number {
  const incoming = JSON.parse(json);
  if (!Array.isArray(incoming)) throw new Error('格式不对：应为数组');
  const clean: Breakpoint[] = incoming
    .filter((b) => b && typeof b.slug === 'string' && typeof b.text === 'string')
    .map((b) => ({
      id: typeof b.id === 'string' ? b.id : uid(),
      slug: b.slug,
      caseTitle: b.caseTitle ?? b.slug,
      letter: b.letter ?? '?',
      label: b.label ?? '',
      qid: b.qid ?? '?',
      text: b.text,
      answerHref: typeof b.answerHref === 'string' ? b.answerHref : undefined,
      answerLabel: typeof b.answerLabel === 'string' ? b.answerLabel : undefined,
      status: b.status === 'fixed' ? 'fixed' : 'open',
      createdAt: typeof b.createdAt === 'number' ? b.createdAt : Date.now(),
    }));
  write(BP_KEY, clean);
  return clean.length;
}

/* ---------------- 进度 ---------------- */

export const getProgress = (): ProgressMap => read<ProgressMap>(PG_KEY, {});

export function getCaseProgress(slug: string): CaseProgress {
  return getProgress()[slug] ?? {};
}

export function markRead(slug: string, read = true): void {
  const all = getProgress();
  all[slug] = { ...all[slug], readAt: read ? Date.now() : undefined };
  write(PG_KEY, all);
}

export function saveQuizResult(slug: string, total: number, stuck: number): void {
  const all = getProgress();
  all[slug] = { ...all[slug], quiz: { total, stuck, at: Date.now() } };
  write(PG_KEY, all);
}

export function resetAll(): void {
  if (!hasStore()) return;
  localStorage.removeItem(BP_KEY);
  localStorage.removeItem(PG_KEY);
}

function uid(): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) return crypto.randomUUID();
  return Math.random().toString(36).slice(2) + Date.now().toString(36);
}
