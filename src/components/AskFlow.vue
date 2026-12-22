<script setup lang="ts">
import { u } from '../lib/paths';
import { computed, onMounted, reactive, ref, watch } from 'vue';
import { marked } from 'marked';
import DOMPurify from 'dompurify';
import {
  chat, extractJSON, getAISettings, isConfigured, type AISettings, type ChatMessage,
} from '../lib/ai';
import {
  clarifyMessages, quizMessages, readmeMessages, repairMessages,
  type Corpus, type QARound,
} from '../lib/prompt';
import {
  validateQuestions, validateReadme,
  type GeneratedMeta, type ValidationResult,
} from '../lib/validateCase';
import {
  copyText, download, getMyCases, saveMyCase, toQuestionsFile, toReadmeFile, updateMyCase, type MyCase,
} from '../lib/myCases';
import { clearSession, loadSession, saveSession, sinceText, type AskSession } from '../lib/askSession';

const EXAMPLES = [
  '设计一个门店排队叫号系统',
  '停车场车位预约怎么设计',
  '电影院在线选座',
  '校医院的挂号系统',
  '商品评论区的敏感词过滤',
];

type Stage = 'input' | 'clarify' | 'readme' | 'done';

const stage = ref<Stage>('input');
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

const busyStage = ref<'' | 'clarify' | 'readme' | 'quiz'>('');
const busyNote = ref('');
const busy = computed(() => busyStage.value !== '');

const meta = ref<GeneratedMeta | null>(null);
const readme = ref('');
const questions = ref('');
const readmeCheck = ref<ValidationResult | null>(null);
const quizCheck = ref<ValidationResult | null>(null);

const err = ref('');
const streamText = ref('');
const repairNote = ref('');
const saved = ref<{ lid: string; order: number; type: string; slug: string } | null>(null);
const copied = ref(false);
const editing = ref<null | 'readme' | 'questions'>(null);
const draft = ref('');
const editErr = ref('');
const settings = ref<AISettings | null>(null);
const corpus = ref<Corpus | null>(null);
const elapsed = ref(0);
const interrupted = ref<{ kind: 'clarify' | 'readme' | 'quiz'; at: number; chars: number } | null>(null);

let timer: number | undefined;
let tick = 0;
let t0 = 0;
let abortCtl: AbortController | null = null;
let unloading = false;

const received = computed(() => streamText.value.length);
const ready = computed(() => Boolean(settings.value && isConfigured(settings.value)));
const roundNo = computed(() => Math.floor(rounds.value.length / 3) + 1);
const st = computed(() => settings.value ?? getAISettings());
const quizDone = computed(() => Boolean(questions.value.trim()));
const quizCount = computed(() =>
  quizDone.value
    ? (questions.value.match(/^\d+\.\s+/gm) ?? []).length
    : 0,
);

/* ---------------- 生命周期 ---------------- */

onMounted(async () => {
  settings.value = getAISettings();
  corpus.value = await loadCorpus();
  restore();
});

/** 语料 20KB：会话内缓存一次，避免每次进 /ask 都重拉 */
async function loadCorpus(): Promise<Corpus> {
  const KEY = 'jbs:corpus:v1';
  try {
    const hit = sessionStorage.getItem(KEY);
    if (hit) return JSON.parse(hit) as Corpus;
  } catch { /* ignore */ }
  const res = await fetch(u('/corpus.json'));
  const data = (await res.json()) as Corpus;
  try { sessionStorage.setItem(KEY, JSON.stringify(data)); } catch { /* ignore */ }
  return data;
}

if (typeof window !== 'undefined') {
  window.addEventListener('pagehide', () => (unloading = true));
  window.addEventListener('beforeunload', () => (unloading = true));
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && busyStage.value) {
      elapsed.value = Math.round((performance.now() - t0) / 1000);
      persist();
    }
  });
}

function restore() {
  const s = loadSession() as (AskSession & {
    /** 旧版会话格式（重构成三步之前） */
    result?: { meta?: GeneratedMeta; readme?: string; questions?: string };
    validation?: ValidationResult;
    savedLid?: string;
  }) | null;
  if (!s) return;

  scenario.value = s.scenario ?? '';
  rounds.value = s.rounds ?? [];
  pending.value = s.pending ?? null;

  // 旧版会话迁移：result.{meta,readme,questions} / validation / savedLid
  const legacy = s.result;
  meta.value = s.meta ?? legacy?.meta ?? null;
  readme.value = s.readme ?? legacy?.readme ?? '';
  questions.value = s.questions ?? legacy?.questions ?? '';
  readmeCheck.value = s.readmeCheck ?? s.validation ?? null;
  quizCheck.value = s.quizCheck ?? null;

  saved.value =
    s.saved ??
    (s.savedLid
      ? (() => {
          const hit = getMyCases().find((x) => x.lid === s.savedLid);
          return hit
            ? { lid: hit.lid, order: hit.order, type: hit.meta.type, slug: hit.meta.slug }
            : null;
        })()
      : null);

  if (s.running) {
    interrupted.value = { kind: s.running, at: s.updatedAt, chars: (s.streamText ?? '').length };
    streamText.value = s.streamText ?? '';
  }

  // 兜底：stage 和实际数据不匹配（旧版本遗留 / 半途落盘）→ 回落到能渲染的那一步
  stage.value = resolveStage((s.stage as Stage) ?? 'input');
}

/** 保证 stage 一定对应「有内容可渲染」的界面，避免出现空白页（什么都看不到、也没输入框） */
function resolveStage(want: Stage): Stage {
  const hasClarify = Boolean(pending.value?.questions?.length);
  const hasReadme = Boolean(meta.value && readme.value);

  if (busyStage.value) return want; // 进行中由进度卡接管
  if (want === 'clarify') return hasClarify ? 'clarify' : hasReadme ? 'readme' : 'input';
  if (want === 'readme') return hasReadme ? 'readme' : hasClarify ? 'clarify' : 'input';
  if (want === 'done') return hasReadme ? 'done' : hasClarify ? 'clarify' : 'input';
  return 'input';
}

function snapshot(): AskSession {
  return {
    stage: stage.value,
    scenario: scenario.value,
    rounds: rounds.value,
    pending: pending.value,
    meta: meta.value,
    readme: readme.value,
    questions: questions.value,
    readmeCheck: readmeCheck.value,
    quizCheck: quizCheck.value,
    streamText: streamText.value,
    running: busyStage.value || null,
    saved: saved.value,
    updatedAt: Date.now(),
  };
}

function persist() {
  if (unloading) return;
  saveSession(snapshot());
}
watch(scenario, () => persist());

/* ---------------- 忙碌态 / 计时 ---------------- */

function beginBusy(kind: 'clarify' | 'readme' | 'quiz', note = '') {
  busyStage.value = kind;
  busyNote.value = note;
  streamText.value = '';
  elapsed.value = 0;
  t0 = performance.now();
  abortCtl = new AbortController();
  if (timer) window.clearInterval(timer);
  timer = window.setInterval(() => {
    elapsed.value = Math.round((performance.now() - t0) / 1000);
    tick = (tick + 1) % 6;
    if (tick === 0) persist();
  }, 250);
  persist();
}

function endBusy() {
  busyStage.value = '';
  busyNote.value = '';
  if (timer) window.clearInterval(timer);
  timer = undefined;
  abortCtl = null;
  // 失败/中断后可能停在「没有内容可渲染」的 stage：回落到能渲染的那一步（避免空白页）
  stage.value = resolveStage(stage.value);
  persist();
}

function cancel() {
  abortCtl?.abort();
  endBusy();
  err.value = '已取消。';
}

const stageLabel = computed(() => {
  if (busyStage.value === 'clarify') return '正在拆解场景、准备问题…';
  if (busyStage.value === 'readme') return '正在生成案例正文（S1–S5）…';
  return busyNote.value || '正在生成自测题…';
});

/* ---------------- 重置 ---------------- */

function resetAll() {
  endBusy();
  stage.value = 'input';
  pending.value = null;
  rounds.value = [];
  Object.keys(picked).forEach((k) => delete picked[k]);
  Object.keys(custom).forEach((k) => delete custom[k]);
  meta.value = null;
  readme.value = '';
  questions.value = '';
  readmeCheck.value = null;
  quizCheck.value = null;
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
      json: true, temperature: 0.2, maxTokens: 2500,
      signal: abortCtl?.signal,
      onDelta: (d) => (streamText.value += d),
      onReset: () => (streamText.value = ''),
      onContinue: (acc) => (streamText.value = acc),
    });

    let obj: typeof pending.value & { done?: boolean };
    try {
      obj = extractJSON(raw) as typeof obj;
    } catch (e) {
      streamText.value = '';
      const fix: ChatMessage[] = [
        ...msgs,
        { role: 'assistant', content: raw.slice(0, 4000) },
        {
          role: 'user',
          content: `你上一次的输出不是合法 JSON（${(e as Error).message.split('\n')[0]}）。请**重新只输出合法 JSON**，不要注释、不要多余逗号，所有字符串内的换行用 \\n 转义。`,
        },
      ];
      const raw2 = await chat(st.value, fix, {
        json: true, temperature: 0.1, maxTokens: 2500,
        signal: abortCtl?.signal,
        onDelta: (d) => (streamText.value += d),
        onReset: () => (streamText.value = ''),
        onContinue: (acc) => (streamText.value = acc),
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
      await genReadme();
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

/* ---------------- 第 2 步：生成正文 ---------------- */

async function genReadme() {
  if (!corpus.value) return;
  const c = corpus.value;
  stage.value = 'readme';
  err.value = '';
  repairNote.value = '';
  readmeCheck.value = null;
  quizCheck.value = null;
  questions.value = '';
  meta.value = null;
  readme.value = '';
  beginBusy('readme');

  const msgs = readmeMessages(c, scenario.value.trim(), rounds.value);
  const knownP = c.principles.map((p) => p.id);
  const knownC = c.cases.map((x) => x.id);

  try {
    const raw = await chat(st.value, msgs, {
      json: true, temperature: 0.35, maxTokens: 6000,
      signal: abortCtl?.signal,
      onDelta: (d) => (streamText.value += d),
      onReset: () => (streamText.value = ''),
      onContinue: (acc) => (streamText.value = acc),
    });
    let data: { meta: GeneratedMeta; readme: string };
    try {
      data = extractJSON(raw) as typeof data;
    } catch (e) {
      err.value = '模型返回的不是合法 JSON：' + (e as Error).message;
      interrupted.value = { kind: 'readme', at: Date.now(), chars: streamText.value.length };
      return;
    }

    let v = validateReadme(data.meta, data.readme, knownP, knownC);

    // 校验未过 → 把错误清单回喂，重试一次
    if (v.errors.length > 0) {
      repairNote.value = `正文校验未通过（${v.errors.length} 项），已把错误清单回喂给模型重试…`;
      const raw2 = await chat(st.value, repairMessages(c, msgs, raw, v.errors), {
        json: true, temperature: 0.2, maxTokens: 6000,
        signal: abortCtl?.signal,
      });
      try {
        const d2 = extractJSON(raw2) as typeof data;
        const v2 = validateReadme(d2.meta, d2.readme, knownP, knownC);
        if (v2.errors.length < v.errors.length) {
          data = d2;
          v = v2;
        }
      } catch {
        /* 保留第一版 */
      }
      repairNote.value =
        v.errors.length === 0 ? '重试通过 ✓' : `重试后仍有 ${v.errors.length} 项错误（见下）`;
    }

    meta.value = data.meta;
    readme.value = data.readme;
    readmeCheck.value = v;
    interrupted.value = null;
    // 已在「我的案例」里 → 更新那一条；否则新建
    if (saved.value) syncSaved();
    else saveDraft();
    persist();
  } catch (e) {
    if ((e as Error).name === 'AbortError') return;
    err.value = `生成中断：${(e as Error).message}`;
    interrupted.value = { kind: 'readme', at: Date.now(), chars: streamText.value.length };
  } finally {
    endBusy();
  }
}

/* ---------------- 第 3 步：生成自测题（两批） ---------------- */

async function genQuiz(start: 'AUTO' | 'AB' | 'CD' = 'AUTO') {
  if (!corpus.value || !meta.value) return;
  const c = corpus.value;
  err.value = '';

  // 已经有哪几组？只补缺的（A/B 成功、C/D 失败时不用重来）
  const hasAB = quizGroups.value.ab;
  const hasCD = quizGroups.value.cd;
  if (start === 'AB' && hasAB) return;
  if (start === 'CD' && hasCD) return;

  const want: ('AB' | 'CD')[] =
    start === 'CD' ? ['CD'] : start === 'AB' ? ['AB', 'CD'] : hasAB ? (hasCD ? ['AB'] : ['CD']) : ['AB', 'CD'];

  if (!hasAB && start !== 'CD') questions.value = '';
  quizCheck.value = null;
  beginBusy('quiz', want[0] === 'AB' ? '正在生成自测题（A / B 组）…' : '正在生成自测题（C / D 组）…');

  const parts: { part: 'AB' | 'CD'; need: number; label: string }[] = want.map((part) => ({
    part,
    need: 2,
    label: part === 'AB' ? '正在生成自测题（A / B 组）…' : '正在生成自测题（C / D 组）…',
  }));

  try {
    let acc = questions.value ? questions.value.trimEnd() + '\n\n' : '';
    for (const p of parts) {
      busyNote.value = p.label;
      streamText.value = '';
      const msgs = quizMessages(c, scenario.value.trim(), rounds.value, meta.value, readme.value, p.part);
      const raw = await chat(st.value, msgs, {
        json: true, temperature: 0.35, maxTokens: 4000,
        signal: abortCtl?.signal,
        onDelta: (d) => (streamText.value += d),
        onReset: () => (streamText.value = ''),
        onContinue: (acc) => (streamText.value = acc),
      });
      let partText = '';
      try {
        const obj = extractJSON(raw) as { questions?: string };
        partText = obj?.questions ?? '';
      } catch (e) {
        err.value = `${p.part} 组返回的不是合法 JSON：${(e as Error).message}`;
        interrupted.value = { kind: 'quiz', at: Date.now(), chars: streamText.value.length };
        return;
      }

      let v = validateQuestions(partText, p.need);
      if (v.errors.length > 0) {
        repairNote.value = `${p.part} 组校验未通过（${v.errors.join('；')}），重试…`;
        const raw2 = await chat(st.value, repairMessages(c, msgs, raw, v.errors), {
          json: true, temperature: 0.2, maxTokens: 4000,
          signal: abortCtl?.signal,
        });
        try {
          const o2 = extractJSON(raw2) as { questions?: string };
          const t2 = o2?.questions ?? '';
          const v2 = validateQuestions(t2, p.need);
          if (v2.errors.length < v.errors.length) {
            partText = t2;
            v = v2;
          }
        } catch {
          /* 保留第一版 */
        }
      }
      acc += (acc ? '\n\n' : '') + partText.trim();
      questions.value = acc;
      persist();
    }

    const complete = quizGroups.value.complete;
    quizCheck.value = validateQuestions(questions.value, complete ? 4 : 2);
    repairNote.value = complete ? '' : '只生成了 A/B 组（C/D 组没生成完），可以点「继续生成 C/D 组」。';
    interrupted.value = null;
    syncSaved();
  } catch (e) {
    if ((e as Error).name === 'AbortError') return;
    // 已经有部分题目（如 A/B 组）→ 不进「中断横幅」，直接在正文卡上提示「继续生成」
    if (questions.value.trim() && !quizGroups.value.complete) {
      repairNote.value = `自测题只生成了一半（${(e as Error).message}）——点「继续生成 C / D 组」补齐。`;
    } else {
      err.value = `生成自测题中断：${(e as Error).message}`;
      interrupted.value = { kind: 'quiz', at: Date.now(), chars: streamText.value.length };
    }
  } finally {
    endBusy();
    if (quizGroups.value.complete) stage.value = 'done';
    else if (questions.value.trim() && stage.value !== 'done') stage.value = 'readme';
  }
}

function skipQuiz() {
  stage.value = 'done';
  persist();
}

/* ---------------- 存取 / 导出 ---------------- */

function makeCase(t: string): MyCase {
  const existing = JSON.parse(localStorage.getItem('jbs:myCases') || '[]');
  const siteMax = (corpus.value?.cases ?? []).reduce((m, x) => Math.max(m, Number(x.id) || 0), 0);
  const maxOrder = existing.reduce(
    (m: number, x: { order?: number }) => Math.max(m, x.order ?? 0),
    Math.max(71, siteMax),
  );
  return {
    lid: t,
    order: maxOrder + 1,
    createdAt: Date.now(),
    scenario: scenario.value.trim(),
    qa: rounds.value.slice(),
    meta: meta.value!,
    readme: readme.value,
    questions: questions.value,
  };
}

function saveDraft() {
  if (!meta.value || saved.value) return;
  const mc = makeCase(String(Date.now()));
  saveMyCase(mc);
  saved.value = { lid: mc.lid, order: mc.order, type: mc.meta.type, slug: mc.meta.slug };
  persist();
}

function syncSaved() {
  if (!saved.value) return;
  updateMyCase(saved.value.lid, {
    readme: readme.value,
    questions: questions.value,
    meta: meta.value!,
    scenario: scenario.value.trim(),
    qa: rounds.value.slice(),
  });
  persist();
}

function currentCase(): MyCase | null {
  if (!meta.value) return null;
  if (saved.value) return getMyCases().find((x) => x.lid === saved.value!.lid) ?? null;
  return null;
}

function exportReadme() {
  const mc = currentCase();
  if (!mc) return;
  download(`${String(mc.order).padStart(3, '0')}-${mc.meta.slug}.README.md`, toReadmeFile(mc));
}

function exportQuestions() {
  const mc = currentCase();
  if (!mc) return;
  download(`${String(mc.order).padStart(3, '0')}-${mc.meta.slug}.questions.md`, toQuestionsFile(mc));
}

async function copyJson() {
  const mc = currentCase();
  if (!mc) return;
  copied.value = await copyText(JSON.stringify({ meta: mc.meta, readme: mc.readme, questions: mc.questions }, null, 2));
  setTimeout(() => (copied.value = false), 1500);
}

/* ---------------- 编辑生成结果 ---------------- */

function startEdit(kind: 'readme' | 'questions') {
  editing.value = kind;
  draft.value = kind === 'readme' ? readme.value : questions.value;
  editErr.value = '';
}

function cancelEdit() {
  editing.value = null;
  draft.value = '';
  editErr.value = '';
}

/** 保存手改：立刻重新校验，并同步回「我的案例」 */
function saveEdit() {
  const c = corpus.value;
  if (!c || !meta.value) return;
  const kind = editing.value;
  if (!kind) return;

  if (kind === 'readme') {
    const text = draft.value;
    if (!text.trim()) { editErr.value = '正文不能为空'; return; }
    readme.value = text;
    readmeCheck.value = validateReadme(meta.value, text, c.principles.map((p) => p.id), c.cases.map((x) => x.id));
  } else {
    const text = draft.value;
    questions.value = text;
    const complete = quizGroups.value.complete;
    quizCheck.value = validateQuestions(text, complete ? 4 : 2);
  }

  // 自测题被清空 → 回到「只有正文」的状态
  if (!questions.value.trim()) {
    quizCheck.value = null;
    stage.value = 'readme';
  }

  editing.value = null;
  draft.value = '';
  editErr.value = '';
  syncSaved();
  persist();
}

async function retryInterrupted() {
  const it = interrupted.value;
  if (!it) return;
  interrupted.value = null;
  err.value = '';
  if (it.kind === 'clarify') await clarify();
  else if (it.kind === 'readme') await genReadme();
  else await genQuiz(quizGroups.value.ab ? 'CD' : 'AB');
}

function dismissInterrupted() {
  interrupted.value = null;
  streamText.value = '';
  err.value = '上次中断的任务已丢弃。';
  persist();
}

/* ---------------- 渲染 ---------------- */

const safe = (t: string) => DOMPurify.sanitize(marked.parse(t ?? '', { async: false }) as string);
const rendered = computed(() => (readme.value ? safe(readme.value) : ''));
const renderedQ = computed(() => (questions.value ? safe(questions.value) : ''));
const quizGroups = computed(() => {
  const t = questions.value || '';
  const g = (L: string) => new RegExp(`^##\\s+${L}\\s*组`, 'm').test(t);
  const ab = g('A') && g('B');
  const cd = g('C') && g('D');
  return { ab, cd, complete: ab && cd, partial: (ab || cd) && !(ab && cd) };
});

const readyToExport = computed(
  () => Boolean(readmeCheck.value && readmeCheck.value.errors.length === 0) || Boolean(saved.value),
);
</script>

<template>
  <div class="ask">
    <!-- 未配置 key -->
    <div v-if="settings && !ready" class="needkey">
      <b>还没有配置模型</b>
      <p class="small muted">
        网站是静态的，AI 调用走你自己的 Key（存在浏览器本地）。去
        <a :href="u('/settings')">/settings</a> 填一下，默认是 DeepSeek。
      </p>
      <a class="btn" :href="u('/settings')">去配置模型</a>
    </div>

    <template v-else>
      <div class="pagetop">
        <p class="kicker" style="margin: 0">AI 拆解 · 未收录的场景</p>
        <button v-if="(stage !== 'input' || interrupted) && !busy" class="btn ghost sm" @click="resetAll">+ 新建一个场景</button>
      </div>
      <h1>说一个你没见过的场景</h1>
      <p class="lede">
        三步走：<strong>先拆解+问几个关键问题</strong> → <strong>只生成案例正文</strong>（S1–S5 + 迁移提示）→
        你决定要不要<strong>再生成自测题</strong>。每一步都能停下来看，不用等一个巨大的包。
      </p>

      <!-- 上次中断 -->
      <div v-if="interrupted" class="banner">
        <b>上次的任务中断了</b>
        <span class="small muted">
          {{
            interrupted.kind === 'clarify' ? '正在拆解场景'
            : interrupted.kind === 'readme' ? '正在生成案例正文'
            : '正在生成自测题'
          }}
          · {{ sinceText(interrupted.at) }} · 已收到 {{ interrupted.chars }} 字
        </span>
        <span class="small muted">
          （页面刷新、关标签、切到别的页面被系统回收都会中断——进度已存在本机）
        </span>
        <p v-if="err" class="berr">{{ err }}</p>
        <div class="row" style="margin-top: 8px">
          <button class="btn sm" @click="retryInterrupted">重试这一步</button>
          <button class="btn ghost sm" @click="dismissInterrupted">丢弃</button>
        </div>
        <pre v-if="interrupted.chars" class="stream" style="margin-top: 10px">{{ streamText.slice(-800) }}</pre>
      </div>

        <!-- 编辑器（手改正文 / 自测题） -->
        <div v-if="editing" class="editor">
          <div class="row">
            <b>{{ editing === 'readme' ? '编辑案例正文（markdown）' : '编辑自测题（markdown）' }}</b>
            <span class="small muted">改完点保存，会重新校验并同步到「我的案例」</span>
          </div>
          <textarea class="editarea" v-model="draft" rows="16" spellcheck="false" />
          <p v-if="editErr" class="berr">{{ editErr }}</p>
          <div class="row" style="margin-top: 8px">
            <button class="btn sm" @click="saveEdit">保存并重新校验</button>
            <button class="btn ghost sm" @click="cancelEdit">取消</button>
            <span class="small muted">
              {{ editing === 'readme'
                ? '标题要保留：## S1 定性 … ## S5 失效剧本、## 迁移提示'
                : '题组用 ## A 组 · 边界 等；每题答案缩进 3 空格的 <details>' }}
            </span>
          </div>
        </div>

      <!-- 输入 -->
      <section v-if="stage === 'input' && !busy && !interrupted" class="card">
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
          <button class="btn" :disabled="busy" @click="start">{{ busy ? '拆解中…' : '开始拆解' }}</button>
          <span class="small muted">模型：{{ st.model }} · 完整三步约 4–6 分钱（拆解 1 次 + 正文 1 次 + 自测题 2 次）</span>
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
              :href="u(`/cases/${corpus?.cases.find((c) => c.id === s.id)?.slug ?? ''}`)"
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
                :class="{ on: picked[q.id] === o.label }"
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

      <!-- 进行中 -->
      <section v-if="busy" class="card working">
        <div class="row">
          <span class="spinner" aria-hidden="true" />
          <b class="wlabel">{{ stageLabel }}</b>
          <span class="small muted" style="margin-left: auto">已用 {{ elapsed }}s</span>
        </div>
        <div class="progress"><span /></div>
        <div class="wmeta">
          <span>已收到 {{ received }} 字</span>
          <span v-if="busyStage === 'clarify'">· 通常 5–20 秒</span>
          <span v-else-if="busyStage === 'readme'">· 通常 20–50 秒</span>
          <span v-else>· 两批各 20–40 秒</span>
          <button class="btn ghost sm" style="margin-left: auto" @click="cancel">取消</button>
        </div>
        <pre v-if="received > 0" class="stream">{{ streamText.slice(-3000) }}</pre>
        <p v-else class="small muted" style="margin: 10px 0 0">等第一段返回…</p>
        <p v-if="received > 0" class="small muted" style="margin: 8px 0 0">
          输出较长时，如果被模型上限截断，会自动「从断点续写」继续，最多续 3 次。
        </p>
      </section>

      <!-- 正文已生成：等用户决定是否出题 -->
      <section v-if="stage === 'readme' && !busy && meta && readme" class="card done">
        <div class="row">
          <span class="kicker" style="margin: 0">第 1 步完成 · 正文</span>
          <span v-if="saved" class="small muted" style="margin-left: auto">已存为编号 {{ String(saved.order).padStart(3, '0') }}</span>
        </div>
        <h2>{{ meta.title }}</h2>
        <p class="angle">{{ meta.angle }}</p>
        <div class="meta-line">
          <span class="tag">{{ meta.type }}</span>
          <span class="tag">{{ meta.layer }}</span>
          <span class="tag">{{ meta.slug }}</span>
          <span v-for="p in meta.principles" :key="p" class="tag pr">{{ p }}</span>
        </div>

        <div v-if="repairNote" class="repair">{{ repairNote }}</div>
        <div v-if="readmeCheck" class="checks">
          <p v-if="readmeCheck.errors.length" class="chk-title bad">✗ 校验未通过（{{ readmeCheck.errors.length }} 项）</p>
          <p v-else class="chk-title ok">✓ 正文通过校验：{{ readmeCheck.stats.sections.length }} 个章节</p>
          <ul v-if="readmeCheck.errors.length" class="errlist">
            <li v-for="e in readmeCheck.errors" :key="e">{{ e }}</li>
          </ul>
          <ul v-if="readmeCheck.warnings.length" class="warnlist">
            <li v-for="w in readmeCheck.warnings" :key="w">⚠ {{ w }}</li>
          </ul>
        </div>

        <details class="preview" open>
          <summary>案例正文</summary>
          <div class="md" v-html="rendered" />
        </details>

        <details v-if="quizDone" class="preview">
          <summary>已生成的自测题（{{ quizCount }} 题）</summary>
          <div class="md" v-html="renderedQ" />
        </details>

        <div class="row" style="margin-top: 10px">
          <button class="btn ghost sm" @click="startEdit('readme')">编辑正文</button>
          <button v-if="quizDone" class="btn ghost sm" @click="startEdit('questions')">编辑自测题</button>
        </div>

        <div class="row actions">
          <button v-if="!quizGroups.ab" class="btn" :disabled="busy" @click="genQuiz('AB')">
            生成自测题（16 题 · 分两批）
          </button>
          <button v-else-if="!quizGroups.cd" class="btn" :disabled="busy" @click="genQuiz('CD')">
            继续生成 C / D 组（8 题）
          </button>
          <button class="btn ghost" :disabled="busy" @click="skipQuiz">先不加自测，直接看案例</button>
          <button class="btn ghost" :disabled="busy" @click="genReadme">重新生成正文</button>
          <button class="btn ghost" :disabled="!readyToExport" @click="exportReadme">导出 README.md</button>
          <button class="btn danger" @click="resetAll">再拆一个</button>
        </div>
        <p class="small muted" style="margin-top: 10px">
          自测题会分两批生成（A/B 组、C/D 组），每批 8 题，比一次性 16 题更不容易被截断、也更快看到进度。
        </p>
      </section>

      <!-- 全部完成 -->
      <section v-if="stage === 'done' && !busy && meta" class="card done">
        <div class="row">
          <span class="kicker" style="margin: 0">生成完成</span>
          <span v-if="saved" class="small muted" style="margin-left: auto">编号 {{ String(saved.order).padStart(3, '0') }}</span>
        </div>
        <h2>{{ meta.title }}</h2>
        <p class="angle">{{ meta.angle }}</p>
        <div class="meta-line">
          <span class="tag">{{ meta.type }}</span>
          <span class="tag">{{ meta.layer }}</span>
          <span class="tag">{{ meta.slug }}</span>
          <span v-for="p in meta.principles" :key="p" class="tag pr">{{ p }}</span>
        </div>

        <div v-if="repairNote" class="repair">{{ repairNote }}</div>

        <div v-if="quizDone && quizCheck" class="checks">
          <p v-if="quizCheck.errors.length" class="chk-title bad">✗ 自测题校验未通过（{{ quizCheck.errors.length }} 项）</p>
          <p v-else class="chk-title ok">
            ✓ 通过校验：{{ quizCheck.stats.questions }} 题 · {{ quizCheck.stats.answers }} 条答案 ·
            {{ quizCheck.stats.groups }} 组
          </p>
          <ul v-if="quizCheck.errors.length" class="errlist">
            <li v-for="e in quizCheck.errors" :key="e">{{ e }}</li>
          </ul>
          <ul v-if="quizCheck.warnings.length" class="warnlist">
            <li v-for="w in quizCheck.warnings" :key="w">⚠ {{ w }}</li>
          </ul>
        </div>
        <div v-else-if="!quizDone" class="checks">
          <p class="chk-title ok">正文已通过校验 · 还没有自测题</p>
          <p class="small muted" style="margin: 6px 0 0">
            可以现在生成，或以后在 <a :href="u('/my-cases')">我的案例</a> 里补。
          </p>
        </div>

        <details class="preview" open>
          <summary>案例正文（README.md）</summary>
          <div class="md" v-html="rendered" />
        </details>
        <details v-if="quizDone" class="preview">
          <summary>追问链与答案（questions.md · {{ quizCount }} 题）</summary>
          <div class="md" v-html="renderedQ" />
        </details>

        <div class="row actions">
          <button v-if="!quizGroups.complete" class="btn" :disabled="busy" @click="genQuiz('AUTO')">
            {{ quizGroups.ab ? '继续生成 C / D 组（8 题）' : '生成自测题（16 题）' }}
          </button>
          <a v-if="saved" class="btn ghost" :href="u('/my-cases')">去我的案例（可自测）→</a>
          <button class="btn ghost" @click="startEdit('readme')">编辑正文</button>
          <button class="btn ghost" :disabled="!quizDone" @click="startEdit('questions')">编辑自测题</button>
          <button class="btn ghost" @click="exportReadme">导出 README.md</button>
          <button class="btn ghost" :disabled="!quizDone" @click="exportQuestions">导出 questions.md</button>
          <button class="btn ghost" @click="copyJson">{{ copied ? '已复制 JSON ✓' : '复制 JSON' }}</button>
          <button class="btn danger" @click="resetAll">再拆一个</button>
        </div>
        <p v-if="saved" class="small muted" style="margin-top: 10px">
          想进正式案例库：导出两个文件 → 放到
          <code>01-cases/{{ saved.type }}/{{ String(saved.order).padStart(3, '0') }}-{{ saved.slug }}/</code>
          → 跑 <code>npm run verify</code>。
        </p>
      </section>

      <p v-if="err && !interrupted" class="err">{{ err }}</p>
    </template>
  </div>
</template>

<style scoped>
.ask { max-width: 900px; }
.pagetop { display: flex; align-items: center; justify-content: space-between; gap: 10px; margin-bottom: 8px; }
.pagetop .btn.sm { padding: 5px 10px; font-size: 12.5px; }
.kicker { font-family: var(--mono); font-size: 11.5px; letter-spacing: .16em; text-transform: uppercase; color: var(--accent); margin: 0 0 8px; }
h1 { margin: 0 0 8px; }
.lede { color: var(--ink-2); max-width: 66ch; }

.needkey { background: var(--warn-soft); border: 1px solid #e6d4a8; border-radius: 12px; padding: 18px 20px; max-width: 640px; }
.needkey b { font-size: 15px; }
.needkey p { margin: 6px 0 12px; }

.banner { background: var(--warn-soft); border: 1px solid #e6d4a8; border-radius: 12px; padding: 14px 18px; margin-bottom: 16px; display: flex; flex-direction: column; gap: 4px; }
.banner b { font-size: 14px; }
.berr { margin: 6px 0 0; font-size: 13px; color: var(--accent); }

textarea { width: 100%; font: inherit; font-size: 15px; line-height: 1.6; padding: 12px 14px; border: 1px solid var(--line-2); border-radius: 10px; background: #fff; color: var(--ink); resize: vertical; }
textarea:focus { outline: none; border-color: var(--accent); }
.chips { display: flex; flex-wrap: wrap; gap: 6px; margin: 12px 0 14px; }
.chip { font: inherit; font-size: 12.5px; cursor: pointer; padding: 4px 10px; border-radius: 999px; border: 1px solid var(--line); background: var(--paper-2); color: var(--ink-2); }
.chip:hover { border-color: var(--accent); color: var(--accent); }

.card { background: #fff; border: 1px solid var(--line); border-radius: 14px; padding: 22px 24px; }
.row { display: flex; gap: 10px; align-items: center; flex-wrap: wrap; }

.understand { font-family: var(--serif); font-size: 19px; line-height: 1.6; margin: 4px 0 12px; }
.meta-line { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; margin-bottom: 14px; }
.tag { font-family: var(--mono); font-size: 11.5px; padding: 2px 8px; border-radius: 6px; background: var(--paper-2); border: 1px solid var(--line); color: var(--ink-2); }
.tag.pr { background: var(--accent-soft); border-color: #eccdbd; color: var(--accent); }

.qs { display: flex; flex-direction: column; gap: 16px; margin: 6px 0 18px; }
.q { border: 1px solid var(--line); border-radius: 11px; padding: 14px 16px; background: var(--paper); }
.qtx { margin: 0 0 4px; font-size: 15px; }
.qtx b { font-family: var(--mono); color: var(--accent); margin-right: 4px; }
.why { margin: 0 0 10px; font-size: 12.5px; color: var(--ink-3); }
.opts { display: flex; flex-direction: column; gap: 6px; }
.opt { display: flex; align-items: baseline; gap: 8px; cursor: pointer; border: 1px solid var(--line); border-radius: 9px; padding: 8px 11px; background: #fff; font-size: 13.5px; }
.opt:hover { border-color: var(--line-2); }
.opt.on { border-color: var(--accent); background: var(--accent-soft); }
.opt input[type='radio'] { accent-color: var(--accent); }
.ol { font-weight: 600; }
.od { color: var(--ink-3); font-size: 12.5px; }
.recbadge { font-family: var(--mono); font-size: 10px; padding: 1px 6px; border-radius: 999px; background: var(--good-soft); color: var(--good); margin-left: auto; }
.cin { flex: 1; font: inherit; font-size: 13px; padding: 4px 8px; border-radius: 6px; border: 1px solid var(--line-2); background: #fff; color: var(--ink); }
.cin:disabled { opacity: .45; }

.working .wlabel { font-size: 14.5px; }
.wmeta { display: flex; gap: 8px; align-items: center; font-size: 12.5px; color: var(--ink-3); flex-wrap: wrap; margin: 8px 0 10px; }
.spinner { width: 14px; height: 14px; border-radius: 50%; flex: 0 0 auto; border: 2px solid var(--line-2); border-top-color: var(--accent); animation: spin .8s linear infinite; }
@keyframes spin { to { transform: rotate(360deg); } }

.progress { height: 3px; background: var(--paper-3); border-radius: 2px; overflow: hidden; margin: 12px 0; }
.progress span { display: block; width: 30%; height: 100%; background: var(--accent); animation: slide 1.2s infinite; }
@keyframes slide { from { margin-left: -30%; } to { margin-left: 100%; } }
.stream { max-height: 260px; overflow: auto; background: #221c15; color: #f2ead9; padding: 12px 14px; border-radius: 10px; font-size: 12px; line-height: 1.6; white-space: pre-wrap; word-break: break-word; }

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
.preview > summary { cursor: pointer; padding: 11px 15px; font-size: 13.5px; font-weight: 600; background: var(--paper-2); color: var(--ink); list-style: none; }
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

.editor { border: 1px solid var(--accent); border-radius: 11px; padding: 12px 14px; margin: 10px 0 14px; background: var(--paper); }
.editarea {
  width: 100%; margin-top: 8px; font-family: var(--mono); font-size: 12.5px; line-height: 1.65;
  border: 1px solid var(--line-2); border-radius: 9px; padding: 10px 12px;
  background: #fff; color: var(--ink); resize: vertical;
}
.editarea:focus { outline: none; border-color: var(--accent); }
.actions { margin-top: 14px; }
.err { color: var(--accent); font-size: 13.5px; margin-top: 12px; }
</style>
