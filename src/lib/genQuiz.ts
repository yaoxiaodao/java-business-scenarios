import { chat, extractJSON, getAISettings, isConfigured, type ChatMessage } from './ai';
import { quizMessages, repairMessages, type Corpus } from './prompt';
import { validateQuestions, type GeneratedMeta } from './validateCase';
import type { QARound } from './prompt';

export interface QuizTarget {
  meta: GeneratedMeta;
  readme: string;
  scenario?: string;
  qa?: QARound[];
  /** 已生成的部分（A/B 组），用于只补 C/D 组 */
  existing?: string;
}

export interface QuizGenResult {
  questions: string;
  errors: string[];
  warnings: string[];
}

const hasGroup = (t: string, L: string) => new RegExp(`^##\\s+${L}\\s*组`, 'm').test(t);
export const quizGroupState = (t: string) => {
  const ab = hasGroup(t, 'A') && hasGroup(t, 'B');
  const cd = hasGroup(t, 'C') && hasGroup(t, 'D');
  return { ab, cd, complete: ab && cd, partial: (ab || cd) && !(ab && cd) };
};

/**
 * 给一篇已有正文的案例「补自测题」：A/B 与 C/D 分两批。
 * 每批校验（题数/答案），不通过把错误回喂重试一次。
 */
export async function generateQuiz(
  corpus: Corpus,
  target: QuizTarget,
  onNote?: (note: string) => void,
  signal?: AbortSignal,
): Promise<QuizGenResult> {
  const s = getAISettings();
  if (!isConfigured(s)) throw new Error('还没有配置模型（API Key）');

  const state = quizGroupState(target.existing ?? '');
  const parts: ('AB' | 'CD')[] = state.ab ? ['CD'] : ['AB', 'CD'];
  let acc = (target.existing ?? '').trim();
  const warnings: string[] = [];

  const partErrors: string[] = [];
  for (const part of parts) {
    onNote?.(part === 'AB' ? '正在生成 A / B 组…' : '正在生成 C / D 组…');
    try {
    const msgs = quizMessages(
      corpus,
      target.scenario ?? '',
      target.qa ?? [],
      target.meta,
      target.readme,
      part,
    );
    const raw = await chat(s, msgs, {
      json: true, temperature: 0.35, maxTokens: 4000, signal,
    });
    let text = '';
    try {
      const obj = extractJSON(raw) as { questions?: string };
      text = obj?.questions ?? '';
    } catch (e) {
      partErrors.push(`${part} 组返回的不是合法 JSON：${(e as Error).message}`);
      break;
    }

    let v = validateQuestions(text, 2);
    if (v.errors.length > 0) {
      const fix: ChatMessage[] = repairMessages(corpus, msgs, raw, v.errors);
      const raw2 = await chat(s, fix, { json: true, temperature: 0.2, maxTokens: 4000, signal });
      try {
        const o2 = extractJSON(raw2) as { questions?: string };
        const t2 = o2?.questions ?? '';
        const v2 = validateQuestions(t2, 2);
        if (v2.errors.length < v.errors.length) {
          text = t2;
          v = v2;
        }
      } catch {
        /* 保留第一版 */
      }
    }
    warnings.push(...v.warnings);
    acc += (acc ? '\n\n' : '') + text.trim();
    } catch (e) {
      // 这一批失败：保留已经生成的部分，把错误带回去（用户可以只补缺的那一组）
      if ((e as Error).name === 'AbortError') break;
      partErrors.push(`${part} 组生成失败：${(e as Error).message}`);
      break;
    }
  }

  const state2 = quizGroupState(acc);
  const finalCheck = validateQuestions(acc, state2.complete ? 4 : 2);
  const errors = state2.complete ? finalCheck.errors : [...partErrors, ...finalCheck.errors];
  return {
    questions: acc,
    errors: errors.length ? errors : finalCheck.errors,
    warnings: [...new Set([...warnings, ...finalCheck.warnings])],
  };
}
