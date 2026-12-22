<script setup lang="ts">
import { u } from '../lib/paths';
import { computed, onMounted, ref } from 'vue';
import { marked } from 'marked';
import DOMPurify from 'dompurify';
import { api, getAuth } from '../lib/account';
import {
  copyText, download, getMyCases, removeMyCase, toQuestionsFile, toReadmeFile, type MyCase,
} from '../lib/myCases';
import { parseQuestions } from '../lib/questions';
import QuizRunner from './QuizRunner.vue';
import { generateQuiz, quizGroupState } from '../lib/genQuiz';
import { validateQuestions, validateReadme } from '../lib/validateCase';
import { strToU8, zipSync } from 'fflate';
import type { Corpus } from '../lib/prompt';
import { updateMyCase } from '../lib/myCases';

const list = ref<MyCase[]>([]);
const openLid = ref<string | null>(null);
const quizLid = ref<string | null>(null);
const copied = ref('');
const genLid = ref<string | null>(null);
const genNote = ref('');
const genErr = ref('');
let corpusCache: Corpus | null = null;

async function corpus(): Promise<Corpus> {
  if (corpusCache) return corpusCache;
  const res = await fetch(u('/corpus.json'));
  corpusCache = (await res.json()) as Corpus;
  return corpusCache;
}

/** 给「只有正文」的案例补自测题（A/B、C/D 分两批） */
async function genQuizFor(c: MyCase) {
  genLid.value = c.lid;
  genErr.value = '';
  genNote.value = '准备中…';
  try {
    const cp = await corpus();
    const r = await generateQuiz(cp, {
      meta: c.meta, readme: c.readme, scenario: c.scenario, qa: c.qa, existing: c.questions,
    }, (n) => (genNote.value = n));
    if (r.questions) updateMyCase(c.lid, { questions: r.questions });
    reload();
    const st = quizGroupState(r.questions);
    if (r.errors.length) {
      genNote.value = '';
      genErr.value = `${st.partial ? '只生成了 A/B 组，' : ''}${r.errors[0]}`;
    } else {
      genNote.value = '';
      genErr.value = '';
    }
  } catch (e) {
    genErr.value = (e as Error).message;
    genNote.value = '';
  } finally {
    genLid.value = null;
  }
}

const gs = (c: MyCase) => quizGroupState(c.questions || '');

/* ---------- 搜索 / 排序 / 分组 ---------- */
const q = ref('');
const sort = ref<'new' | 'old' | 'title' | 'order'>('new');
const typeFilter = ref<string>('all');

const TYPES = [
  { id: 'all', label: '全部' },
  { id: 'design', label: '设计' },
  { id: 'diagnose', label: '排查' },
  { id: 'pitfall', label: '陷阱' },
  { id: 'model', label: '建模' },
  { id: 'scenario', label: '综合' },
];

const filtered = computed(() => {
  const kw = q.value.trim().toLowerCase();
  let arr = list.value.filter((c) => {
    if (typeFilter.value !== 'all' && c.meta.type !== typeFilter.value) return false;
    if (!kw) return true;
    return [c.meta.title, c.meta.slug, c.meta.angle, c.scenario, String(c.order)]
      .filter(Boolean)
      .some((x) => String(x).toLowerCase().includes(kw));
  });
  arr = [...arr];
  if (sort.value === 'new') arr.sort((a, b) => b.createdAt - a.createdAt);
  else if (sort.value === 'old') arr.sort((a, b) => a.createdAt - b.createdAt);
  else if (sort.value === 'order') arr.sort((a, b) => a.order - b.order);
  else arr.sort((a, b) => a.meta.title.localeCompare(b.meta.title, 'zh-Hans-CN'));
  return arr;
});

/** 按创建月份分组（仅 sort=new/old 时分组，其它排序平铺） */
const grouped = computed(() => {
  const groups: { key: string; rows: MyCase[] }[] = [];
  const useMonth = sort.value === 'new' || sort.value === 'old';
  for (const c of filtered.value) {
    const d = new Date(c.createdAt);
    const key = useMonth
      ? `${d.getFullYear()} 年 ${d.getMonth() + 1} 月`
      : '';
    let g = groups.find((x) => x.key === key);
    if (!g) groups.push((g = { key, rows: [] }));
    g.rows.push(c);
  }
  return groups;
});

/* ---------- 导出全部 / 生成目录结构 ---------- */
const zipNote = ref('');

function caseDir(c: MyCase) {
  return `01-cases/${c.meta.type}/${String(c.order).padStart(3, '0')}-${c.meta.slug}`;
}

/** 只导出 README.md（逐行文本打包成一个 txt/md 不太有用，这里给真正的 zip） */
function exportAllZip() {
  const files: Record<string, Uint8Array> = {};
  for (const c of list.value) {
    const dir = caseDir(c);
    files[`${dir}/README.md`] = strToU8(toReadmeFile(c));
    if (c.questions?.trim()) files[`${dir}/questions.md`] = strToU8(toQuestionsFile(c));
  }
  // 附一份清单，方便你核对
  const idx = list.value
    .map((c) => `${String(c.order).padStart(3, '0')} ${c.meta.title} → ${caseDir(c)}`)
    .join('\n');
  files['INDEX.txt'] = strToU8(`我的案例（${list.value.length} 篇）\n\n${idx}\n\n把 01-cases/ 目录整体复制到项目根目录，再跑 npm run verify。\n`);
  const zipped = zipSync(files, { level: 6 });
  const blob = new Blob([zipped], { type: 'application/zip' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `my-cases-${new Date().toISOString().slice(0, 10)}.zip`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1500);
  zipNote.value = `已导出 ${list.value.length} 篇（含 01-cases/ 目录结构）`;
  setTimeout(() => (zipNote.value = ''), 3000);
}

function monthOf(ts: number) {
  const d = new Date(ts);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/* ---------- 编辑（手改正文 / 自测题） ---------- */
const editLid = ref<string | null>(null);
const editField = ref<'readme' | 'questions'>('readme');
const editDraft = ref('');
const editErr = ref('');
const editCheck = ref<{ errors: string[]; warnings: string[] } | null>(null);

function startEdit(c: MyCase, field: 'readme' | 'questions') {
  editLid.value = c.lid;
  editField.value = field;
  editDraft.value = field === 'readme' ? c.readme : c.questions || '';
  editErr.value = '';
  editCheck.value = null;
}

function cancelEdit() {
  editLid.value = null;
  editDraft.value = '';
  editErr.value = '';
  editCheck.value = null;
}

async function saveEdit(c: MyCase) {
  const text = editDraft.value;
  if (editField.value === 'readme' && !text.trim()) {
    editErr.value = '正文不能为空';
    return;
  }
  try {
    const cp = await corpus();
    const v =
      editField.value === 'readme'
        ? validateReadme(c.meta, text, cp.principles.map((p) => p.id), cp.cases.map((x) => x.id))
        : validateQuestions(text, quizGroupState(text).complete ? 4 : 2);
    editErr.value = '';
    editCheck.value = { errors: v.errors, warnings: v.warnings };
    if (editField.value === 'readme') updateMyCase(c.lid, { readme: text });
    else updateMyCase(c.lid, { questions: text });
    reload();
  } catch (e) {
    editErr.value = (e as Error).message;
  }
}

function reload() {
  list.value = getMyCases();
}
/* ---------------- 分享链接（仅链接可见，unlisted） ---------------- */
const shared = ref<Record<string, string>>({});   // lid -> slug
const shareBusy = ref('');
const shareErr = ref('');
const shareMsg = ref('');

async function loadShared() {
  if (!getAuth()) { shared.value = {}; return; }
  try {
    const rows = await api<{ lid: string; slug: string }[]>('/api/cases/shared');
    const m: Record<string, string> = {};
    for (const r of rows) m[r.lid] = r.slug;
    shared.value = m;
  } catch { /* 未登录 / 后端没起：忽略，不影响本地案例管理 */ }
}

const shareUrl = (c: MyCase) =>
  shared.value[c.lid] ? `${location.origin}${u(`/share?slug=${shared.value[c.lid]}`)}` : '';

async function shareCase(c: MyCase) {
  shareErr.value = ''; shareMsg.value = '';
  if (!getAuth()) {
    shareErr.value = '分享需要登录：去 /account 登录后再点';
    return;
  }
  if (!c.questions?.trim()) {
    shareErr.value = '这篇还没有自测题，先「生成自测题」再分享';
    return;
  }
  shareBusy.value = c.lid;
  try {
    const r = await api<{ slug: string }>(`/api/cases/${encodeURIComponent(c.lid)}/share`, {
      method: 'POST',
      body: {
        title: c.meta.title, angle: c.meta.angle ?? '',
        layer: c.meta.layer, type: c.meta.type,
        principles: c.meta.principles ?? [],
        readme: c.readme, questions: c.questions,
      },
    });
    shared.value = { ...shared.value, [c.lid]: r.slug };
    shareMsg.value = '链接已生成（改完再点一次「分享」会更新同一链接）';
  } catch (e) {
    shareErr.value = (e as Error).message;
  } finally {
    shareBusy.value = '';
  }
}

async function revokeShare(c: MyCase) {
  shareErr.value = '';
  shareBusy.value = c.lid;
  try {
    await api(`/api/cases/${encodeURIComponent(c.lid)}/share`, { method: 'DELETE' });
    const m = { ...shared.value };
    delete m[c.lid];
    shared.value = m;
    shareMsg.value = '已取消分享：原链接打开会显示「不存在」';
  } catch (e) {
    shareErr.value = (e as Error).message;
  } finally {
    shareBusy.value = '';
  }
}

onMounted(() => { reload(); loadShared(); });

const quizCase = computed(() => list.value.find((c) => c.lid === quizLid.value) ?? null);
const quizSections = computed(() =>
  quizCase.value ? parseQuestions(quizCase.value.questions) : [],
);

function md(s: string) {
  // 用户/AI 写的 Markdown 可能含 HTML 片段 → 渲染前消毒（公开分享页同理）
  return DOMPurify.sanitize(marked.parse(s ?? '', { async: false }) as string);
}

function del(c: MyCase) {
  if (!confirm(`删除「${c.meta.title}」？（只删本地，不影响任何站内内容）`)) return;
  removeMyCase(c.lid);
  if (openLid.value === c.lid) openLid.value = null;
  if (quizLid.value === c.lid) quizLid.value = null;
  reload();
}

async function copyShare(c: MyCase) {
  const url = shareUrl(c);
  if (!url) return;
  await copyText(url);
  copied.value = `share-${c.lid}`;
  setTimeout(() => (copied.value = ''), 1500);
}

async function copy(c: MyCase) {
  await copyText(`${toReadmeFile(c)}\n\n<!-- questions.md below -->\n\n${toQuestionsFile(c)}`);
  copied.value = c.lid;
  setTimeout(() => (copied.value = ''), 1500);
}

function dateOf(ts: number) {
  const d = new Date(ts);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
</script>

<template>
  <div class="mine">
    <p class="kicker">我的案例（本地）</p>
    <h1>AI 生成 / 自己收的案例</h1>
    <p class="lede">
      存在你自己的浏览器里（localStorage），<strong>不会进站内内容</strong>，也不会影响覆盖率。
      可以在这里<strong>自测</strong>（复用站内自测器：30 秒计时 + 答不出进断点清单），
      也可以<strong>导出</strong>成 README.md / questions.md 放进 <code>01-cases/</code> 变成正式案例。
    </p>

    <div class="row" style="margin: 18px 0 12px">
      <a class="btn" :href="u('/ask')">+ 用 AI 拆解一个场景</a>
      <button v-if="list.length" class="btn ghost" @click="exportAllZip">导出全部（zip · 含目录结构）</button>
      <span class="small muted">共 {{ list.length }} 篇</span>
      <span v-if="zipNote" class="small" style="color: var(--good)">{{ zipNote }}</span>
    </div>

    <div v-if="list.length" class="toolbar">
      <input v-model="q" type="search" class="search" placeholder="搜索标题 / 场景 / slug / 编号" />
      <div class="chips">
        <button
          v-for="t in TYPES"
          :key="t.id"
          class="chip"
          :class="{ on: typeFilter === t.id }"
          @click="typeFilter = t.id"
        >{{ t.label }}</button>
      </div>
      <select v-model="sort" class="sort" aria-label="排序">
        <option value="new">最新创建</option>
        <option value="old">最早创建</option>
        <option value="order">按编号</option>
        <option value="title">按标题</option>
      </select>
    </div>

    <p v-if="list.length && !filtered.length" class="empty">
      没有匹配「{{ q }}」的案例。<button class="btn ghost sm" @click="q = ''; typeFilter = 'all'">清空筛选</button>
    </p>

    <p v-if="!list.length" class="empty">
      还没有。去 <a :href="u('/ask')">/ask</a> 输入一个场景试试（需要先在
      <a :href="u('/settings')">/settings</a> 配置模型）。
    </p>

    <!-- 自测模式 -->
    <div v-if="quizCase" class="quizwrap">
      <div class="row" style="margin-bottom: 12px">
        <b>{{ quizCase.meta.title }} · 自测</b>
        <button class="btn ghost sm" style="margin-left: auto" @click="quizLid = null">关闭自测</button>
      </div>
      <QuizRunner
        :slug="`my-${quizCase.lid}`"
        :title="quizCase.meta.title"
        :sections="quizSections"
        :answer-map="{}"
        back-:href="u('/my-cases')"
      />
    </div>

    <p v-if="shareErr" class="sharemsg err">{{ shareErr }}</p>
    <p v-if="shareMsg" class="sharemsg ok">{{ shareMsg }}</p>

    <template v-for="g in grouped" :key="g.key">
      <p v-if="g.key" class="ghead">{{ g.key }} <span class="small muted">· {{ g.rows.length }} 篇</span></p>
      <div v-for="c in g.rows" :key="c.lid" class="card case">
      <div class="row head">
        <span class="pill">{{ String(c.order).padStart(3, '0') }}</span>
        <span class="tag">{{ c.meta.type }}</span>
        <span class="tag">{{ c.meta.layer }}</span>
        <span class="small muted" style="margin-left: auto">{{ dateOf(c.createdAt) }}</span>
      </div>
      <h3>{{ c.meta.title }}</h3>
      <p class="angle">{{ c.meta.angle }}</p>

      <div class="row actions">
        <button class="btn ghost sm" @click="startEdit(c, 'readme')">编辑正文</button>
        <button v-if="c.questions?.trim()" class="btn ghost sm" @click="startEdit(c, 'questions')">编辑自测题</button>
        <button class="btn ghost sm" @click="openLid = openLid === c.lid ? null : c.lid">
          {{ openLid === c.lid ? '收起' : '展开阅读' }}
        </button>
        <button
          class="btn sm"
          :disabled="!c.questions?.trim()"
          :title="c.questions?.trim() ? '' : '这篇还没生成自测题'"
          @click="quizLid = c.lid"
        >{{ c.questions?.trim() ? `自测（${parseQuestions(c.questions).reduce((n, s) => n + s.items.length, 0)} 题）` : '无自测题' }}</button>
        <button class="btn ghost sm" @click="download(`${String(c.order).padStart(3,'0')}-${c.meta.slug}.README.md`, toReadmeFile(c))">导出 README.md</button>
        <button class="btn ghost sm" :disabled="!c.questions?.trim()" @click="download(`${String(c.order).padStart(3,'0')}-${c.meta.slug}.questions.md`, toQuestionsFile(c))">导出 questions.md</button>
        <button class="btn ghost sm" @click="copy(c)">{{ copied === c.lid ? '已复制 ✓' : '复制全文' }}</button>
        <button
          v-if="!shared[c.lid]"
          class="btn ghost sm"
          :disabled="shareBusy === c.lid"
          @click="shareCase(c)"
        >{{ shareBusy === c.lid ? '生成链接…' : '分享链接' }}</button>
        <button v-else class="btn ghost sm" :disabled="shareBusy === c.lid" @click="revokeShare(c)">取消分享</button>
        <button
          v-if="!gs(c).complete"
          class="btn ghost sm"
          :disabled="genLid === c.lid"
          @click="genQuizFor(c)"
        >{{ genLid === c.lid ? (genNote || '生成中…') : gs(c).ab ? '补 C/D 组（AI）' : '生成自测题（AI）' }}</button>
        <button class="btn danger sm" @click="del(c)">删除</button>
      </div>

      <div v-if="shared[c.lid]" class="sharelink">
        <span class="pill worked">已分享</span>
        <code>{{ shareUrl(c) }}</code>
        <button class="btn ghost sm" @click="copyShare(c)">{{ copied === `share-${c.lid}` ? '已复制 ✓' : '复制链接' }}</button>
        <span class="small muted">仅拿到链接的人能看 · 不会出现在搜索里</span>
      </div>

      <div v-if="editLid === c.lid" class="editor">
        <div class="row">
          <b>{{ editField === 'readme' ? '编辑案例正文（markdown）' : '编辑自测题（markdown）' }}</b>
          <span class="small muted">保存即写入本地；校验不过会提示（不影响保存）</span>
        </div>
        <textarea v-model="editDraft" rows="16" spellcheck="false" />
        <p v-if="editErr" class="errtx">{{ editErr }}</p>
        <ul v-if="editCheck?.errors.length" class="errtx"><li v-for="e in editCheck.errors" :key="e">{{ e }}</li></ul>
        <ul v-if="editCheck?.warnings.length" class="warntx"><li v-for="w in editCheck.warnings" :key="w">⚠ {{ w }}</li></ul>
        <p v-if="editCheck && !editCheck.errors.length && !editCheck.warnings.length" class="oktx">✓ 校验通过</p>
        <div class="row" style="margin-top: 8px">
          <button class="btn sm" @click="saveEdit(c)">保存并重新校验</button>
          <button class="btn ghost sm" @click="cancelEdit">关闭</button>
        </div>
      </div>

      <p v-if="genLid === c.lid || genErr" class="small muted" style="margin: 8px 0 0">
        <template v-if="genLid === c.lid">{{ genNote }}</template>
        <template v-else>{{ genErr }}（<a :href="u('/settings')">检查模型配置</a>）</template>
      </p>

      <details v-if="openLid === c.lid" class="full" open>
        <summary>原文</summary>
        <div class="md" v-html="md(c.readme)" />
        <div v-if="c.questions?.trim()" class="md" v-html="md(c.questions)" />
        <p v-else class="small muted" style="padding: 0 18px 12px">（这篇只生成了正文，还没有自测题）</p>
        <p v-if="c.scenario" class="small muted" style="padding: 0 18px 14px">
          原始输入：{{ c.scenario }}
          <template v-if="c.qa?.length">
            ｜ 确认了 {{ c.qa.length }} 条：{{ c.qa.map((x) => x.answer).join('；') }}
          </template>
        </p>
      </details>
      </div>
    </template>
  </div>
</template>

<style scoped>
.mine { max-width: 940px; }
.kicker { font-family: var(--mono); font-size: 11.5px; letter-spacing: .16em; text-transform: uppercase; color: var(--accent); margin: 0 0 8px; }
h1 { margin: 0 0 8px; }
.lede { color: var(--ink-2); max-width: 66ch; }
.empty { background: var(--paper-2); border-radius: 10px; padding: 16px 18px; color: var(--ink-3); font-size: 14px; }
.case { margin-bottom: 14px; }
.head { margin-bottom: 8px; }
.tag { font-family: var(--mono); font-size: 11.5px; padding: 2px 8px; border-radius: 6px; background: var(--paper-2); border: 1px solid var(--line); color: var(--ink-2); }
.case h3 { margin: 4px 0 4px; }
.angle { color: var(--ink-3); font-size: 13.5px; margin: 0 0 12px; }
.btn.sm { padding: 5px 10px; font-size: 12.5px; }
.full { margin-top: 14px; border: 1px solid var(--line); border-radius: 11px; overflow: hidden; }
.full > summary { cursor: pointer; padding: 10px 15px; background: var(--paper-2); font-size: 13px; font-weight: 600; list-style: none; }
.full > summary::-webkit-details-marker { display: none; }
.full > summary::before { content: '▾ '; color: var(--accent); }
.md { padding: 4px 18px; max-height: 520px; overflow: auto; }
.md :deep(h1) { font-size: 21px; }
.md :deep(h2) { font-size: 18px; margin: 20px 0 8px; padding-left: 10px; border-left: 3px solid var(--accent); }
.md :deep(table) { border-collapse: collapse; width: 100%; font-size: 13.5px; margin: 12px 0; }
.md :deep(th), .md :deep(td) { border: 1px solid var(--line); padding: 6px 9px; }
.md :deep(th) { background: var(--paper-2); }
.md :deep(blockquote) { margin: 12px 0; padding: 10px 14px; background: var(--accent-soft); border-left: 3px solid var(--accent); border-radius: 0 8px 8px 0; }
.md :deep(code) { font-family: var(--mono); font-size: .88em; background: var(--paper-3); padding: 1px 5px; border-radius: 4px; }
.md :deep(pre) { background: #221c15; color: #f2ead9; padding: 12px 14px; border-radius: 9px; overflow-x: auto; }
.md :deep(pre code) { background: none; padding: 0; color: inherit; }
.md :deep(details) { border: 1px solid var(--line-2); border-radius: 9px; padding: 8px 12px; margin: 10px 0; background: #fff; }
.md :deep(summary) { cursor: pointer; color: var(--accent); font-weight: 600; font-size: 13.5px; }
.toolbar { display: flex; gap: 10px; align-items: center; flex-wrap: wrap; margin: 0 0 16px; }
.search {
  flex: 1 1 240px; min-width: 180px; font: inherit; font-size: 13.5px; padding: 7px 11px;
  border: 1px solid var(--line-2); border-radius: 9px; background: #fff; color: var(--ink);
}
.search:focus { outline: none; border-color: var(--accent); }
.chips { display: flex; gap: 5px; flex-wrap: wrap; }
.chip {
  font: inherit; font-size: 12.5px; padding: 4px 10px; border-radius: 999px; cursor: pointer;
  border: 1px solid var(--line); background: var(--paper-2); color: var(--ink-2);
}
.chip.on { background: var(--ink); color: var(--paper); border-color: var(--ink); }
.sort {
  font: inherit; font-size: 13px; padding: 6px 9px; border-radius: 9px;
  border: 1px solid var(--line-2); background: #fff; color: var(--ink);
}
.ghead {
  font-family: var(--mono); font-size: 12px; letter-spacing: .08em; color: var(--ink-3);
  margin: 18px 0 8px; padding-bottom: 4px; border-bottom: 1px dashed var(--line-2);
}
.sharelink { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; margin: 10px 0 2px; padding: 8px 12px; border-radius: 9px; background: var(--paper-2); }
.sharelink code { font-family: var(--mono); font-size: 12.5px; color: var(--ink); word-break: break-all; }
.sharemsg { font-size: 13px; margin: 0 0 10px; padding: 8px 12px; border-radius: 9px; }
.sharemsg.ok { background: var(--good-soft); color: var(--good); }
.sharemsg.err { background: var(--accent-soft); color: var(--accent); }
.editor { border: 1px solid var(--accent); border-radius: 11px; padding: 12px 14px; margin: 12px 0 4px; background: var(--paper); }
.editor textarea {
  width: 100%; margin-top: 8px; font-family: var(--mono); font-size: 12.5px; line-height: 1.65;
  border: 1px solid var(--line-2); border-radius: 9px; padding: 10px 12px; background: #fff; color: var(--ink);
  resize: vertical;
}
.editor textarea:focus { outline: none; border-color: var(--accent); }
.errtx { color: var(--accent); font-size: 12.5px; margin: 6px 0 0; padding-left: 14px; }
.warntx { color: var(--warn); font-size: 12.5px; margin: 6px 0 0; padding-left: 14px; }
.oktx { color: var(--good); font-size: 12.5px; margin: 6px 0 0; }
.quizwrap { margin-bottom: 20px; }
</style>
