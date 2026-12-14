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
  /** 间隔重复：已复习次数（决定下次间隔） */
  reviewCount: number;
  /** 下一次该复习的时间戳；缺失=老数据，视为立即到期 */
  nextReviewAt?: number;
  lastReviewedAt?: number;
}

/**
 * 间隔重复的间隔（天）。
 * 依据：遗忘曲线 + 检索练习——第一次间隔要短（1 天），
 * 每次成功回忆后拉长，连续失败则回到 1 天（重新学习）。
 */
export const REVIEW_STEPS = [1, 3, 7, 15, 30, 60];
const DAY = 86_400_000;

export function stepDays(reviewCount: number): number {
  return REVIEW_STEPS[Math.min(Math.max(reviewCount, 0), REVIEW_STEPS.length - 1)];
}

export function nextReviewFrom(reviewCount: number, from = Date.now()): number {
  return from + stepDays(reviewCount) * DAY;
}

/** 到期待复习：未清 + 已到期（老数据没有 nextReviewAt 时按 createdAt 判定，视为立即到期） */
export function isDue(b: Breakpoint, now = Date.now()): boolean {
  if (b.status !== 'open') return false;
  return (b.nextReviewAt ?? b.createdAt) <= now;
}

export function daysUntil(ts: number, now = Date.now()): number {
  return Math.ceil((ts - now) / DAY);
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

/** 读出来时补齐旧数据字段，保证 UI 不会因为 undefined 出错 */
export const getBreakpoints = (): Breakpoint[] =>
  read<Breakpoint[]>(BP_KEY, []).map((b) => ({
    ...b,
    reviewCount: b.reviewCount ?? 0,
  }));

export function addBreakpoint(
  bp: Omit<Breakpoint, 'id' | 'status' | 'createdAt'>,
): boolean {
  const all = getBreakpoints();
  const dup = all.some((x) => x.slug === bp.slug && x.qid === bp.qid && x.status === 'open');
  if (dup) return false;
  const now = Date.now();
  all.unshift({
    ...bp,
    id: uid(),
    status: 'open',
    createdAt: now,
    reviewCount: 0,
    nextReviewAt: nextReviewFrom(0, now), // 明天第一次复习
  });
  write(BP_KEY, all);
  return true;
}

export function setBreakpointStatus(id: string, status: Breakpoint['status']): void {
  write(BP_KEY, getBreakpoints().map((b) => (b.id === id ? { ...b, status } : b)));
}

export function removeBreakpoint(id: string): void {
  write(BP_KEY, getBreakpoints().filter((b) => b.id !== id));
}

/**
 * 复习一次的结果：
 *  - 想起来了 → reviewCount+1，间隔按阶梯拉长
 *  - 还是不行 → reviewCount 归零，明天再来（重新学习）
 */
export function reviewBreakpoint(id: string, remembered: boolean): void {
  const now = Date.now();
  write(
    BP_KEY,
    getBreakpoints().map((b) => {
      if (b.id !== id) return b;
      const count = remembered ? (b.reviewCount ?? 0) + 1 : 0;
      return {
        ...b,
        reviewCount: count,
        lastReviewedAt: now,
        nextReviewAt: nextReviewFrom(count, now),
      };
    }),
  );
}

/** 主动推迟一天（"今天状态不好"），不计成功也不重置 */
export function snoozeBreakpoint(id: string): void {
  const now = Date.now();
  write(
    BP_KEY,
    getBreakpoints().map((b) =>
      b.id === id ? { ...b, nextReviewAt: now + DAY } : b,
    ),
  );
}

export function dueBreakpoints(now = Date.now()): Breakpoint[] {
  return getBreakpoints()
    .filter((b) => isDue(b, now))
    .sort((a, b) => (a.nextReviewAt ?? a.createdAt) - (b.nextReviewAt ?? b.createdAt));
}

export function dueCount(now = Date.now()): number {
  return dueBreakpoints(now).length;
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
