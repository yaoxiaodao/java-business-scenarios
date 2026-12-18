<script setup lang="ts">
import { computed, onMounted, reactive, ref, watch } from 'vue';
import { marked } from 'marked';
import {
  chat, extractJSON, getAISettings, isConfigured, type AISettings, type ChatMessage,
} from '../lib/ai';
import {
  clarifyMessages, generateMessages, repairMessages,
  type Corpus, type QARound,
} from '../lib/prompt';
import { validateCase, type GeneratedCase, type ValidationResult } from '../lib/validateCase';
import {
  copyText, download, getMyCases, saveMyCase, toQuestionsFile, toReadmeFile, type MyCase,
} from '../lib/myCases';
import {
  clearSession, loadSession, saveSession, sinceText, type AskSession,
} from '../lib/askSession';

const EXAMPLES = [
  '设计一个门店排队叫号系统',
  '停车场车位预约怎么设计',
  '电影院在线选座',
  '校医院的挂号系统',
  '商品评论区的敏感词过滤',
];

const stage = ref<'input' | 'clarify' | 'generating' | 'done'>('input');
const scenario = ref('');
const rounds = ref<QARound[]>([]);
const pending = ref<{
  understanding: string;
  type: string;
  layer: string;
  similar: { id: string; why: string }[];
  principles: string[];
  questions: { id: string; question: string; why: string; options: { label: string; desc: string }[] }[];
} | null>(null);

const picked = reactive<Record<string, string>>({});
const custom = reactive<Record<string, string>>({});
const busyStage = ref<'' | 'clarify' | 'generate'>('');
const busy = computed(() => busyStage.value !== '');
const err = ref('');
const streamText = ref('');
const result = ref<GeneratedCase | null>(null);
const validation = ref<ValidationResult | null>(null);
const repairNote = ref('');
const saved = ref<MyCase | null>(null);
const copied = ref(false);
const settings = ref<AISettings | null>(null);
const corpus = ref<Corpus | null>(null);
const elapsed = ref(0);
const received = computed(() => streamText.value.length);
let timer: number | undefined;
let tick = 0;
let t0 = 0;
let abortCtl: AbortController | null = null;

/** 上次请求是否被中断（页面刷新/关标签/后台被丢弃） */
const interrupted = ref<{ kind: 'clarify' | 'generate'; at: number; chars: number } | null>(null);

onMounted(async () => {
  settings.value = getAISettings();
  const res = await fetch('/corpus.json');
  corpus.value = await res.json();
  restore();
});

function restore() {
  const s = loadSession();
  if (!s) return;
  scenario.value = s.scenario ?? '';
  rounds.value = s.rounds ?? [];
  pending.value = s.pending ?? null;
  result.value = s.result ?? null;
  validation.value = s.validation ?? null;
  // 已自动存入的案例：从本地库里取回真实对象（模板会用到 meta.type 等字段）
  saved.value = s.savedLid ? (getMyCases().find((x) => x.lid === s.savedLid) ?? null) : null;
  if (s.running) {
    // 上次落盘时正在请求 → 说明中途断了（刷新/关页/被系统回收）
    interrupted.value = {
      kind: s.running,
      at: s.updatedAt,
      chars: (s.streamText ?? '').length,
    };
    streamText.value = s.streamText ?? '';
    // 请求已经不在跑了：不要停在「生成中」的假状态
    stage.value = s.pending ? 'clarify' : 'input';
  } else {
    stage.value = s.stage ?? 'input';
  }
}

function snapshot(): AskSession {
  return {
    stage: stage.value,
    scenario: scenario.value,
    rounds: rounds.value,
    pending: pending.value,
    result: result.value,
    validation: validation.value,
    streamText: streamText.value,
    running: busyStage.value === 'clarify' ? 'clarify' : busyStage.value === 'generate' ? 'generate' : null,
    savedLid: saved.value?.lid ?? null,
    updatedAt: Date.now(),
  };
}

/** 页面正在卸载时不再落盘：否则 fetch 被中断 → finally → endBusy 会把 running 覆盖成 null，
 *  下次打开就检测不到「上次中断了」 */
let unloading = false;
if (typeof window !== 'undefined') {
  window.addEventListener('pagehide', () => (unloading = true));
  window.addEventListener('beforeunload', () => (unloading = true));
}

function persist() {
  if (unloading) return;
  saveSession(snapshot());
}

if (typeof document !== 'undefined') {
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && busyStage.value) {
      elapsed.value = Math.round((performance.now() - t0) / 1000);
      persist();
    }
  });
}
// 注意：不要在 unmount/beforeunload 时 persist —— 那时 busyStage 已经是空，
// 会把「正在请求」的标记覆盖成 null，导致下次打开检测不到中断。
// 输入框内容也要防丢失
watch(scenario, () => persist());

const ready = computed(() => Boolean(settings.value && isConfigured(settings.value)));
const roundNo = computed(() => Math.floor(rounds.value.length / 3) + 1);
const st = computed(() => settings.value ?? getAISettings());

function beginBusy(kind: 'clarify' | 'generate') {
  busyStage.value = kind;
  streamText.value = '';
  elapsed.value = 0;
  t0 = performance.now();
  abortCtl = new AbortController();
  if (timer) window.clearInterval(timer);
  timer = window.setInterval(() => {
    elapsed.value = Math.round((performance.now() - t0) / 1000);
    tick = (tick + 1) % 6;
    if (tick === 0) persist(); // 每 ~1.5s 落盘一次（含流式文本）
  }, 250);
  persist();
}

function endBusy() {
  busyStage.value = '';
  if (timer) window.clearInterval(timer);
  timer = undefined;
  abortCtl = null;
  persist();
}

function cancel() {
  abortCtl?.abort();
  endBusy();
  err.value = '已取消。';
}

const stageLabel = computed(() =>
  busyStage.value === 'generate'
    ? '正在生成完整案例包（S1–S5 + 16 题 + 答案）…'
    : '正在拆解场景、准备问题…',
);

function resetAll() {
  endBusy();
  stage.value = 'input';
  pending.value = null;
  rounds.value = [];
  Object.keys(picked).forEach((k) => delete picked[k]);
  Object.keys(custom).forEach((k) => delete custom[k]);
  result.value = null;
  validation.value = null;
  repairNote.value = '';
  streamText.value = '';
  err.value = '';
  saved.value = null;
  interrupted.value = null;
  clearSession();
  persist();
}

function pickExample(e: string) {
  scenario.value = e;
}

/* ---------------- 第 1 步：拆解 + 提问 ---------------- */
async function start() {
  if (!scenario.value.trim()) {
    err.value = '先写一句场景描述';
    return;
  }
  if (!ready.value) {
    err.value = '还没有配置模型（API Key）。去 /settings 填一下。';
    return;
  }
  err.value = '';
  rounds.value = [];
  await clarify();
}

async function clarify() {
  beginBusy('clarify');
  err.value = '';
  try {
    const msgs = clarifyMessages(corpus.value!, scenario.value.trim(), rounds.value);
    const raw = await chat(st.value, msgs, {
      json: true,
      temperature: 0.2,
      maxTokens: 1500,
      signal: abortCtl?.signal,
      onDelta: (d) => (streamText.value += d),
    });
    let obj: typeof pending.value & { done?: boolean };
    try {
      obj = extractJSON(raw) as typeof obj;
    } catch (e) {
      // 解析失败：把错误和上下文回喂一次，让模型修 JSON
      streamText.value = '';
      const fix = [
        ...msgs,
        { role: 'assistant' as const, content: raw.slice(0, 4000) },
        {
          role: 'user' as const,
          content: `你上一次的输出不是合法 JSON（${(e as Error).message.split('\n')[0]}）。请**重新只输出合法 JSON**，不要注释、不要多余逗号，所有字符串内的换行用 \\n 转义。`,
        },
      ];
      const raw2 = await chat(st.value, fix, {
        json: true,
        temperature: 0.1,
        maxTokens: 1500,
        signal: abortCtl?.signal,
        onDelta: (d) => (streamText.value += d),
      });
      obj = extractJSON(raw2) as typeof obj;
    }

    pending.value = {
      understanding: obj?.understanding ?? '',
      type: obj?.type ?? 'design',
      layer: obj?.layer ?? 'overview',
      similar: obj?.similar ?? [],
      principles: obj?.principles ?? [],
      questions: obj?.questions ?? [],
    };

    persist();
    if (obj?.done && (obj.questions ?? []).length === 0) {
      endBusy();
      stage.value = 'generating';
      await generate();
      return;
    }
    stage.value = 'clarify';
  } catch (e) {
    if ((e as Error).name === 'AbortError') return;
    err.value = (e as Error).message;
  } finally {
    endBusy();
  }
}

/* ---------------- 第 2 步：收答案，继续问 / 开始生成 ---------------- */
async function submitAnswers() {
  const qs = pending.value?.questions ?? [];
  for (const q of qs) {
    const p = picked[q.id];
    const c = (custom[q.id] ?? '').trim();
    if (p === '__custom__' && !c) {
      err.value = '「' + q.question + '」请填一下自定义内容';
      return;
    }
    if (!p && !c) {
      err.value = '每一题都要选一个（或自己写）';
      return;
    }
    const chosen = p && p !== '__custom__' ? q.options.find((o) => o.label === p) : null;
    const answer = chosen ? `${chosen.label} —— ${chosen.desc}` : c;
    rounds.value.push({ question: q.question, answer });
  }
  await clarify();
}

/* ---------------- 第 3 步：生成案例包 ---------------- */
async function generate() {
  if (!corpus.value) return;
  stage.value = 'generating';
  err.value = '';
  result.value = null;
  validation.value = null;
  repairNote.value = '';
  beginBusy('generate');
  const msgs: ChatMessage[] = generateMessages(corpus.value, scenario.value.trim(), rounds.value);
  try {
    const raw = await chat(st.value, msgs, {
      json: true,
      temperature: 0.35,
      maxTokens: 8000,
      signal: abortCtl?.signal,
      onDelta: (d) => (streamText.value += d),
    });
    await acceptJSON(raw, msgs);
  } catch (e) {
    if ((e as Error).name === 'AbortError') return;
    err.value = `生成中断：${(e as Error).message}`;
    // 让用户能「重试这一步」，而不是看着任务凭空消失
    interrupted.value = { kind: 'generate', at: Date.now(), chars: streamText.value.length };
    stage.value = 'clarify';
  } finally {
    endBusy();
  }
}

async function acceptJSON(raw: string, msgs: ChatMessage[]) {
  const c = corpus.value!;
  const knownP = c.principles.map((p) => p.id);
  const knownC = c.cases.map((x) => x.id);

  let data: GeneratedCase;
  try {
    data = extractJSON(raw) as GeneratedCase;
  } catch (e) {
    err.value = '模型返回的不是合法 JSON：' + (e as Error).message;
    return;
  }
  let v = validateCase(data, knownP, knownC);

  // 一次自动修复机会（把错误清单回喂）
  if (v.errors.length > 0) {
    repairNote.value = `首次校验未通过（${v.errors.length} 项），已把错误清单回喂给模型重试…`;
    const fix = repairMessages(c, msgs, raw, v.errors);
    const raw2 = await chat(st.value, fix, { json: true, temperature: 0.2, maxTokens: 8000, signal: abortCtl?.signal });
    try {
      const data2 = extractJSON(raw2) as GeneratedCase;
      const v2 = validateCase(data2, knownP, knownC);
      if (v2.errors.length < v.errors.length) {
        data = data2;
        v = v2;
      }
    } catch {
      /* 保留第一版 */
    }
    repairNote.value =
      v.errors.length === 0 ? '重试通过 ✓' : `重试后仍有 ${v.errors.length} 项错误（见下）`;
  }

  result.value = data;
  validation.value = v;
  stage.value = 'done';
  interrupted.value = null;
  // 生成成功就自动存进「我的案例」——不用再点一次，避免关页面丢结果
  if (!saved.value) save();
  persist();
}

/* ---------------- 第 4 步：存 / 导出 ---------------- */

function save() {
  if (!result.value) return;
  if (saved.value?.lid) return;
  const existing = JSON.parse(localStorage.getItem('jbs:myCases') || '[]');
  const maxOrder = existing.reduce((m: number, x: { order?: number }) => Math.max(m, x.order ?? 0), 71);
  const mc: MyCase = {
    ...result.value,
    lid: String(Date.now()),
    scenario: scenario.value.trim(),
    qa: rounds.value.slice(),
    createdAt: Date.now(),
    order: maxOrder + 1,
  };
  saveMyCase(mc);
  saved.value = mc;
  persist();
}

async function retryInterrupted() {
  const it = interrupted.value;
  if (!it) return;
  interrupted.value = null;
  err.value = '';
  if (it.kind === 'generate') {
    await generate();
  } else {
    await clarify();
  }
}

function dismissInterrupted() {
  interrupted.value = null;
  streamText.value = '';
  if (stage.value === 'generating') stage.value = rounds.value.length ? 'clarify' : 'input';
  err.value = '上次中断的任务已丢弃。';
  persist();
}

function exportReadme() {
  if (!saved.value) save();
  const mc = saved.value ?? null;
  if (!mc) return;
  download(`${String(mc.order).padStart(3, '0')}-${mc.meta.slug}.README.md`, toReadmeFile(mc));
}

function exportQuestions() {
  if (!saved.value) save();
  const mc = saved.value ?? null;
  if (!mc) return;
  download(`${String(mc.order).padStart(3, '0')}-${mc.meta.slug}.questions.md`, toQuestionsFile(mc));
}

async function copyJson() {
  if (!result.value) return;
  copied.value = await copyText(JSON.stringify(result.value, null, 2));
  setTimeout(() => (copied.value = false), 1500);
}

const rendered = computed(() => {
  if (!result.value) return '';
  const body = result.value.readme ?? '';
  return marked.parse(body, { async: false }) as string;
});
const renderedQ = computed(() => {
  if (!result.value) return '';
  return marked.parse(result.value.questions ?? '', { async: false }) as string;
});
</script>

<template>
  <div class="ask">
    <!-- 未配置 key -->
    <div v-if="settings && !ready" class="needkey">
      <b>还没有配置模型</b>
      <p class="small muted">
        网站是静态的，AI 调用走你自己的 Key（存在浏览器本地）。去
        <a href="/settings">/settings</a> 填一下，默认是 DeepSeek。
      </p>
      <a class="btn" href="/settings">去配置模型</a>
    </div>

    <template v-else>
      <p class="kicker">AI 拆解 · 未收录的场景</p>
      <h1>说一个你没见过的场景</h1>
      <p class="lede">
        我会先按站内方法论<strong>拆解你这句话</strong>，再问你几个<strong>能改变方案走向</strong>的问题（每个都有备选，点一下就行）。
        信息够了就直接生成一篇完整案例（S1–S5 + 16 题 + 答案），并跑一遍站内校验。
      </p>

      <!-- 上次中断 -->
      <div v-if="interrupted" class="banner">
        <b>上次的任务中断了</b>
        <span class="small muted">
          {{ interrupted.kind === 'generate' ? '正在生成案例包' : '正在拆解场景' }} ·
          {{ sinceText(interrupted.at) }} · 已收到 {{ interrupted.chars }} 字
        </span>
        <span class="small muted">
          （页面刷新、关标签、切到别的页面被系统回收都会中断——进度已存在本机）
        </span>
        <div class="row" style="margin-top: 8px">
          <button class="btn sm" @click="retryInterrupted">重试这一步</button>
          <button class="btn ghost sm" @click="dismissInterrupted">丢弃</button>
        </div>
        <pre v-if="interrupted.chars" class="stream" style="margin-top: 10px">{{ streamText.slice(-800) }}</pre>
      </div>

      <!-- 输入 -->
      <section v-if="stage === 'input' && !busy" class="card">
        <textarea
          v-model="scenario"
          rows="3"
          placeholder="例：设计一个门店排队叫号系统（顾客取号、大屏叫号、过号可重新叫）"
          @keydown.meta.enter="start"
        />
        <div class="chips">
          <button v-for="e in EXAMPLES" :key="e" class="chip" @click="pickExample(e)">{{ e }}</button>
        </div>
        <div class="row">
          <button class="btn" :disabled="busy" @click="start">
            {{ busy ? '拆解中…' : '开始拆解' }}
          </button>
          <span class="small muted">模型：{{ st.model }} · 约 1–2 分钱/次</span>
        </div>
      </section>

      <!-- 澄清 -->
      <section v-if="stage === 'clarify' && pending && pending.questions.length > 0 && !busy" class="card">
        <p class="kicker">第 {{ roundNo }} 轮确认</p>

        <p class="understand">{{ pending.understanding }}</p>

        <div class="meta-line">
          <span class="tag">{{ pending.type }}</span>
          <span class="tag">{{ pending.layer }}</span>
          <span v-if="pending.similar.length" class="small muted">
            类似：
            <a
              v-for="s in pending.similar"
              :key="s.id"
              :href="`/cases/${corpus?.cases.find((c) => c.id === s.id)?.slug ?? ''}`"
            >{{ s.id }}</a>
          </span>
        </div>

        <div class="qs">
          <div v-for="(q, i) in pending.questions" :key="q.id" class="q">
            <p class="qtx"><b>Q{{ i + 1 }}</b> {{ q.question }}</p>
            <p v-if="q.why" class="why">{{ q.why }}</p>
            <div class="opts">
              <label
                v-for="(o, oi) in q.options"
                :key="o.label"
                class="opt"
                :class="{ on: picked[q.id] === o.label, rec: oi === 0 }"
              >
                <input type="radio" :name="q.id" :value="o.label" v-model="picked[q.id]" />
                <span class="ol">{{ o.label }}</span>
                <span v-if="o.desc" class="od">{{ o.desc }}</span>
                <span v-if="oi === 0" class="recbadge">推荐</span>
              </label>
              <label class="opt custom" :class="{ on: picked[q.id] === '__custom__' }">
                <input type="radio" :name="q.id" value="__custom__" v-model="picked[q.id]" />
                <span class="ol">自己写</span>
                <input
                  class="cin"
                  :disabled="picked[q.id] !== '__custom__'"
                  v-model="custom[q.id]"
                  placeholder="补充你的实际情况…"
                />
              </label>
            </div>
          </div>
        </div>

        <div class="row">
          <button class="btn" :disabled="busy" @click="submitAnswers">
            {{ busy ? '继续分析…' : '提交，继续' }}
          </button>
          <button class="btn ghost" :disabled="busy" @click="resetAll">换个场景</button>
          <span class="small muted">已确认 {{ rounds.length }} 条 · 最多 3 轮</span>
        </div>
      </section>

      <!-- 进行中（拆解 / 生成 统一进度卡） -->
      <section v-if="busy" class="card working">
        <div class="row">
          <span class="spinner" aria-hidden="true" />
          <b class="wlabel">{{ stageLabel }}</b>
          <span class="small muted" style="margin-left: auto">已用 {{ elapsed }}s</span>
        </div>
        <div class="progress"><span /></div>
        <div class="wmeta">
          <span>已收到 {{ received }} 字</span>
          <span v-if="busyStage === 'clarify'">· 通常是 5–20 秒</span>
          <span v-else>· 通常 30–90 秒，别刷新</span>
          <button class="btn ghost sm" style="margin-left: auto" @click="cancel">取消</button>
        </div>
        <pre v-if="received > 0" class="stream">{{ streamText.slice(-3000) }}</pre>
        <p v-else class="small muted" style="margin: 10px 0 0">
          正在把语料（33 条原理 + 方法论）发给模型，等第一段返回…
        </p>
      </section>

      <!-- 完成 -->
      <section v-if="stage === 'done' && result" class="card done">
        <div class="row">
          <span class="kicker" style="margin: 0">生成完成</span>
          <span class="small muted" style="margin-left: auto">用时 {{ elapsed }}s</span>
        </div>
        <h2>{{ result.meta.title }}</h2>
        <p class="angle">{{ result.meta.angle }}</p>
        <div class="meta-line">
          <span class="tag">{{ result.meta.type }}</span>
          <span class="tag">{{ result.meta.layer }}</span>
          <span class="tag">{{ result.meta.slug }}</span>
          <span v-for="p in result.meta.principles" :key="p" class="tag pr">{{ p }}</span>
        </div>

        <div v-if="repairNote" class="repair">{{ repairNote }}</div>

        <div v-if="validation" class="checks">
          <p v-if="validation.errors.length" class="chk-title bad">✗ 校验未通过（{{ validation.errors.length }} 项）</p>
          <ul v-if="validation.errors.length" class="errlist">
            <li v-for="e in validation.errors" :key="e">{{ e }}</li>
          </ul>
          <template v-else>
            <p class="chk-title ok">
              ✓ 通过站内校验：{{ validation.stats.sections.length }} 个章节 ·
              {{ validation.stats.questions }} 题 · {{ validation.stats.answers }} 条答案
            </p>
          </template>
          <ul v-if="validation.warnings.length" class="warnlist">
            <li v-for="w in validation.warnings" :key="w">⚠ {{ w }}</li>
          </ul>
        </div>

        <details class="preview" open>
          <summary>案例正文（README.md）</summary>
          <div class="md" v-html="rendered" />
        </details>
        <details class="preview">
          <summary>追问链与答案（questions.md）</summary>
          <div class="md" v-html="renderedQ" />
        </details>

        <div class="row actions">
          <button class="btn" @click="save">{{ saved ? '已存入「我的案例」✓' : '存入我的案例' }}</button>
          <a v-if="saved" class="btn ghost" href="/my-cases">去我的案例（可自测）→</a>
          <button class="btn ghost" @click="exportReadme">导出 README.md</button>
          <button class="btn ghost" @click="exportQuestions">导出 questions.md</button>
          <button class="btn ghost" @click="copyJson">{{ copied ? '已复制 JSON ✓' : '复制 JSON' }}</button>
          <button class="btn danger" @click="resetAll">再拆一个</button>
        </div>
        <p v-if="saved" class="small muted" style="margin-top: 10px">
          已存为编号 {{ String(saved.order).padStart(3, '0') }}。想进正式案例库：
          导出两个文件 → 放到 <code>01-cases/{{ saved.meta.type }}/{{ String(saved.order).padStart(3, '0') }}-{{ saved.meta.slug }}/</code>
          → 跑 <code>npm run verify</code>。
        </p>
      </section>

      <p v-if="err" class="err">{{ err }}</p>
    </template>
  </div>
</template>

<style scoped>
.ask { max-width: 900px; }
.kicker { font-family: var(--mono); font-size: 11.5px; letter-spacing: .16em; text-transform: uppercase; color: var(--accent); margin: 0 0 8px; }
h1 { margin: 0 0 8px; }
.lede { color: var(--ink-2); max-width: 64ch; }

.needkey { background: var(--warn-soft); border: 1px solid #e6d4a8; border-radius: 12px; padding: 18px 20px; max-width: 640px; }
.needkey b { font-size: 15px; }
.needkey p { margin: 6px 0 12px; }

textarea {
  width: 100%; font: inherit; font-size: 15px; line-height: 1.6; padding: 12px 14px;
  border: 1px solid var(--line-2); border-radius: 10px; background: #fff; color: var(--ink);
  resize: vertical;
}
textarea:focus { outline: none; border-color: var(--accent); }
.chips { display: flex; flex-wrap: wrap; gap: 6px; margin: 12px 0 14px; }
.chip {
  font: inherit; font-size: 12.5px; cursor: pointer; padding: 4px 10px; border-radius: 999px;
  border: 1px solid var(--line); background: var(--paper-2); color: var(--ink-2);
}
.chip:hover { border-color: var(--accent); color: var(--accent); }

.card { background: #fff; border: 1px solid var(--line); border-radius: 14px; padding: 22px 24px; }
.row { display: flex; gap: 10px; align-items: center; flex-wrap: wrap; }

.understand { font-family: var(--serif); font-size: 19px; line-height: 1.6; margin: 4px 0 12px; }
.meta-line { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; margin-bottom: 14px; }
.tag {
  font-family: var(--mono); font-size: 11.5px; padding: 2px 8px; border-radius: 6px;
  background: var(--paper-2); border: 1px solid var(--line); color: var(--ink-2);
}
.tag.pr { background: var(--accent-soft); border-color: #eccdbd; color: var(--accent); }

.qs { display: flex; flex-direction: column; gap: 16px; margin: 6px 0 18px; }
.q { border: 1px solid var(--line); border-radius: 11px; padding: 14px 16px; background: var(--paper); }
.qtx { margin: 0 0 4px; font-size: 15px; }
.qtx b { font-family: var(--mono); color: var(--accent); margin-right: 4px; }
.why { margin: 0 0 10px; font-size: 12.5px; color: var(--ink-3); }
.opts { display: flex; flex-direction: column; gap: 6px; }
.opt {
  display: flex; align-items: baseline; gap: 8px; cursor: pointer;
  border: 1px solid var(--line); border-radius: 9px; padding: 8px 11px; background: #fff;
  font-size: 13.5px;
}
.opt:hover { border-color: var(--line-2); }
.opt.on { border-color: var(--accent); background: var(--accent-soft); }
.opt input[type='radio'] { accent-color: var(--accent); }
.ol { font-weight: 600; }
.od { color: var(--ink-3); font-size: 12.5px; }
.recbadge {
  font-family: var(--mono); font-size: 10px; padding: 1px 6px; border-radius: 999px;
  background: var(--good-soft); color: var(--good); margin-left: auto;
}
.cin {
  flex: 1; font: inherit; font-size: 13px; padding: 4px 8px; border-radius: 6px;
  border: 1px solid var(--line-2); background: #fff; color: var(--ink);
}
.cin:disabled { opacity: .45; }

.banner {
  background: var(--warn-soft); border: 1px solid #e6d4a8; border-radius: 12px;
  padding: 14px 18px; margin-bottom: 16px; display: flex; flex-direction: column; gap: 4px;
}
.banner b { font-size: 14px; }
.working .wlabel { font-size: 14.5px; }
.wmeta { display: flex; gap: 8px; align-items: center; font-size: 12.5px; color: var(--ink-3); flex-wrap: wrap; margin: 8px 0 10px; }
.spinner {
  width: 14px; height: 14px; border-radius: 50%; flex: 0 0 auto;
  border: 2px solid var(--line-2); border-top-color: var(--accent);
  animation: spin .8s linear infinite;
}
@keyframes spin { to { transform: rotate(360deg); } }

.progress { height: 3px; background: var(--paper-3); border-radius: 2px; overflow: hidden; margin: 12px 0; }
.progress span { display: block; width: 30%; height: 100%; background: var(--accent); animation: slide 1.2s infinite; }
@keyframes slide { from { margin-left: -30%; } to { margin-left: 100%; } }
.stream {
  max-height: 260px; overflow: auto; background: #221c15; color: #f2ead9; padding: 12px 14px;
  border-radius: 10px; font-size: 12px; line-height: 1.6; white-space: pre-wrap; word-break: break-word;
}

.done h2 { margin: 8px 0 6px; }
.angle { color: var(--ink-2); margin: 0 0 12px; }
.repair { font-size: 13px; color: var(--warn); margin-bottom: 10px; }
.checks { border-radius: 10px; padding: 12px 15px; background: var(--paper-2); margin-bottom: 14px; }
.chk-title { margin: 0; font-size: 13.5px; font-weight: 600; }
.chk-title.ok { color: var(--good); }
.chk-title.bad { color: var(--accent); }
.errlist, .warnlist { margin: 8px 0 0; padding-left: 18px; font-size: 12.5px; }
.errlist { color: var(--accent); }
.warnlist { color: var(--warn); }

.preview { margin: 10px 0; border: 1px solid var(--line); border-radius: 11px; overflow: hidden; }
.preview > summary {
  cursor: pointer; padding: 11px 15px; font-size: 13.5px; font-weight: 600;
  background: var(--paper-2); color: var(--ink); list-style: none;
}
.preview > summary::-webkit-details-marker { display: none; }
.preview > summary::before { content: '▸ '; color: var(--accent); }
.preview[open] > summary::before { content: '▾ '; }
.md { padding: 4px 18px 16px; max-height: 620px; overflow: auto; }
.md :deep(h1) { font-size: 22px; }
.md :deep(h2) { font-size: 18px; margin: 22px 0 8px; padding-left: 10px; border-left: 3px solid var(--accent); }
.md :deep(h3) { font-size: 15.5px; }
.md :deep(table) { border-collapse: collapse; width: 100%; font-size: 13.5px; margin: 12px 0; }
.md :deep(th), .md :deep(td) { border: 1px solid var(--line); padding: 6px 9px; }
.md :deep(th) { background: var(--paper-2); }
.md :deep(blockquote) { margin: 12px 0; padding: 10px 14px; background: var(--accent-soft); border-left: 3px solid var(--accent); border-radius: 0 8px 8px 0; }
.md :deep(code) { font-family: var(--mono); font-size: .88em; background: var(--paper-3); padding: 1px 5px; border-radius: 4px; }
.md :deep(pre) { background: #221c15; color: #f2ead9; padding: 12px 14px; border-radius: 9px; overflow-x: auto; }
.md :deep(pre code) { background: none; padding: 0; color: inherit; }
.md :deep(details) { border: 1px solid var(--line-2); border-radius: 9px; padding: 8px 12px; margin: 10px 0; background: #fff; }
.md :deep(summary) { cursor: pointer; color: var(--accent); font-weight: 600; font-size: 13.5px; }

.actions { margin-top: 14px; }
.err { color: var(--accent); font-size: 13.5px; margin-top: 12px; }
</style>
