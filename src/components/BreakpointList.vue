<script setup lang="ts">
import { u } from '../lib/paths';
import { computed, onMounted, ref } from 'vue';
import {
  daysUntil,
  dueBreakpoints,
  exportBreakpoints,
  exportMarkdown,
  getBreakpoints,
  importBreakpoints,
  isDue,
  removeBreakpoint,
  reviewBreakpoint,
  setBreakpointStatus,
  snoozeBreakpoint,
  type Breakpoint,
} from '../lib/store';

const list = ref<Breakpoint[]>([]);
const tab = ref<'due' | 'open' | 'fixed' | 'all'>('due');
const msg = ref('');
const now = ref(Date.now());

const load = () => {
  list.value = getBreakpoints();
  now.value = Date.now();
};
onMounted(load);

const due = computed(() => dueBreakpoints(now.value));
const open = computed(() => list.value.filter((b) => b.status === 'open'));
const fixed = computed(() => list.value.filter((b) => b.status === 'fixed'));

const shown = computed(() => {
  if (tab.value === 'due') return due.value;
  if (tab.value === 'open') return open.value;
  if (tab.value === 'fixed') return fixed.value;
  return list.value;
});

function fix(id: string) { setBreakpointStatus(id, 'fixed'); load(); }
function reopen(id: string) { setBreakpointStatus(id, 'open'); load(); }
function drop(id: string) { removeBreakpoint(id); load(); }
function remembered(id: string) { reviewBreakpoint(id, true); load(); msg.value = '已记录：下次间隔拉长'; }
function forgot(id: string) { reviewBreakpoint(id, false); load(); msg.value = '已重置：明天再来一次'; }
function later(id: string) { snoozeBreakpoint(id); load(); msg.value = '已推迟到明天'; }

function schedule(b: Breakpoint): string {
  if (b.status === 'fixed') return '';
  if (isDue(b, now.value)) {
    const overdue = Math.floor((now.value - (b.nextReviewAt ?? b.createdAt)) / 86_400_000);
    return overdue >= 1 ? `待复习 · 逾期 ${overdue} 天` : '待复习';
  }
  const d = daysUntil(b.nextReviewAt!, now.value);
  return `下次复习 ${d <= 1 ? '明天' : d + ' 天后'} · 第 ${(b.reviewCount ?? 0) + 1} 次`;
}

function downloadMd() {
  const blob = new Blob([exportMarkdown()], { type: 'text/markdown;charset=utf-8' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `breakpoints-${new Date().toISOString().slice(0, 10)}.md`;
  a.click();
  URL.revokeObjectURL(a.href);
}

function download() {
  const blob = new Blob([exportBreakpoints()], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `breakpoints-${new Date().toISOString().slice(0, 10)}.json`;
  a.click();
  URL.revokeObjectURL(a.href);
}

async function onImport(e: Event) {
  const file = (e.target as HTMLInputElement).files?.[0];
  if (!file) return;
  try {
    const n = importBreakpoints(await file.text());
    load();
    msg.value = `已导入 ${n} 条`;
  } catch (err) {
    msg.value = `导入失败：${(err as Error).message}`;
  }
}

const fmt = (t: number) => new Date(t).toLocaleString('zh-CN', { hour12: false });
</script>

<template>
  <div>
    <div class="head">
      <div class="tabs">
        <button :class="{ on: tab === 'due' }" @click="tab = 'due'">
          今天该复习 {{ due.length }}
        </button>
        <button :class="{ on: tab === 'open' }" @click="tab = 'open'">未清 {{ open.length }}</button>
        <button :class="{ on: tab === 'fixed' }" @click="tab = 'fixed'">已清 {{ fixed.length }}</button>
        <button :class="{ on: tab === 'all' }" @click="tab = 'all'">全部 {{ list.length }}</button>
      </div>
      <div class="tools">
        <button class="btn ghost small" :disabled="!list.length" @click="downloadMd">导出 MD</button>
        <button class="btn ghost small" :disabled="!list.length" @click="download">JSON</button>
        <label class="btn ghost small">
          导入
          <input type="file" accept="application/json" hidden @change="onImport" />
        </label>
      </div>
    </div>

    <p v-if="msg" class="notice">{{ msg }}</p>

    <div v-if="tab === 'due' && due.length" class="modebar">
      <strong>复习模式</strong>
      <span>先口述，再点「想起来了 / 还是不行」。成功则沿 1 → 3 → 7 → 15 → 30 → 60 天拉长；失败则回到 1 天重新学。</span>
    </div>

    <p v-if="!list.length" class="empty">
      还没有断点。去 <a :href="u('/cases')">案例</a> 做一次自测，答不出的题会自动记到这里。
    </p>

    <p v-else-if="tab === 'due' && !due.length" class="empty good">
      ✓ 今天没有该复习的题。下次到期时会出现在这里。
    </p>

    <ul class="bps">
      <li v-for="b in shown" :key="b.id" :class="[b.status, { overdue: isDue(b) }]">
        <div class="line1">
          <span class="qid">{{ b.qid }}</span>
          <span class="label">{{ b.label }}</span>
          <span class="case">{{ b.caseTitle }}</span>
          <span class="time">{{ schedule(b) || fmt(b.createdAt) }}</span>
        </div>
        <p class="text">{{ b.text }}</p>
        <div class="ops">
          <template v-if="tab === 'due'">
            <button class="btn tiny good" @click="remembered(b.id)">想起来了</button>
            <button class="btn tiny ghost" @click="forgot(b.id)">还是不行</button>
            <button class="btn tiny ghost" @click="later(b.id)">明天再说</button>
          </template>
          <template v-else>
            <button v-if="b.status === 'open'" class="btn tiny" @click="fix(b.id)">能口述了，标记已清</button>
            <button v-else class="btn tiny ghost" @click="reopen(b.id)">重新打开</button>
            <button v-if="b.status === 'open'" class="btn tiny ghost" @click="later(b.id)">推迟一天</button>
          </template>
          <button class="btn tiny ghost" @click="drop(b.id)">删除</button>
          <a v-if="b.answerHref" class="link" :href="u(b.answerHref)">去补：{{ b.answerLabel }}</a>
          <a v-else class="link" :href="u(`/cases/${b.slug}`)">回读原文</a>
        </div>
      </li>
    </ul>

    <p v-if="shown.length === 0 && list.length" class="empty">这个分类下没有记录。</p>
  </div>
</template>

<style scoped>
.head { display: flex; gap: 16px; align-items: center; flex-wrap: wrap; margin-bottom: 14px; }
.tabs { display: flex; gap: 6px; flex-wrap: wrap; }
.tabs button { font: inherit; font-size: 13px; padding: 5px 11px; border-radius: 999px; border: 1px solid var(--line); background: #fff; color: var(--ink-2); cursor: pointer; }
.tabs button.on { background: var(--ink); color: var(--paper); border-color: var(--ink); }
.tools { margin-left: auto; display: flex; gap: 8px; }
.small { font-size: 13px; padding: 5px 12px; }
.notice { font-size: 13px; color: var(--accent); margin: 0 0 10px; }
.modebar { display: flex; gap: 10px; align-items: baseline; flex-wrap: wrap; background: var(--warn-soft); border-radius: 10px; padding: 12px 16px; margin-bottom: 16px; font-size: 13px; color: var(--ink-2); }
.modebar strong { color: var(--warn); font-size: 13.5px; }
.empty { color: var(--ink-3); font-size: 14px; background: var(--paper-2); padding: 16px 18px; border-radius: 10px; }
.empty.good { background: var(--good-soft); color: var(--good); }
.bps { list-style: none; padding: 0; margin: 0; }
.bps li { background: #fff; border: 1px solid var(--line); border-left: 3px solid var(--line-2); border-radius: 10px; padding: 16px 18px; margin-bottom: 12px; }
.bps li.overdue { border-left-color: var(--accent); }
.bps li.fixed { border-left-color: var(--good); opacity: .72; }
.line1 { display: flex; gap: 10px; align-items: center; font-size: 12px; flex-wrap: wrap; }
.qid { font-family: var(--mono); color: var(--accent); }
.label { color: var(--ink-3); }
.case { color: var(--ink-3); border-left: 1px solid var(--line); padding-left: 10px; }
.time { margin-left: auto; color: var(--ink-3); font-family: var(--mono); font-size: 11.5px; }
.text { font-size: 14.5px; margin: 8px 0 10px; }
.ops { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; }
.btn.tiny { font-size: 12.5px; padding: 4px 10px; }
.btn.good { background: var(--good); border-color: var(--good); }
.link { font-size: 12.5px; }
</style>
