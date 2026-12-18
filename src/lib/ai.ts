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
  signal?: AbortSignal;
}

/** 去掉 ```json 围栏并抽取第一个 JSON 对象 */
export function extractJSON(text: string): unknown {
  let t = text.trim();
  const fence = t.match(/```(?:json)?\s*([\s\S]*?)```/);
  if (fence) t = fence[1].trim();
  const start = t.indexOf('{');
  const end = t.lastIndexOf('}');
  if (start === -1 || end === -1 || end < start) throw new Error('模型没有返回 JSON');
  const slice = t.slice(start, end + 1);
  try {
    return JSON.parse(slice);
  } catch {
    // 常见脏字符：尾逗号
    return JSON.parse(slice.replace(/,\s*([}\]])/g, '$1'));
  }
}

export async function chat(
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
    const content = json?.choices?.[0]?.message?.content ?? '';
    if (!content) throw new Error('模型返回空内容');
    return content;
  }

  // 流式：解析 SSE
  const reader = res.body!.getReader();
  const decoder = new TextDecoder();
  let buf = '';
  let full = '';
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
        const delta: string = j?.choices?.[0]?.delta?.content ?? '';
        if (delta) {
          full += delta;
          opts.onDelta(delta);
        }
      } catch {
        /* 忽略无法解析的行 */
      }
    }
  }
  if (!full) throw new Error('模型返回空内容');
  return full;
}
