<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue';
import type { QuizSection } from '../lib/questions';
import { addBreakpoint, saveQuizResult } from '../lib/store';

const props = defineProps<{ slug: string; title: string; sections: QuizSection[] }>();

type Answer = 'ok' | 'stuck';

const filter = ref<'ALL' | string>('ALL');
const idx = ref(0);
const answers = ref<Record<string, Answer>>({});
const savedNotice = ref('');

const all = computed(() =>
  props.sections.flatMap((s) =>
    s.items.map((text, i) => ({
      letter: s.letter,
      label: s.label,
      qid: `${s.letter}${i + 1}`,
      text: text.replace(/`/g, ''),
    })),
  ),
);

const items = computed(() =>
  filter.value === 'ALL' ? all.value : all.value.filter((q) => q.letter === filter.value),
);

const total = computed(() => items.value.length);
const current = computed(() => (idx.value < total.value ? items.value[idx.value] : null));
const finished = computed(() => total.value > 0 && idx.value >= total.value);
const okList = computed(() => items.value.filter((q) => answers.value[q.qid] === 'ok'));
const stuckList = computed(() => items.value.filter((q) => answers.value[q.qid] === 'stuck'));
const pct = computed(() => (total.value === 0 ? 0 : Math.round((idx.value / total.value) * 100)));
const currentSection = computed(() =>
  props.sections.find((s) => s.letter === current.value?.letter),
);

watch(filter, () => {
  idx.value = 0;
  answers.value = {};
  savedNotice.value = '';
});

function answer(v: Answer) {
  const q = current.value;
  if (!q) return;
  answers.value = { ...answers.value, [q.qid]: v };

  if (v === 'stuck') {
    addBreakpoint({
      slug: props.slug,
      caseTitle: props.title,
      letter: q.letter,
      label: q.label,
      qid: q.qid,
      text: q.text,
    });
    savedNotice.value = `已记入断点清单：${q.qid}`;
  } else {
    savedNotice.value = '';
  }

  if (idx.value + 1 >= total.value) {
    const stuck = items.value.filter((x) => answers.value[x.qid] === 'stuck').length;
    saveQuizResult(props.slug, total.value, stuck);
    idx.value = total.value;
  } else {
    idx.value += 1;
  }
}

function restart() {
  idx.value = 0;
  answers.value = {};
  savedNotice.value = '';
}
</script>

<template>
  <div class="quiz">
    <div class="bar">
      <div class="tabs">
        <button :class="{ on: filter === 'ALL' }" @click="filter = 'ALL'">
          全部 {{ all.length }}
        </button>
        <button
          v-for="s in sections"
          :key="s.letter"
          :class="{ on: filter === s.letter }"
          @click="filter = s.letter"
        >
          {{ s.letter }} · {{ s.label }} {{ s.items.length }}
        </button>
      </div>
      <div class="progress"><span :style="{ width: pct + '%' }" /></div>
    </div>

    <div v-if="!finished && current" class="qcard">
      <div class="qmeta">
        <span class="qid">{{ current.qid }}</span>
        <span class="qlabel">{{ current.label }}</span>
        <span class="qcount">{{ idx + 1 }} / {{ total }}</span>
      </div>
      <p class="qtext">{{ current.text }}</p>
      <p class="hint">
        合上原文，先口述 30 秒再点。答不出就点「卡住了」——它会被写进断点清单，这才是这次练习的产出。
      </p>
      <div class="actions">
        <button class="btn good" @click="answer('ok')">答上来了</button>
        <button class="btn danger" @click="answer('stuck')">卡住了</button>
      </div>
      <p v-if="savedNotice" class="notice">{{ savedNotice }}</p>
      <p v-else-if="currentSection" class="sectiondesc">本组：{{ currentSection.desc }}</p>
    </div>

    <div v-else-if="finished" class="qcard done">
      <p class="kicker">本轮完成</p>
      <h3>{{ okList.length }} / {{ total }} 答上来了，{{ stuckList.length }} 个断点已记录</h3>
      <div v-if="stuckList.length" class="stuckbox">
        <p class="small muted">这些题现在还不能口述——它们就是下次复习的唯一入口：</p>
        <ul>
          <li v-for="q in stuckList" :key="q.qid">
            <span class="qid">{{ q.qid }}</span> {{ q.text }}
          </li>
        </ul>
      </div>
      <div class="actions">
        <a class="btn" :href="`/cases/${slug}`">回读原文</a>
        <a class="btn ghost" href="/breakpoints">去断点清单</a>
        <button class="btn ghost" @click="restart">再测一遍</button>
      </div>
    </div>

    <div v-else class="qcard"><p class="muted">这一组没有整理出题目。</p></div>
  </div>
</template>

<style scoped>
.quiz { max-width: 800px; }
.bar { margin-bottom: 22px; }
.tabs { display: flex; gap: 6px; flex-wrap: wrap; margin-bottom: 12px; }
.tabs button {
  font: inherit; font-size: 13px; padding: 5px 11px; border-radius: 999px;
  border: 1px solid var(--line); background: #fff; color: var(--ink-2); cursor: pointer;
}
.tabs button.on { background: var(--ink); color: var(--paper); border-color: var(--ink); }
.progress { height: 3px; background: var(--paper-3); border-radius: 2px; overflow: hidden; }
.progress span { display: block; height: 100%; background: var(--accent); transition: width .25s; }

.qcard { background: #fff; border: 1px solid var(--line); border-radius: 14px; padding: 26px 28px; }
.qmeta { display: flex; align-items: center; gap: 10px; margin-bottom: 12px; }
.qid { font-family: var(--mono); font-size: 12px; background: var(--accent-soft); color: var(--accent); padding: 2px 8px; border-radius: 5px; }
.qlabel { font-size: 13px; color: var(--ink-3); }
.qcount { margin-left: auto; font-family: var(--mono); font-size: 12px; color: var(--ink-3); }
.qtext { font-family: var(--serif); font-size: 21px; line-height: 1.55; margin: 8px 0 14px; }
.hint { font-size: 13px; color: var(--ink-3); border-top: 1px dashed var(--line); padding-top: 12px; }
.actions { display: flex; gap: 10px; flex-wrap: wrap; margin-top: 18px; }
.btn.good { background: var(--good); border-color: var(--good); }
.btn.danger { background: transparent; color: var(--accent); border-color: var(--accent); }
.notice { font-size: 13px; color: var(--accent); margin: 12px 0 0; }
.sectiondesc { font-size: 13px; color: var(--ink-3); margin: 12px 0 0; }
.done h3 { margin: 4px 0 16px; }
.stuckbox { background: var(--paper-2); border-radius: 10px; padding: 14px 18px; }
.stuckbox ul { margin: 8px 0 0; padding-left: 0; list-style: none; }
.stuckbox li { font-size: 14px; margin: 8px 0; }
</style>
