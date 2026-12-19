<script setup lang="ts">
import { u } from '../lib/paths';
import { computed, onMounted, onUnmounted, ref, watch } from 'vue';

interface Doc {
  kind: 'case' | 'principle' | 'note';
  id: string;
  slug: string;
  title: string;
  meta: string;
  angle: string;
  url: string;
  text: string;
}

const open = ref(false);
const q = ref('');
const docs = ref<Doc[]>([]);
const loaded = ref(false);
const active = ref(0);
const mounted = ref(false);
let timer: number | undefined;

async function ensureLoaded() {
  if (loaded.value) return;
  loaded.value = true;
  try {
    const res = await fetch(u('/search.json'));
    docs.value = await res.json();
  } catch {
    docs.value = [];
  }
}

function toggle(v = !open.value) {
  open.value = v;
  if (v) ensureLoaded();
  if (!v) q.value = '';
}

function onKey(e: KeyboardEvent) {
  const tag = (document.activeElement?.tagName ?? '').toUpperCase();
  const typing = tag === 'INPUT' || tag === 'TEXTAREA';
  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
    e.preventDefault();
    toggle(true);
    return;
  }
  if (e.key === '/' && !typing) {
    e.preventDefault();
    toggle(true);
  }
}

/** 简单子串匹配：标题命中权重最高，其次正文 */
const results = computed(() => {
  const kw = q.value.trim().toLowerCase();
  if (!kw) return [];
  const out: { doc: Doc; score: number; snippet: string }[] = [];
  for (const d of docs.value) {
    const inTitle = d.title.toLowerCase().includes(kw);
    const idxText = d.text.toLowerCase().indexOf(kw);
    const inMeta = `${d.id} ${d.meta} ${d.angle}`.toLowerCase().includes(kw);
    if (!inTitle && idxText < 0 && !inMeta) continue;
    const score = (inTitle ? 100 : 0) + (inMeta ? 40 : 0) + (idxText >= 0 ? 10 : 0);
    let snippet = '';
    if (idxText >= 0) {
      const start = Math.max(0, idxText - 30);
      snippet = '…' + d.text.slice(start, idxText + kw.length + 50) + '…';
    } else if (d.angle) {
      snippet = d.angle;
    }
    out.push({ doc: d, score, snippet });
  }
  return out.sort((a, b) => b.score - a.score).slice(0, 12);
});

watch(results, () => (active.value = 0));

function goto(i: number) {
  const r = results.value[i];
  if (!r) return;
  window.location.href = r.doc.url;
}

function onInputKey(e: KeyboardEvent) {
  if (e.key === 'Escape') toggle(false);
  if (e.key === 'ArrowDown') {
    e.preventDefault();
    active.value = Math.min(active.value + 1, results.value.length - 1);
  }
  if (e.key === 'ArrowUp') {
    e.preventDefault();
    active.value = Math.max(active.value - 1, 0);
  }
  if (e.key === 'Enter') {
    e.preventDefault();
    goto(active.value);
  }
}

onMounted(() => {
  mounted.value = true;
  window.addEventListener('keydown', onKey);
});
onUnmounted(() => window.removeEventListener('keydown', onKey));
</script>

<template>
  <div class="sb-root">
  <button class="trigger" @click="toggle(true)" title="搜索 (⌘K)">
    <svg width="15" height="15" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.7">
      <circle cx="7" cy="7" r="4.5" />
      <path d="M10.5 10.5L14 14" stroke-linecap="round" />
    </svg>
    <span class="lbl">搜索</span>
    <kbd>⌘K</kbd>
  </button>

  <Teleport v-if="mounted" to="body">
    <div v-if="open" class="overlay" @click.self="toggle(false)">
      <div class="box">
        <div class="inputrow">
          <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.7">
            <circle cx="7" cy="7" r="4.5" />
            <path d="M10.5 10.5L14 14" stroke-linecap="round" />
          </svg>
          <input
            v-model="q"
            autofocus
            placeholder="搜案例、原理、关键词（如 幂等 / 分桶 / fencing）"
            @keydown="onInputKey"
          />
          <button class="esc" @click="toggle(false)">esc</button>
        </div>

        <div v-if="!q.trim()" class="hintbox">
          <p>输入关键词开始搜索。共收录 {{ docs.length }} 篇内容。</p>
          <p class="tiny">↑↓ 选择 · Enter 打开 · Esc 关闭</p>
        </div>

        <ul v-else-if="results.length" class="results">
          <li
            v-for="(r, i) in results"
            :key="r.doc.url"
            :class="{ active: i === active }"
            @mouseenter="active = i"
            @click="goto(i)"
          >
            <div class="row">
              <span class="kind">{{ r.doc.kind === 'case' ? r.doc.id : r.doc.id }}</span>
              <span class="meta">{{ r.doc.meta }}</span>
            </div>
            <p class="title">{{ r.doc.title }}</p>
            <p v-if="r.snippet" class="snip">{{ r.snippet }}</p>
          </li>
        </ul>
        <p v-else class="empty">没有匹配。试试更短的关键词。</p>
      </div>
    </div>
  </Teleport>
  </div>
</template>

<style scoped>
.sb-root { display: flex; }
.trigger {
  display: flex; align-items: center; gap: 6px; font: inherit; font-size: 13px;
  height: 34px; padding: 0 10px; border-radius: 9px; cursor: pointer;
  border: 1px solid var(--line); background: #fff; color: var(--ink-2);
}
.trigger:hover { border-color: var(--line-2); color: var(--ink); }
.trigger kbd {
  font-family: var(--mono); font-size: 10.5px; color: var(--ink-3);
  border: 1px solid var(--line); border-radius: 4px; padding: 0 4px;
}
@media (max-width: 900px) { .lbl, .trigger kbd { display: none; } }

.overlay {
  position: fixed; inset: 0; z-index: 200; background: rgba(23, 19, 16, .38);
  backdrop-filter: blur(3px); display: flex; justify-content: center; padding-top: 12vh;
}
.box {
  width: min(680px, calc(100vw - 32px)); max-height: 66vh; display: flex; flex-direction: column;
  background: var(--paper); border: 1px solid var(--line-2); border-radius: 14px;
  box-shadow: 0 18px 48px rgba(23, 19, 16, .22); overflow: hidden;
}
.inputrow { display: flex; align-items: center; gap: 10px; padding: 14px 16px; border-bottom: 1px solid var(--line); color: var(--ink-3); }
.inputrow input {
  flex: 1; font: inherit; font-size: 15.5px; border: 0; outline: 0; background: transparent; color: var(--ink);
}
.esc { font-family: var(--mono); font-size: 11px; color: var(--ink-3); border: 1px solid var(--line); background: #fff; border-radius: 5px; padding: 2px 6px; cursor: pointer; }

.hintbox { padding: 18px 18px 22px; font-size: 13.5px; color: var(--ink-3); }
.tiny { font-size: 12px; margin-top: 6px; }

.results { list-style: none; margin: 0; padding: 6px; overflow-y: auto; }
.results li { padding: 10px 12px; border-radius: 9px; cursor: pointer; }
.results li.active { background: #fff; box-shadow: 0 1px 3px rgba(23,19,16,.08); }
.row { display: flex; gap: 8px; align-items: center; font-size: 11.5px; font-family: var(--mono); color: var(--ink-3); }
.kind { color: var(--accent); }
.title { font-family: var(--serif); font-size: 15.5px; margin: 4px 0 2px; color: var(--ink); }
.snip { font-size: 12.5px; color: var(--ink-3); margin: 0; line-height: 1.5; }
.empty { padding: 20px; font-size: 13.5px; color: var(--ink-3); }
</style>
