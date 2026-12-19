export interface AISettings {
  /** OpenAI 兼容的 base url，例如 https://api.deepseek.com/v1 */
  baseUrl: string;
  apiKey: string;
  model: string;
}

export const DEFAULT_AI: AISettings = {
  baseUrl: 'https://api.deepseek.com/v1',
  apiKey: '',
  model: 'deepseek-chat',
};

export const PRESETS: { name: string; baseUrl: string; models: string[]; hint: string }[] = [
  {
    name: 'DeepSeek（默认）',
    baseUrl: 'https://api.deepseek.com/v1',
    models: ['deepseek-chat', 'deepseek-reasoner'],
    hint: '便宜、中文好；chat 够用',
  },
  {
    name: 'OpenAI',
    baseUrl: 'https://api.openai.com/v1',
    models: ['gpt-4o-mini', 'gpt-4o', 'gpt-4.1-mini'],
    hint: '贵一点，输出稳',
  },
  {
    name: '通义千问（DashScope）',
    baseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1',
    models: ['qwen-plus', 'qwen-max', 'qwen-turbo'],
    hint: '国内直连',
  },
  {
    name: '本地 / 自建（Ollama 等）',
    baseUrl: 'http://localhost:11434/v1',
    models: ['qwen2.5:14b', 'llama3.1:8b'],
    hint: '免 key（填 local 即可），质量看模型',
  },
];

const KEY = 'jbs:ai';

export function getAISettings(): AISettings {
  if (typeof localStorage === 'undefined') return { ...DEFAULT_AI };
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return { ...DEFAULT_AI };
    const v = JSON.parse(raw);
    return {
      baseUrl: (v.baseUrl || DEFAULT_AI.baseUrl).replace(/\/+$/, ''),
      apiKey: v.apiKey || '',
      model: v.model || DEFAULT_AI.model,
    };
  } catch {
    return { ...DEFAULT_AI };
  }
}

export function saveAISettings(s: AISettings): void {
  localStorage.setItem(
    KEY,
    JSON.stringify({ baseUrl: s.baseUrl.replace(/\/+$/, ''), apiKey: s.apiKey, model: s.model }),
  );
}

export function clearAISettings(): void {
  localStorage.removeItem(KEY);
}

export const isConfigured = (s: AISettings): boolean =>
  Boolean(s.apiKey && s.model && s.baseUrl);

/** 拉模型的可用列表（OpenAI 兼容 GET /models） */
export async function listModels(s: AISettings): Promise<string[]> {
  const res = await fetch(`${s.baseUrl.replace(/\/+$/, '')}/models`, {
    headers: { Authorization: `Bearer ${s.apiKey}` },
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}: ${(await res.text()).slice(0, 200)}`);
  const json = await res.json();
  const ids: string[] = (json?.data ?? [])
    .map((m: { id?: string }) => m.id)
    .filter((x: unknown): x is string => typeof x === 'string');
  return ids.sort();
}

export interface ChatMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

interface ChatOpts {
  temperature?: number;
  maxTokens?: number;
  /** 要 JSON 输出（response_format），失败会回退到「靠提示词约束 + 抽 JSON」 */
  json?: boolean;
  onDelta?: (text: string) => void;
  /** 重试前重置已累积的流（避免把两次输出拼在一起） */
  onReset?: () => void;
  /** 续写开始时回调（已累积内容） */
  onContinue?: (acc: string) => void;
  signal?: AbortSignal;
}

/** 字符串内部裸换行/制表符 → 转义 */
function escapeControlCharsInStrings(s: string): string {
  let out = '';
  let inStr = false;
  let esc = false;
  for (const ch of s) {
    if (inStr) {
      if (esc) { out += ch; esc = false; continue; }
      if (ch === '\\') { out += ch; esc = true; continue; }
      if (ch === '"') { inStr = false; out += ch; continue; }
      if (ch === '\n') { out += '\\n'; continue; }
      if (ch === '\r') { out += '\\r'; continue; }
      if (ch === '\t') { out += '\\t'; continue; }
      out += ch;
    } else {
      if (ch === '"') inStr = true;
      out += ch;
    }
  }
  return out;
}

/** 按大括号配平（字符串感知）截出第一个完整对象；未闭合则返回剩余部分（可能被截断） */
export function balancedObject(text: string): string | null {
  const start = text.indexOf('{');
  if (start === -1) return null;
  let depth = 0;
  let inStr = false;
  let esc = false;
  for (let i = start; i < text.length; i++) {
    const c = text[i];
    if (inStr) {
      if (esc) { esc = false; continue; }
      if (c === '\\') esc = true;
      else if (c === '"') inStr = false;
      continue;
    }
    if (c === '"') inStr = true;
    else if (c === '{' || c === '[') depth++;
    else if (c === '}' || c === ']') {
      depth--;
      if (depth === 0) return text.slice(start, i + 1);
    }
  }
  return text.slice(start);
}

/** 对「差一点就合法」的 JSON 做逐级修复（不改变结构，只补语法） */
export function repairJSON(src: string): string {
  let t = src;
  // 弯引号 → 直引号
  t = t.replace(/[\u201c\u201d]/g, '"').replace(/[\u2018\u2019]/g, "'");
  // 尾逗号
  t = t.replace(/,\s*([}\]])/g, '$1');
  // 字符串内裸换行
  t = escapeControlCharsInStrings(t);
  // 数组/对象之间缺逗号：} {   ] [   } "   ] "   } 123
  t = t.replace(/([}\]])\s*\n\s*([{\["])/g, '$1,\n$2');
  t = t.replace(/([}\]])\s*\n\s*(\d|-)/g, '$1,\n$2');
  // 对象里两个键之间缺逗号： "a": 1 \n "b": 2
  t = t.replace(/([^,{[\s])\s*\n\s*("(?:[^"\\]|\\.)*"\s*:)/g, '$1,\n$2');
  // 数组里两个字符串之间缺逗号： "a" "b"（同一行或换行）
  t = t.replace(/([[,]\s*"[^"\n]*")\s+("[^"\n]*")/g, '$1, $2');
  // 数字/布尔之间缺逗号：1 2 / true false
  t = t.replace(/([[,]\s*(?:-?\d+(?:\.\d+)?|true|false|null))\s+(-?\d|true|false|null|"|\{|\[)/g, '$1, $2');
  return t;
}

/** 从错误信息里抽出出错位置附近的片段，便于回喂/展示 */
export function errorContext(src: string, err: unknown): string {
  const msg = (err as Error)?.message ?? String(err);
  const m = msg.match(/position (\d+)/);
  if (!m) return '';
  const pos = Number(m[1]);
  const a = Math.max(0, pos - 90);
  const b = Math.min(src.length, pos + 90);
  return `${src.slice(a, pos)}⟪HERE⟫${src.slice(pos, b)}`;
}

/** 去掉 ```json 围栏、抽取第一个 JSON 对象；失败会做逐级语法修复后再试一次 */
export function extractJSON(text: string): unknown {
  let t = text.trim();
  const fence = t.match(/```(?:json)?\s*([\s\S]*?)```/);
  if (fence) t = fence[1].trim();

  const candidates: string[] = [];
  const bal = balancedObject(t);
  if (bal) candidates.push(bal);
  const s = t.indexOf('{');
  const e = t.lastIndexOf('}');
  if (s !== -1 && e > s) candidates.push(t.slice(s, e + 1));

  let lastErr: unknown = null;
  for (const c of candidates) {
    for (const attempt of [c, repairJSON(c)]) {
      try {
        return JSON.parse(attempt);
      } catch (err) {
        lastErr = err;
      }
    }
  }
  const ctx = candidates.length ? errorContext(repairJSON(candidates[0]), lastErr) : t.slice(0, 200);
  throw new Error(`模型返回的 JSON 无法解析：${(lastErr as Error)?.message ?? '未知'}\n${ctx}`);
}

/** 输出被截断（达到 max_tokens）；带上已经收到的部分，便于「续写」*/
class TruncatedError extends Error {
  constructor(public maxTokens: number, public partial = '') {
    super(`输出被截断（达到 max_tokens=${maxTokens}）`);
    this.name = 'TruncatedError';
  }
}

const CONTINUE_PROMPT = (acc: string) =>
  `你上面的输出在中途被截断了。请**紧接着断点继续输出剩余内容**：
- 不要重复已经输出的部分，不要重新开头，不要加任何解释或代码围栏；
- 直接从断点处的下一个字符开始写（如果断在 JSON 字符串中间，就接着把字符串写完）。`;

/** 单次调用的最大续写次数（每次都会带上已有内容继续） */
const MAX_CONTINUE = 3;

export async function chat(
  s: AISettings,
  messages: ChatMessage[],
  opts: ChatOpts = {},
): Promise<string> {
  let acc = '';
  let msgs = messages;
  let maxTokens = opts.maxTokens ?? 3000;

  for (let round = 0; round <= MAX_CONTINUE; round++) {
    try {
      const part = await chatOnce(s, msgs, { ...opts, maxTokens });
      acc += part;
      return acc;
    } catch (e) {
      if (!(e instanceof TruncatedError)) throw e;

      // 收集已经输出的部分
      acc += e.partial;
      if (round === MAX_CONTINUE) {
        throw new Error(
          `输出连续 ${MAX_CONTINUE + 1} 次被截断（每次上限 ${maxTokens}），已收到 ${acc.length} 字仍未结束。可以换一个输出上限更大的模型，或在 /settings 里换个模型重试。`,
        );
      }

      // 第 1 次截断：先尝试把 max_tokens 放大（模型上限允许的话）
      if (round === 0 && maxTokens < 8000) {
        maxTokens = Math.min(8000, Math.max(maxTokens * 2, 4000));
      }
      // 接着「续写」：把已有内容作为 assistant 消息，让模型从断点继续
      msgs = [
        ...messages,
        { role: 'assistant', content: acc },
        { role: 'user', content: CONTINUE_PROMPT(acc) },
      ];
      opts.onContinue?.(acc);
    }
  }
  /* istanbul ignore next */
  return acc;
}

async function chatOnce(
  s: AISettings,
  messages: ChatMessage[],
  opts: ChatOpts = {},
): Promise<string> {
  const body: Record<string, unknown> = {
    model: s.model,
    messages,
    temperature: opts.temperature ?? 0.3,
    max_tokens: opts.maxTokens ?? 3000,
    stream: Boolean(opts.onDelta),
  };
  if (opts.json) body.response_format = { type: 'json_object' };

  const res = await fetch(`${s.baseUrl.replace(/\/+$/, '')}/chat/completions`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${s.apiKey}`,
    },
    body: JSON.stringify(body),
    signal: opts.signal,
  });

  if (!res.ok) {
    const txt = await res.text().catch(() => '');
    throw new Error(`HTTP ${res.status}: ${txt.slice(0, 300)}`);
  }

  // 非流式
  if (!opts.onDelta) {
    const json = await res.json();
    const choice = json?.choices?.[0];
    const content = choice?.message?.content ?? '';
    if (!content) throw new Error('模型返回空内容');
    if (choice?.finish_reason === 'length') throw new TruncatedError(Number(body.max_tokens), content);
    return content;
  }

  // 流式：解析 SSE
  const reader = res.body!.getReader();
  const decoder = new TextDecoder();
  let buf = '';
  let full = '';
  let finish: string | null = null;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buf += decoder.decode(value, { stream: true });
    const lines = buf.split('\n');
    buf = lines.pop() ?? '';
    for (const line of lines) {
      const l = line.trim();
      if (!l.startsWith('data:')) continue;
      const payload = l.slice(5).trim();
      if (payload === '[DONE]') continue;
      try {
        const j = JSON.parse(payload);
        const ch = j?.choices?.[0];
        if (ch?.finish_reason) finish = ch.finish_reason;
        const delta: string = ch?.delta?.content ?? '';
        if (delta) {
          full += delta;
          opts.onDelta(delta);
        }
      } catch {
        /* 忽略无法解析的行 */
      }
    }
  }
  if (finish === 'length') throw new TruncatedError(Number(body.max_tokens), full);
  if (!full) {
    // 有些端点不支持「流式 + json_object」：回退成非流式再试一次
    const fallback = await chatOnce(s, messages, { ...opts, onDelta: undefined });
    opts.onDelta(fallback);
    return fallback;
  }
  return full;
}
