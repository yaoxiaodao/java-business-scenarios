<script setup lang="ts">
import { u } from '../lib/paths';
import { computed, onMounted, ref } from 'vue';
import { getBreakpoints, getProgress } from '../lib/store';

interface CaseRef { id: string; slug: string; title: string; stage: 'worked' | 'half' | 'full'; order: number }
const props = defineProps<{ cases: CaseRef[] }>();

interface Action { label: string; href: string; why: string; kind: 'go' | 'read' | 'quiz' }

const ready = ref(false);
const openBps = ref(0);
const readSlugs = ref<string[]>([]);
const quizzedSlugs = ref<string[]>([]);

onMounted(() => {
  const prog = getProgress();
  openBps.value = getBreakpoints().filter((b) => b.status === 'open').length;
  readSlugs.value = Object.entries(prog).filter(([, v]) => v.readAt).map(([k]) => k);
  quizzedSlugs.value = Object.entries(prog).filter(([, v]) => v.quiz).map(([k]) => k);
  ready.value = true;
});

const ordered = computed(() => [...props.cases].sort((a, b) => a.order - b.order));

const next = computed<Action | null>(() => {
  if (!ready.value) return null;
  const first = ordered.value[0];

  if (openBps.value > 0) {
    return {
      label: `先清断点：${openBps.value} 道答不出的题`,
      href: u('/breakpoints'),
      why: '断点是唯一的复习入口。别读新案例，先把这 ' + openBps.value + ' 道口述出来。',
      kind: 'go',
    };
  }
  const unread = ordered.value.find((c) => !readSlugs.value.includes(c.slug));
  if (unread) {
    return {
      label: `精读 ${unread.id} ${unread.title}`,
      href: u(`/cases/${unread.slug}`),
      why: unread.stage === 'worked'
        ? '完整示范：先建立"高水平回答长什么样"的心理模型，别跳。'
        : '这一篇是留白版：先自己推 S4/S5，再对照。',
      kind: 'read',
    };
  }
  const unquizzed = ordered.value.find((c) => !quizzedSlugs.value.includes(c.slug));
  if (unquizzed) {
    return {
      label: `自测 ${unquizzed.id} ${unquizzed.title}`,
      href: u(`/cases/${unquizzed.slug}/quiz`),
      why: '读完立刻自测，比重读有效 2–3 倍。答不出的会自动进断点清单。',
      kind: 'quiz',
    };
  }
  return {
    label: first ? `重测 ${first.id}，或补新案例` : '补新案例',
    href: u(first ? `/cases/${first.slug}/quiz` : '/coverage'),
    why: '本轮已全部走完。看覆盖率视图，找还没被案例实例化的原理。',
    kind: 'go',
  };
});

const doneCount = computed(() =>
  ordered.value.filter(
    (c) => readSlugs.value.includes(c.slug) && quizzedSlugs.value.includes(c.slug),
  ).length,
);
</script>

<template>
  <div class="panel">
    <template v-if="next">
      <p class="kicker">下一步只做这一件</p>
      <a class="action" :href="next.href">{{ next.label }}</a>
      <p class="why">{{ next.why }}</p>
      <div class="stats">
        <span>走完 {{ doneCount }} / {{ cases.length }}</span>
        <span>未清断点 {{ openBps }}</span>
      </div>
    </template>
    <p v-else class="why">读取本地进度中…</p>
  </div>
</template>

<style scoped>
.panel { background: #fff; border: 1px solid var(--line); border-radius: 14px; padding: 24px 26px; }
.kicker { font-family: var(--mono); font-size: 11.5px; letter-spacing: .14em; text-transform: uppercase; color: var(--accent); margin: 0 0 10px; }
.action { display: inline-block; font-family: var(--serif); font-size: 23px; line-height: 1.4; color: var(--ink); border-bottom: 2px solid var(--accent); padding-bottom: 2px; }
.action:hover { color: var(--accent); }
.why { color: var(--ink-2); font-size: 14px; margin: 14px 0 0; }
.stats { display: flex; gap: 18px; margin-top: 18px; padding-top: 14px; border-top: 1px dashed var(--line); font-family: var(--mono); font-size: 12px; color: var(--ink-3); }
</style>
