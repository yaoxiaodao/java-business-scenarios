<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import {
  exportBreakpoints,
  exportMarkdown,
  getBreakpoints,
  importBreakpoints,
  removeBreakpoint,
  setBreakpointStatus,
  type Breakpoint,
} from '../lib/store';

const list = ref<Breakpoint[]>([]);
const tab = ref<'open' | 'fixed' | 'all'>('open');
const msg = ref('');

const load = () => { list.value = getBreakpoints(); };
onMounted(load);

const shown = computed(() =>
  tab.value === 'all' ? list.value : list.value.filter((b) => b.status === tab.value),
);
const openN = computed(() => list.value.filter((b) => b.status === 'open').length);
const fixedN = computed(() => list.value.filter((b) => b.status === 'fixed').length);

function fix(id: string) { setBreakpointStatus(id, 'fixed'); load(); }
function reopen(id: string) { setBreakpointStatus(id, 'open'); load(); }
function drop(id: string) { removeBreakpoint(id); load(); }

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
        <button :class="{ on: tab === 'open' }" @click="tab = 'open'">未清 {{ openN }}</button>
        <button :class="{ on: tab === 'fixed' }" @click="tab = 'fixed'">已清 {{ fixedN }}</button>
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

    <p v-if="!list.length" class="empty">
      还没有断点。去 <a href="/cases">案例</a> 做一次自测，答不出的题会自动记到这里。
    </p>

    <ul class="bps">
      <li v-for="b in shown" :key="b.id" :class="b.status">
        <div class="line1">
          <span class="qid">{{ b.qid }}</span>
          <span class="label">{{ b.label }}</span>
          <span class="case">{{ b.caseTitle }}</span>
          <span class="time">{{ fmt(b.createdAt) }}</span>
        </div>
        <p class="text">{{ b.text }}</p>
        <div class="ops">
          <button v-if="b.status === 'open'" class="btn small" @click="fix(b.id)">能口述了，标记已清</button>
          <button v-else class="btn ghost small" @click="reopen(b.id)">重新打开</button>
          <button class="btn ghost small" @click="drop(b.id)">删除</button>
          <a v-if="b.answerHref" class="link" :href="b.answerHref">去补：{{ b.answerLabel }}</a>
          <a v-else class="link" :href="`/cases/${b.slug}`">回读原文</a>
        </div>
      </li>
    </ul>

    <p v-if="shown.length === 0 && list.length" class="empty">这个分类下没有记录。</p>
  </div>
</template>

<style scoped>
.head { display: flex; gap: 16px; align-items: center; flex-wrap: wrap; margin-bottom: 18px; }
.tabs { display: flex; gap: 6px; }
.tabs button { font: inherit; font-size: 13px; padding: 5px 11px; border-radius: 999px; border: 1px solid var(--line); background: #fff; color: var(--ink-2); cursor: pointer; }
.tabs button.on { background: var(--ink); color: var(--paper); border-color: var(--ink); }
.tools { margin-left: auto; display: flex; gap: 8px; }
.small { font-size: 13px; padding: 5px 12px; }
.notice { font-size: 13px; color: var(--accent); }
.empty { color: var(--ink-3); font-size: 14px; background: var(--paper-2); padding: 16px 18px; border-radius: 10px; }
.bps { list-style: none; padding: 0; margin: 0; }
.bps li { background: #fff; border: 1px solid var(--line); border-left: 3px solid var(--accent); border-radius: 10px; padding: 16px 18px; margin-bottom: 12px; }
.bps li.fixed { border-left-color: var(--good); opacity: .72; }
.line1 { display: flex; gap: 10px; align-items: center; font-size: 12px; }
.qid { font-family: var(--mono); color: var(--accent); }
.label { color: var(--ink-3); }
.case { color: var(--ink-3); border-left: 1px solid var(--line); padding-left: 10px; }
.time { margin-left: auto; color: var(--ink-3); font-family: var(--mono); font-size: 11.5px; }
.text { font-size: 14.5px; margin: 8px 0 10px; }
.ops { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; }
.ops .btn { font-size: 12.5px; padding: 4px 10px; }
.link { font-size: 12.5px; }
</style>
