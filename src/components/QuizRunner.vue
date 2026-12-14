<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch } from 'vue';
import type { QuizSection } from '../lib/questions';
import type { AnswerRef } from '../lib/answers';
import { addBreakpoint, saveQuizResult } from '../lib/store';

const props = defineProps<{
  slug: string;
  title: string;
  sections: QuizSection[];
  answerMap: Record<string, AnswerRef>;
}>();

type Answer = 'ok' | 'stuck';

const filter = ref<'ALL' | string>('ALL');
const idx = ref(0);
const answers = ref<Record<string, Answer>>({});
const savedNotice = ref('');
const seconds = ref(30);
const running = ref(false);
let timer: number | undefined;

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
const currentAnswer = computed(() =>
  current.value ? props.answerMap[current.value.letter] : undefined,
);
const lastAnswer = computed(() => {
  const q = items.value[idx.value - 1];
  return q ? props.answerMap[q.letter] : undefined;
});

function stopTimer() {
  if (timer) window.clearInterval(timer);
  timer = undefined;
  running.value = false;
}

function startTimer() {
  stopTimer();
  seconds.value = 30;
  running.value = true;
  timer = window.setInterval(() => {
    seconds.value -= 1;
    if (seconds.value <= 0) stopTimer();
  }, 1000);
}

watch(idx, () => {
  stopTimer();
  seconds.value = 30;
});

watch(filter, () => {
  idx.value = 0;
  answers.value = {};
  savedNotice.value = '';
  stopTimer();
});

onMounted(() => stopTimer());
onUnmounted(() => stopTimer());

function answer(v: Answer) {
  const q = current.value;
  if (!q) return;
  answers.value = { ...answers.value, [q.qid]: v };
  stopTimer();

  if (v === 'stuck') {
    const ref0 = props.answerMap[q.letter];
    addBreakpoint({
      slug: props.slug,
      caseTitle: props.title,
      letter: q.letter,
      label: q.label,
      qid: q.qid,
      text: q.text,
      answerHref: ref0?.href,
      answerLabel: ref0?.label,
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
  stopTimer();
  seconds.value = 30;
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

      <div class="hintrow">
        <button class="timerbtn" :class="{ run: running, zero: seconds === 0 }" @click="startTimer">
          <template v-if="running">⏱ {{ seconds }}s</template>
          <template v-else-if="seconds === 0">⏱ 时间到</template>
          <template v-else>⏱ 开始 30 秒口述</template>
        </button>
        <span class="hint">答不出就点「卡住了」——它会连同「答案在哪一节」一起记进断点清单。</span>
      </div>

      <div class="actions">
        <button class="btn good" @click="answer('ok')">答上来了</button>
        <button class="btn danger" @click="answer('stuck')">卡住了</button>
      </div>

      <p v-if="savedNotice" class="notice">
        {{ savedNotice }}
        <a v-if="currentAnswer" :href="currentAnswer.href">去读答案：{{ currentAnswer.label }}</a>
        <a v-else :href="`/cases/${slug}`">回去读原文</a>
      </p>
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
            <a v-if="answerMap[q.letter]" class="fix" :href="answerMap[q.letter].href">
              补：{{ answerMap[q.letter].label }}
            </a>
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
.quiz { max-width: 820px; }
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
.qtext { font-family: var(--serif); font-size: 21px; line-height: 1.55; margin: 8px 0 16px; }

.hintrow { display: flex; gap: 12px; align-items: center; flex-wrap: wrap; border-top: 1px dashed var(--line); padding-top: 14px; }
.timerbtn {
  font: inherit; font-family: var(--mono); font-size: 13px; padding: 6px 12px;
  border-radius: 8px; border: 1px solid var(--line-2); background: #fff; color: var(--ink-2);
  cursor: pointer; white-space: nowrap;
}
.timerbtn.run { background: var(--warn-soft); border-color: #e6d4a8; color: var(--warn); }
.timerbtn.zero { background: var(--accent-soft); border-color: #eccdbd; color: var(--accent); }
.hint { font-size: 13px; color: var(--ink-3); flex: 1; min-width: 220px; }

.actions { display: flex; gap: 10px; flex-wrap: wrap; margin-top: 18px; }
.btn.good { background: var(--good); border-color: var(--good); }
.btn.danger { background: transparent; color: var(--accent); border-color: var(--accent); }
.notice { font-size: 13px; color: var(--accent); margin: 12px 0 0; display: flex; gap: 10px; flex-wrap: wrap; }
.notice a { font-weight: 600; }
.sectiondesc { font-size: 13px; color: var(--ink-3); margin: 12px 0 0; }
.done h3 { margin: 4px 0 16px; }
.stuckbox { background: var(--paper-2); border-radius: 10px; padding: 14px 18px; }
.stuckbox ul { margin: 8px 0 0; padding-left: 0; list-style: none; }
.stuckbox li { font-size: 14px; margin: 10px 0; }
.fix { font-size: 12.5px; margin-left: 6px; white-space: nowrap; }
</style>
