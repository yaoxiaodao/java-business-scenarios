<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import { marked } from 'marked';
import DOMPurify from 'dompurify';
import { apiBase } from '../lib/account';

interface PublicCase {
  slug: string; title: string; angle: string; layer: string; type: string;
  principles: string[]; readme: string; questions: string;
  author: string; updatedAt: string;
}

const slug = ref('');
const data = ref<PublicCase | null>(null);
const state = ref<'loading' | 'ok' | 'missing' | 'err'>('loading');
const errText = ref('');
const copied = ref(false);
const reported = ref('');
const reportBusy = ref(false);

const clean = (s: string) => DOMPurify.sanitize(marked.parse(s ?? '', { async: false }) as string);
const rendered = computed(() => (data.value ? clean(data.value.readme) : ''));
const renderedQ = computed(() => (data.value ? clean(data.value.questions) : ''));
const link = computed(() => location.href);

onMounted(async () => {
  slug.value = new URLSearchParams(location.search).get('slug') ?? '';
  if (!slug.value) { state.value = 'missing'; return; }
  try {
    const res = await fetch(`${apiBase()}/api/public/shared/${encodeURIComponent(slug.value)}`);
    if (res.status === 404) { state.value = 'missing'; return; }
    if (!res.ok) { errText.value = `HTTP ${res.status}`; state.value = 'err'; return; }
    data.value = (await res.json()) as PublicCase;
    state.value = 'ok';
    document.title = `${data.value.title} · 用户分享的案例`;
  } catch (e) {
    errText.value = `连不上后端（${apiBase()}）。本地需要先启动 server/ 里的 Spring Boot。`;
    state.value = 'err';
  }
});

async function copyLink() {
  try { await navigator.clipboard.writeText(link.value); copied.value = true; setTimeout(() => (copied.value = false), 1500); } catch { /* ignore */ }
}

async function report() {
  if (reportBusy.value) return;
  const reason = prompt('举报原因（可不填）：') ?? '';
  reportBusy.value = true;
  try {
    await fetch(`${apiBase()}/api/public/shared/${encodeURIComponent(slug.value)}/report`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ reason: reason.slice(0, 500) }),
    });
    reported.value = '已收到举报，谢谢';
  } catch {
    reported.value = '举报失败（后端没响应）';
  } finally {
    reportBusy.value = false;
  }
}
</script>

<template>
  <div class="share">
    <div v-if="state === 'loading'" class="card muted">正在读取分享…</div>

    <div v-else-if="state === 'missing'" class="card">
      <b>这个分享链接不存在或已被撤销</b>
      <p class="small muted">分享链接是随机生成且可以随时撤销的，如果作者取消了分享，这里会打不开。</p>
      <a class="btn" :href="`/`">回站点首页</a>
    </div>

    <div v-else-if="state === 'err'" class="card">
      <b>打不开分享内容</b>
      <p class="small muted">{{ errText }}</p>
    </div>

    <template v-else-if="data">
      <p class="kicker">用户分享的案例 · 仅链接可见</p>
      <h1>{{ data.title }}</h1>
      <p class="angle">{{ data.angle }}</p>
      <div class="row meta">
        <span class="tag">{{ data.type }}</span>
        <span class="tag">{{ data.layer }}</span>
        <span v-for="p in data.principles" :key="p" class="tag pr">{{ p }}</span>
        <span class="small muted" style="margin-left: auto">
          {{ data.author }} · 更新于 {{ data.updatedAt.slice(0, 16).replace('T', ' ') }}
        </span>
      </div>

      <div class="row actions">
        <button class="btn ghost sm" @click="copyLink">{{ copied ? '已复制 ✓' : '复制链接' }}</button>
        <button class="btn ghost sm" :disabled="reportBusy" @click="report">举报</button>
        <span v-if="reported" class="small muted">{{ reported }}</span>
      </div>

      <section class="card md" v-html="rendered" />
      <details class="card" open>
        <summary>附带的自测题与参考答案</summary>
        <div class="md" v-html="renderedQ" />
      </details>

      <p class="small muted foot">
        这是用户用「AI 拆解」生成后分享出来的案例，<strong>不是站内正式收录</strong>。
        想看成体系的正式案例，回 <a href="/cases">案例库</a>。
      </p>
    </template>
  </div>
</template>

<style scoped>
.share { max-width: 900px; }
.card { background: #fff; border: 1px solid var(--line); border-radius: 14px; padding: 20px 24px; margin-bottom: 14px; }
.kicker { font-family: var(--mono); font-size: 11.5px; letter-spacing: .16em; text-transform: uppercase; color: var(--accent); margin: 0 0 8px; }
h1 { margin: 0 0 6px; }
.angle { color: var(--ink-2); margin: 0 0 10px; }
.meta { margin-bottom: 10px; }
.tag { font-family: var(--mono); font-size: 11.5px; padding: 2px 8px; border-radius: 6px; background: var(--paper-2); border: 1px solid var(--line); color: var(--ink-2); }
.tag.pr { background: var(--accent-soft); border-color: #eccdbd; color: var(--accent); }
.actions { margin-bottom: 12px; }
details.card > summary { cursor: pointer; font-weight: 600; font-size: 14px; color: var(--accent); }
.md :deep(h1) { font-size: 22px; }
.md :deep(h2) { font-size: 19px; margin: 22px 0 8px; padding-left: 10px; border-left: 3px solid var(--accent); }
.md :deep(table) { border-collapse: collapse; width: 100%; font-size: 13.5px; margin: 12px 0; }
.md :deep(th), .md :deep(td) { border: 1px solid var(--line); padding: 6px 9px; }
.md :deep(blockquote) { margin: 12px 0; padding: 10px 14px; background: var(--accent-soft); border-left: 3px solid var(--accent); border-radius: 0 8px 8px 0; }
.md :deep(code) { font-family: var(--mono); font-size: .88em; background: var(--paper-3); padding: 1px 5px; border-radius: 4px; }
.md :deep(pre) { background: #221c15; color: #f2ead9; padding: 12px 14px; border-radius: 9px; overflow-x: auto; }
.md :deep(details) { border: 1px solid var(--line-2); border-radius: 9px; padding: 8px 12px; margin: 10px 0; background: var(--paper); }
.foot { margin-top: 6px; }
</style>
