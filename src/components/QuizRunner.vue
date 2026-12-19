<script setup lang="ts">
import { u } from '../lib/paths';
import { computed, onMounted, onUnmounted, ref, watch } from 'vue';
import type { QuizSection, QuizQuestion } from '../lib/questions';
import type { AnswerRef } from '../lib/answers';
import { addBreakpoint, saveQuizResult } from '../lib/store';

const props = defineProps<{
  slug: string;
  title: string;
  sections: QuizSection[];
  answerMap: Record<string, AnswerRef>;
  /** 返回原文的地址（「我的案例」里用它指回 /my-cases） */
  backHref?: string;
}>();

type Answer = 'ok' | 'stuck';

interface FlatQ extends QuizQuestion {
  letter: string;
  label: string;
}

const filter = ref<'ALL' | string>('ALL');
const idx = ref(0);
const answers = ref<Record<string, Answer>>({});
const savedNotice = ref('');
const seconds = ref(30);
const running = ref(false);
const showAnswer = ref(false);
let timer: number | undefined;

const all = computed<FlatQ[]>(() =>
  props.sections.flatMap((s) =>
    s.items.map((it) => ({ ...it, letter: s.letter, label: s.label })),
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
const currentAnswerRef = computed(() =>
  current.value ? props.answerMap[current.value.letter] : undefined,
);
const hasWrittenAnswer = computed(() => Boolean(current.value?.answer?.trim()));

/* ---------- 参考答案：极简 markdown（加粗 / 行内代码 / 列表） ---------- */
function escapeHtml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}
function inline(s: string): string {
  return escapeHtml(s)
    .replace(/`([^`]+)`/g, '<code>$1</code>')
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
}
function renderAnswer(md: string): string {
  if (!md) return '';
  const out: string[] = [];
  let para: string[] = [];
  let list: string[] = [];
  let listTag = 'ul';

  const flushPara = () => {
    if (para.length) {
      out.push(`<p>${para.map(inline).join('<br>')}</p>`);
      para = [];
    }
  };
  const flushList = () => {
    if (list.length) {
      out.push(`<${listTag}>${list.map((l) => `<li>${inline(l)}</li>`).join('')}</${listTag}>`);
      list = [];
    }
  };

  for (const rawLine of md.split('\n')) {
    const line = rawLine.trim();
    if (!line) {
      flushPara();
      flushList();
      continue;
    }
    const bullet = line.match(/^([-*])\s+(.+)$/);
    const ordered = line.match(/^(\d+)\.\s+(.+)$/);
    if (bullet || ordered) {
      flushPara();
      const tag = bullet ? 'ul' : 'ol';
      if (list.length && tag !== listTag) flushList();
      listTag = tag;
      list.push((bullet ? bullet[2] : ordered![2]).trim());
      continue;
    }
    flushList();
    para.push(line);
  }
  flushPara();
  flushList();
  return out.join('');
}

/* ---------- 计时 ---------- */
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
  showAnswer.value = false;
});
watch(filter, () => {
  idx.value = 0;
  answers.value = {};
  savedNotice.value = '';
  showAnswer.value = false;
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
      answerHref: ref0?.href ?? props.backHref,
      answerLabel: ref0?.label ?? (props.backHref ? '回我的案例' : undefined),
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
  showAnswer.value = false;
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
      <p class="qtext" v-html="inline(current.text)" />

      <div class="hintrow">
        <button class="timerbtn" :class="{ run: running, zero: seconds === 0 }" @click="startTimer">
          <template v-if="running">⏱ {{ seconds }}s</template>
          <template v-else-if="seconds === 0">⏱ 时间到</template>
          <template v-else>⏱ 开始 30 秒口述</template>
        </button>
        <span class="hint">先自己口述，再和参考答案对照。答不出就点「卡住了」。</span>
      </div>

      <div class="actions">
        <button class="btn good" @click="answer('ok')">答上来了</button>
        <button class="btn danger" @click="answer('stuck')">卡住了</button>
        <button
          v-if="hasWrittenAnswer"
          class="btn ghost ansbtn"
          :aria-expanded="showAnswer"
          @click="showAnswer = !showAnswer"
        >
          {{ showAnswer ? '收起参考答案 ▴' : '看参考答案 ▾' }}
        </button>
      </div>

      <div v-if="hasWrittenAnswer" class="answerbox">
        <div v-if="showAnswer" class="answerbody">
          <p class="alabel">参考答案</p>
          <div class="amsg" v-html="renderAnswer(current.answer)" />
          <p v-if="currentAnswerRef" class="agoto">
            想看完整推导：<a :href="currentAnswerRef.href">{{ currentAnswerRef.label }}</a>
          </p>
        </div>
        <p v-else class="answerhint">
          提示：先口述一遍再展开——直接看答案会让「感觉懂了」代替「能说出来」。
        </p>
      </div>

      <p v-if="savedNotice" class="notice">
        {{ savedNotice }}
        <a v-if="currentAnswerRef" :href="currentAnswerRef.href">去读答案：{{ currentAnswerRef.label }}</a>
        <a v-else :href="backHref ?? u(`/cases/${slug}`)">回去读原文</a>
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
            <span class="qid">{{ q.qid }}</span> <span v-html="inline(q.text)" />
            <a v-if="answerMap[q.letter]" class="fix" :href="answerMap[q.letter].href">
              补：{{ answerMap[q.letter].label }}
            </a>
          </li>
        </ul>
      </div>
      <div class="actions">
        <a class="btn" :href="backHref ?? u(`/cases/${slug}`)">回读原文</a>
        <a class="btn ghost" :href="u('/breakpoints')">去断点清单</a>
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
.qtext :deep(strong) { background: linear-gradient(180deg, transparent 58%, var(--marker) 58%, var(--marker) 92%, transparent 92%); }
.qtext :deep(code) { font-family: var(--mono); font-size: .82em; background: var(--paper-2); padding: 2px 6px; border-radius: 5px; border: 1px solid var(--line); }

.hintrow { display: flex; gap: 12px; align-items: center; flex-wrap: wrap; border-top: 1px dashed var(--line); padding-top: 14px; }
.timerbtn {
  font: inherit; font-family: var(--mono); font-size: 13px; padding: 6px 12px;
  border-radius: 8px; border: 1px solid var(--line-2); background: #fff; color: var(--ink-2);
  cursor: pointer; white-space: nowrap;
}
.timerbtn.run { background: var(--warn-soft); border-color: #e6d4a8; color: var(--warn); }
.timerbtn.zero { background: var(--accent-soft); border-color: #eccdbd; color: var(--accent); }
.hint { font-size: 13px; color: var(--ink-3); flex: 1; min-width: 220px; }

.actions { display: flex; gap: 10px; flex-wrap: wrap; margin-top: 18px; align-items: center; }
.btn.good { background: var(--good); border-color: var(--good); }
.btn.danger { background: transparent; color: var(--accent); border-color: var(--accent); }
.ansbtn { margin-left: auto; font-size: 13px; padding: 7px 13px; }

.answerbox { margin-top: 16px; border: 1px solid var(--line); border-radius: 10px; background: var(--paper-2); padding: 12px 16px; }
.answerhint { margin: 0; font-size: 12.5px; color: var(--ink-3); }
.answerbody { animation: fade .18s ease; }
.alabel { margin: 0 0 8px; font-family: var(--mono); font-size: 11px; letter-spacing: .12em; text-transform: uppercase; color: var(--accent); }
.amsg :deep(p) { margin: 6px 0; font-size: 14.5px; line-height: 1.7; color: var(--ink); }
.amsg :deep(ul), .amsg :deep(ol) { margin: 6px 0 6px; padding-left: 20px; font-size: 14px; }
.amsg :deep(li) { margin: 4px 0; }
.amsg :deep(strong) { background: linear-gradient(180deg, transparent 58%, var(--marker) 58%, var(--marker) 92%, transparent 92%); }
.amsg :deep(code) { font-family: var(--mono); font-size: .88em; background: var(--paper-3); padding: 1px 5px; border-radius: 4px; }
.agoto { margin: 10px 0 0; font-size: 12.5px; color: var(--ink-3); }

.notice { font-size: 13px; color: var(--accent); margin: 12px 0 0; display: flex; gap: 10px; flex-wrap: wrap; }
.notice a { font-weight: 600; }
.sectiondesc { font-size: 13px; color: var(--ink-3); margin: 12px 0 0; }
.done h3 { margin: 4px 0 16px; }
.stuckbox { background: var(--paper-2); border-radius: 10px; padding: 14px 18px; }
.stuckbox ul { margin: 8px 0 0; padding-left: 0; list-style: none; }
.stuckbox li { font-size: 14px; margin: 10px 0; }
.fix { font-size: 12.5px; margin-left: 6px; white-space: nowrap; }
@keyframes fade { from { opacity: 0; transform: translateY(-2px); } to { opacity: 1; transform: none; } }
</style>
