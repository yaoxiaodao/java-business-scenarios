import type { GeneratedCase, ValidationResult } from './validateCase';
import type { QARound } from './prompt';

export interface PendingClarify {
  understanding: string;
  type: string;
  layer: string;
  similar: { id: string; why: string }[];
  principles: string[];
  questions: { id: string; question: string; why: string; options: { label: string; desc: string }[] }[];
}

export interface AskSession {
  stage: 'input' | 'clarify' | 'generating' | 'done';
  scenario: string;
  rounds: QARound[];
  pending: PendingClarify | null;
  result: GeneratedCase | null;
  validation: ValidationResult | null;
  /** 进行中时累积的原始流（中断后能看残留） */
  streamText: string;
  /** 落盘那一刻是否正在请求（用来判断「上次是不是中断了」） */
  running: 'clarify' | 'generate' | null;
  savedLid: string | null;
  updatedAt: number;
}

const KEY = 'jbs:askSession';

export function saveSession(s: AskSession): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(s));
  } catch {
    /* 超出配额就算了：至少主流程还能跑 */
  }
}

export function loadSession(): AskSession | null {
  if (typeof localStorage === 'undefined') return null;
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return null;
    const s = JSON.parse(raw) as AskSession;
    if (!s || typeof s !== 'object') return null;
    return s;
  } catch {
    return null;
  }
}

export function clearSession(): void {
  localStorage.removeItem(KEY);
}

/** 距上次落盘多久（用于显示「中断于 X 分钟前」） */
export function sinceText(ts: number): string {
  const d = Math.max(0, Date.now() - ts);
  const m = Math.floor(d / 60000);
  if (m < 1) return '不到 1 分钟前';
  if (m < 60) return `${m} 分钟前`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h} 小时前`;
  return `${Math.floor(h / 24)} 天前`;
}
