<script setup lang="ts">
import { u } from '../lib/paths';
import { computed, onMounted, ref } from 'vue';
import { dueBreakpoints, getBreakpoints, getProgress, type Breakpoint } from '../lib/store';

interface Item {
  id: string;
  slug: string;
  title: string;
  type: string;
  typeLabel: string;
  layer: string;
  layerLabel: string;
}

const props = defineProps<{ items: Item[] }>();

const ready = ref(false);
const readSlugs = ref<string[]>([]);
const quizSlugs = ref<string[]>([]);
const bps = ref<Breakpoint[]>([]);

onMounted(() => {
  const prog = getProgress();
  readSlugs.value = Object.entries(prog).filter(([, v]) => v.readAt).map(([k]) => k);
  quizSlugs.value = Object.entries(prog).filter(([, v]) => v.quiz).map(([k]) => k);
  bps.value = getBreakpoints();
  ready.value = true;
});

const openBps = computed(() => bps.value.filter((b) => b.status === 'open'));
const due = computed(() => dueBreakpoints());

function stat(filterFn: (i: Item) => boolean) {
  const list = props.items.filter(filterFn);
  const read = list.filter((i) => readSlugs.value.includes(i.slug)).length;
  const quiz = list.filter((i) => quizSlugs.value.includes(i.slug)).length;
  return { total: list.length, read, quiz, pct: list.length ? Math.round((read / list.length) * 100) : 0 };
}

const overall = computed(() => stat(() => true));

const byType = computed(() => {
  const map = new Map<string, { label: string; s: ReturnType<typeof stat> }>();
  for (const i of props.items) {
    if (!map.has(i.type)) map.set(i.type, { label: i.typeLabel, s: null as never });
  }
  return [...map.entries()].map(([type, v]) => ({ type, label: v.label, s: stat((i) => i.type === type) }));
});

const byLayer = computed(() => {
  const seen = new Map<string, string>();
  for (const i of props.items) seen.set(i.layer, i.layerLabel);
  return [...seen.entries()]
    .map(([layer, label]) => ({ layer, label, s: stat((i) => i.layer === layer) }))
    .sort((a, b) => b.s.total - a.s.total);
});

/** 断点按案例聚合，直接给出"去补"入口 */
const bpGroups = computed(() => {
  const map = new Map<string, { title: string; items: Breakpoint[] }>();
  for (const b of openBps.value) {
    if (!map.has(b.slug)) map.set(b.slug, { title: b.caseTitle, items: [] });
    map.get(b.slug)!.items.push(b);
  }
  return [...map.entries()].map(([slug, v]) => ({ slug, ...v }));
});

const nextHref = computed(() => {
  if (due.value.length) return u('/breakpoints');
  if (openBps.value.length) return u('/breakpoints');
  const unread = props.items.find((i) => !readSlugs.value.includes(i.slug));
  if (unread) return u(`/cases/${unread.slug}`);
  const unquizzed = props.items.find((i) => !quizSlugs.value.includes(i.slug));
  if (unquizzed) return u(`/cases/${unquizzed.slug}/quiz`);
  return u('/coverage');
});
</script>

<template>
  <div v-if="ready">
    <div class="stats">
      <div><b>{{ overall.read }}</b><span>已精读 / {{ overall.total }}</span></div>
      <div><b>{{ overall.quiz }}</b><span>已自测 / {{ overall.total }}</span></div>
      <div><b class="warn">{{ due.length }}</b><span>今天该复习</span></div>
      <div><b>{{ openBps.length }}</b><span>未清断点</span></div>
      <div><b>{{ bps.length - openBps.length }}</b><span>已清断点</span></div>
    </div>

    <div class="hero">
      <p class="kicker">下一步只做这一件</p>
      <a class="heroLink" :href="nextHref">
        {{ due.length ? `先复习今天到期的 ${due.length} 题` : openBps.length ? `先清 ${openBps.length} 个断点` : '继续未读的案例' }}
      </a>
      <p class="heroWhy">
        {{ due.length
          ? '间隔重复：到期就复习，成功则间隔拉长（1→3→7→15 天）。过期不练，之前的投入会衰减。'
          : openBps.length
            ? '断点是唯一复习入口。别开新案例，先把这几十道口述出来。'
            : '按类型交错推进：设计题 → 排查题 → 陷阱题 → 建模题。' }}
      </p>
    </div>

    <h2>按题型</h2>
    <div class="bars">
      <div v-for="g in byType" :key="g.type" class="bar">
        <div class="row">
          <span class="name">{{ g.label }}</span>
          <span class="num">{{ g.s.read }} / {{ g.s.total }} · 自测 {{ g.s.quiz }}</span>
        </div>
        <div class="track"><span :style="{ width: g.s.pct + '%' }" /></div>
      </div>
    </div>

    <h2>按维度</h2>
    <div class="bars">
      <div v-for="g in byLayer" :key="g.layer" class="bar">
        <div class="row">
          <span class="name">{{ g.label }}</span>
          <span class="num">{{ g.s.read }} / {{ g.s.total }}</span>
        </div>
        <div class="track"><span :style="{ width: g.s.pct + '%' }" /></div>
      </div>
    </div>

    <h2>今天该复习</h2>
    <p v-if="!due.length" class="empty">今天没有到期的断点。系统会在 1 / 3 / 7 / 15 / 30 / 60 天后提醒你。</p>
    <ul v-else class="due">
      <li v-for="b in due" :key="b.id">
        <span class="qid">{{ b.qid }}</span>
        <span class="qtext">{{ b.text }}</span>
        <a v-if="b.answerHref" class="fix" :href="u(b.answerHref)">去补：{{ b.answerLabel }}</a>
        <a v-else class="fix" :href="u(`/cases/${b.slug}`)">回读原文</a>
      </li>
    </ul>
    <p v-if="due.length" class="small"><a :href="u('/breakpoints')">进入复习模式 →</a></p>

    <h2>未清断点（按案例）</h2>
    <p v-if="!bpGroups.length" class="empty">
      还没有断点。去 <a :href="u('/cases')">案例库</a> 做一次自测，答不出的会自动记进来。
    </p>
    <div v-for="g in bpGroups" :key="g.slug" class="bpgroup">
      <div class="row">
        <a class="bpTitle" :href="u(`/cases/${g.slug}`)">{{ g.title }}</a>
        <span class="num">{{ g.items.length }} 个</span>
      </div>
      <ul>
        <li v-for="b in g.items" :key="b.id">
          <span class="qid">{{ b.qid }}</span>
          <span class="qtext">{{ b.text }}</span>
          <a v-if="b.answerHref" class="fix" :href="u(b.answerHref)">补：{{ b.answerLabel }}</a>
          <a v-else class="fix" :href="u(`/cases/${g.slug}`)">回读原文</a>
        </li>
      </ul>
    </div>
  </div>
  <p v-else class="empty">读取本地进度…</p>
</template>

<style scoped>
.stats { display: grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); gap: 12px; margin-bottom: 22px; }
.stats div { background: #fff; border: 1px solid var(--line); border-radius: 11px; padding: 14px 16px; }
.stats b { display: block; font-family: var(--serif); font-size: 26px; line-height: 1.2; }
.stats b.warn { color: var(--accent); }
.stats span { font-size: 12.5px; color: var(--ink-3); }

.hero { background: #fff; border: 1px solid var(--line); border-radius: 14px; padding: 22px 24px; margin-bottom: 34px; }
.kicker { font-family: var(--mono); font-size: 11.5px; letter-spacing: .14em; text-transform: uppercase; color: var(--accent); margin: 0 0 8px; }
.heroLink { display: inline-block; font-family: var(--serif); font-size: 22px; color: var(--ink); border-bottom: 2px solid var(--accent); padding-bottom: 2px; }
.heroWhy { color: var(--ink-2); font-size: 14px; margin: 12px 0 0; }

.bars { display: flex; flex-direction: column; gap: 10px; margin-bottom: 30px; }
.row { display: flex; justify-content: space-between; align-items: baseline; gap: 10px; }
.name { font-size: 14px; }
.num { font-family: var(--mono); font-size: 11.5px; color: var(--ink-3); }
.track { height: 6px; background: var(--paper-3); border-radius: 3px; margin-top: 5px; overflow: hidden; }
.track span { display: block; height: 100%; background: linear-gradient(90deg, var(--accent-2), var(--accent)); }

.empty { color: var(--ink-3); font-size: 14px; background: var(--paper-2); padding: 16px 18px; border-radius: 10px; }
.due { list-style: none; padding: 0; margin: 10px 0 6px; }
.due li { font-size: 13.5px; padding: 8px 0; border-bottom: 1px dashed var(--line); }
.bpgroup { background: #fff; border: 1px solid var(--line); border-radius: 11px; padding: 14px 18px; margin-bottom: 12px; }
.bpTitle { font-family: var(--serif); font-size: 15px; color: var(--ink); border: 0; }
.bpTitle:hover { color: var(--accent); }
.bpgroup ul { list-style: none; padding: 0; margin: 10px 0 0; }
.bpgroup li { font-size: 13.5px; padding: 6px 0; border-top: 1px dashed var(--line); }
.qid { font-family: var(--mono); font-size: 11.5px; color: var(--accent); margin-right: 6px; }
.qtext { color: var(--ink-2); }
.fix { font-size: 12.5px; margin-left: 8px; white-space: nowrap; }
</style>
