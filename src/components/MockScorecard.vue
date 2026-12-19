<script setup lang="ts">
import { u } from '../lib/paths';
import { computed, onMounted, ref } from 'vue';
import { RUBRIC, PENALTIES, PENALTY_CAP, scoreOf, levelOf } from '../data/rubric';

interface CaseRef { slug: string; id: string; title: string }
interface Attempt {
  at: number;
  slug: string;
  title: string;
  total: number;
  weakest: string;
  notes: string;
  checked: Record<string, boolean>;
  penalties: Record<string, boolean>;
}

const props = defineProps<{ cases: CaseRef[] }>();

const KEY = 'jbs:mock';
const slug = ref(props.cases[0]?.slug ?? '');
const checked = ref<Record<string, boolean>>({});
const penalties = ref<Record<string, boolean>>({});
const notes = ref('');
const history = ref<Attempt[]>([]);
const ready = ref(false);
const saved = ref('');

const score = computed(() => scoreOf(checked.value, penalties.value));
const level = computed(() => levelOf(score.value.total));
const doneCount = computed(() => RUBRIC.flatMap((s) => s.items).filter((i) => checked.value[i.id]).length);
const totalItems = computed(() => RUBRIC.flatMap((s) => s.items).length);

onMounted(() => {
  try {
    history.value = JSON.parse(localStorage.getItem(KEY) || '[]');
  } catch {
    history.value = [];
  }
  ready.value = true;
});

function toggle(group: Record<string, boolean>, id: string) {
  group[id] = !group[id];
  checked.value = { ...checked.value };
  penalties.value = { ...penalties.value };
}

function save() {
  const c = props.cases.find((x) => x.slug === slug.value);
  const item: Attempt = {
    at: Date.now(),
    slug: slug.value,
    title: c ? `${c.id} ${c.title}` : slug.value,
    total: score.value.total,
    weakest: score.value.weakest.code,
    notes: notes.value.trim(),
    checked: { ...checked.value },
    penalties: { ...penalties.value },
  };
  history.value = [item, ...history.value].slice(0, 30);
  localStorage.setItem(KEY, JSON.stringify(history.value));
  saved.value = `已记录：${item.total} 分（最弱：${item.weakest}）`;
  window.setTimeout(() => (saved.value = ''), 2600);
}

function reset() {
  checked.value = {};
  penalties.value = {};
  notes.value = '';
  saved.value = '';
}

function removeAt(i: number) {
  history.value = history.value.filter((_, k) => k !== i);
  localStorage.setItem(KEY, JSON.stringify(history.value));
}

function fmt(ts: number) {
  const d = new Date(ts);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getMonth() + 1}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

function exportMd() {
  const s = score.value;
  const lines = [
    `# 模拟面试评分 · ${props.cases.find((x) => x.slug === slug.value)?.title ?? ''}`,
    `- 时间：${new Date().toLocaleString()}`,
    `- 总分：**${s.total}**（${levelOf(s.total)}）`,
    '',
    '| 阶段 | 命中 | 得分 |',
    '|---|---|---|',
    ...s.stages.map((st) => `| ${st.code} ${st.title} | ${st.hit}/${st.total} | ${st.pct}% |`),
    '',
    s.weakest.pct < 100 ? `**最弱：${s.weakest.code} ${s.weakest.title}**（${s.weakest.pct}%）` : '**全部达标**',
    '',
    '## 扣分项',
    ...PENALTIES.filter((p) => penalties.value[p.id]).map((p) => `- ${p.text}`),
    penalties.value && Object.values(penalties.value).some(Boolean) ? '' : '- 无',
    '',
    '## 备注',
    notes.value || '（空）',
  ];
  const text = lines.join('\n');
  navigator.clipboard?.writeText(text).then(
    () => {
      saved.value = '已复制 Markdown 到剪贴板';
      window.setTimeout(() => (saved.value = ''), 2400);
    },
    () => {
      saved.value = '复制失败，请手动选择文本';
      window.setTimeout(() => (saved.value = ''), 2400);
    },
  );
}
</script>

<template>
  <div class="mock">
    <div class="topbar2">
      <label>
        选一道题
        <select v-model="slug">
          <option v-for="c in cases" :key="c.slug" :value="c.slug">{{ c.id }} {{ c.title }}</option>
        </select>
      </label>
      <div class="scorebox" :class="{ high: score.total >= 85, mid: score.total >= 70, low: score.total < 50 }">
        <span class="num">{{ score.total }}</span>
        <span class="lvl">{{ level }}</span>
      </div>
    </div>

    <p class="hint">
      先对着 <a :href="u('/playbook/01-45分钟脚本')">45 分钟讲解脚本</a> 讲一遍（掐表），讲完再勾这里。
      已勾 {{ doneCount }} / {{ totalItems }} 项；扣分 <b>{{ score.penalty }}</b>（上限 {{ PENALTY_CAP }}）。
    </p>

    <section v-for="s in RUBRIC" :key="s.id" class="stage">
      <header>
        <span class="code">{{ s.code }}</span>
        <h3>{{ s.title }}</h3>
        <span class="pct" :class="{ weak: doneCount > 0 && score.weakest.id === s.id && score.weakest.pct < 100 }">
          {{ score.stages.find((x) => x.id === s.id)?.pct }}%
        </span>
      </header>
      <ul>
        <li v-for="it in s.items" :key="it.id" :class="{ on: checked[it.id] }" @click="toggle(checked, it.id)">
          <span class="box">{{ checked[it.id] ? '✓' : '' }}</span>
          <span>{{ it.text }}</span>
        </li>
      </ul>
      <p v-if="doneCount > 0 && score.weakest.id === s.id && score.weakest.pct < 100" class="fix">
        最弱一档 → 回去看 <a :href="u(s.fix.href)">{{ s.fix.label }}</a>
      </p>
    </section>

    <section class="stage penalty">
      <header>
        <span class="code">扣分</span>
        <h3>出现即扣 {{ 5 }} 分（最多 -{{ PENALTY_CAP }}）</h3>
      </header>
      <ul>
        <li v-for="p in PENALTIES" :key="p.id" :class="{ on: penalties[p.id] }" @click="toggle(penalties, p.id)">
          <span class="box">{{ penalties[p.id] ? '✕' : '' }}</span>
          <span>{{ p.text }}</span>
        </li>
      </ul>
    </section>

    <section class="notes">
      <label>备注（被问倒的点 / 当时的卡顿）</label>
      <textarea v-model="notes" rows="3" placeholder="例：被问「缓存挂了回源吗」时卡住了；S4 忘了说代价…" />
    </section>

    <div class="actions">
      <button class="btn" @click="save">记录这次</button>
      <button class="btn ghost" @click="exportMd">复制为 Markdown</button>
      <button class="btn ghost" @click="reset">清空重来</button>
      <span v-if="saved" class="saved">{{ saved }}</span>
    </div>

    <h2 v-if="history.length">历史记录</h2>
    <ul v-if="history.length" class="hist">
      <li v-for="(h, i) in history" :key="h.at">
        <span class="t">{{ fmt(h.at) }}</span>
        <span class="s">{{ h.total }} 分</span>
        <span class="c">{{ h.title }}</span>
        <span class="w">最弱 {{ h.weakest }}</span>
        <a v-if="h.notes" :title="h.notes">📝</a>
        <button class="x" @click="removeAt(i)">删除</button>
      </li>
    </ul>
  </div>
</template>

<style scoped>
.mock { max-width: 860px; }
.topbar2 { display: flex; gap: 16px; align-items: center; flex-wrap: wrap; justify-content: space-between; }
label { font-size: 13.5px; color: var(--ink-3); display: flex; gap: 8px; align-items: center; }
select {
  font: inherit; font-size: 14px; padding: 6px 10px; border-radius: 8px;
  border: 1px solid var(--line-2); background: #fff; color: var(--ink); max-width: 320px;
}
.scorebox { display: flex; align-items: baseline; gap: 10px; background: #fff; border: 1px solid var(--line); border-radius: 12px; padding: 8px 16px; }
.scorebox .num { font-family: var(--serif); font-size: 30px; line-height: 1; }
.scorebox .lvl { font-size: 12.5px; color: var(--ink-3); }
.scorebox.high .num { color: var(--good); }
.scorebox.mid .num { color: var(--warn); }
.scorebox.low .num { color: var(--accent); }

.hint { font-size: 13px; color: var(--ink-3); margin: 12px 0 20px; }
.stage { background: #fff; border: 1px solid var(--line); border-radius: 12px; padding: 16px 18px; margin-bottom: 12px; }
.stage header { display: flex; align-items: center; gap: 10px; margin-bottom: 10px; }
.stage h3 { margin: 0; font-size: 15.5px; flex: 1; }
.code { font-family: var(--mono); font-size: 11.5px; background: var(--accent-soft); color: var(--accent); padding: 2px 7px; border-radius: 5px; }
.pct { font-family: var(--mono); font-size: 12px; color: var(--ink-3); }
.pct.weak { color: var(--accent); font-weight: 600; }
.stage ul { list-style: none; padding: 0; margin: 0; }
.stage li { display: flex; gap: 10px; align-items: flex-start; font-size: 14px; padding: 6px 8px; border-radius: 8px; cursor: pointer; color: var(--ink-2); }
.stage li:hover { background: var(--paper-2); }
.stage li.on { color: var(--ink); }
.stage li .box {
  flex: 0 0 auto; width: 18px; height: 18px; margin-top: 2px; border-radius: 5px;
  border: 1.5px solid var(--line-2); display: grid; place-items: center; font-size: 12px; color: #fff; background: #fff;
}
.stage li.on .box { background: var(--good); border-color: var(--good); }
.penalty .stage li.on .box, .penalty li.on .box { background: var(--accent); border-color: var(--accent); }
.penalty li.on { color: var(--accent); }
.fix { margin: 10px 0 0; font-size: 13px; color: var(--accent); }
.notes { margin: 16px 0 0; }
.notes label { display: block; margin-bottom: 6px; }
textarea { width: 100%; font: inherit; font-size: 14px; padding: 10px 12px; border-radius: 10px; border: 1px solid var(--line-2); background: #fff; color: var(--ink); resize: vertical; }
.actions { display: flex; gap: 10px; align-items: center; flex-wrap: wrap; margin-top: 16px; }
.saved { font-size: 13px; color: var(--good); }
h2 { font-size: 19px; margin: 32px 0 10px; }
.hist { list-style: none; padding: 0; margin: 0; }
.hist li { display: flex; gap: 12px; align-items: center; font-size: 13px; padding: 9px 12px; border: 1px solid var(--line); border-radius: 9px; background: #fff; margin-bottom: 8px; }
.hist .t { font-family: var(--mono); color: var(--ink-3); }
.hist .s { font-weight: 600; }
.hist .c { flex: 1; color: var(--ink-2); }
.hist .w { color: var(--accent); font-size: 12px; }
.hist .x { font: inherit; font-size: 12px; border: 0; background: none; color: var(--ink-3); cursor: pointer; }
@media (max-width: 620px) { .topbar2 { flex-direction: column; align-items: flex-start; } }
</style>
