<script setup lang="ts">
import { u } from '../lib/paths';
import { computed, onMounted, ref } from 'vue';
import {
  DEFAULT_AI,
  PRESETS,
  clearAISettings,
  getAISettings,
  listModels,
  saveAISettings,
  type AISettings,
} from '../lib/ai';

const s = ref<AISettings>({ ...DEFAULT_AI });
const models = ref<string[]>(PRESETS[0].models.slice());
const status = ref<{ kind: 'idle' | 'ok' | 'err' | 'busy'; msg: string }>({ kind: 'idle', msg: '' });
const showKey = ref(false);
const saved = ref(false);

const preset = computed(() => PRESETS.find((p) => p.baseUrl === s.value.baseUrl));

onMounted(() => {
  s.value = getAISettings();
  const cur = PRESETS.find((p) => p.baseUrl === s.value.baseUrl);
  if (cur) models.value = cur.models.slice();
  if (!models.value.includes(s.value.model)) models.value.push(s.value.model);
});

function persist() {
  saveAISettings(s.value);
  saved.value = true;
  setTimeout(() => (saved.value = false), 1500);
}

function pickPreset(p: (typeof PRESETS)[number]) {
  s.value.baseUrl = p.baseUrl;
  s.value.model = p.models[0];
  models.value = p.models.slice();
  status.value = { kind: 'idle', msg: '' };
  persist();
}

async function refreshModels() {
  status.value = { kind: 'busy', msg: '正在拉取模型列表…' };
  try {
    const ids = await listModels(s.value);
    if (ids.length) {
      models.value = ids;
      if (!ids.includes(s.value.model)) s.value.model = ids[0];
      status.value = { kind: 'ok', msg: `✓ 连接成功，可用模型 ${ids.length} 个` };
    } else {
      status.value = { kind: 'err', msg: '返回了空列表（可手填模型名）' };
    }
  } catch (e) {
    status.value = {
      kind: 'err',
      msg: `拉取失败：${(e as Error).message}（可手动填模型名，或检查 baseUrl 是否含 /v1）`,
    };
  }
  persist();
}

function reset() {
  clearAISettings();
  s.value = { ...DEFAULT_AI };
  models.value = PRESETS[0].models.slice();
  status.value = { kind: 'idle', msg: '' };
  saved.value = true;
  setTimeout(() => (saved.value = false), 1500);
}
</script>

<template>
  <div class="panel">
    <p class="kicker">AI 设置</p>
    <h1>接入你自己的模型</h1>
    <p class="lede">
      网站是纯静态的：<strong>API Key 只存在你自己的浏览器里</strong>，请求从浏览器直连你填的端点，不经过任何服务器。
      换电脑/清缓存需要重填。
    </p>

    <div class="presets">
      <button
        v-for="p in PRESETS"
        :key="p.baseUrl"
        class="preset"
        :class="{ on: p.baseUrl === s.baseUrl }"
        @click="pickPreset(p)"
      >
        <b>{{ p.name }}</b>
        <span>{{ p.hint }}</span>
      </button>
    </div>

    <div class="field">
      <label>端点 Base URL</label>
      <input v-model="s.baseUrl" spellcheck="false" placeholder="https://api.deepseek.com/v1" @change="persist" />
      <p class="hint">OpenAI 兼容格式（/chat/completions）。通常以 <code>/v1</code> 结尾。</p>
    </div>

    <div class="field">
      <label>API Key</label>
      <div class="row">
        <input
          v-model="s.apiKey"
          :type="showKey ? 'text' : 'password'"
          spellcheck="false"
          placeholder="sk-…"
          @change="persist"
        />
        <button class="btn ghost sm" @click="showKey = !showKey">{{ showKey ? '隐藏' : '显示' }}</button>
      </div>
      <p class="hint">只写入本机 localStorage（键名 <code>jbs:ai</code>）。本地模型可填 <code>local</code>。</p>
    </div>

    <div class="field">
      <label>模型</label>
      <div class="row">
        <select v-model="s.model" @change="persist">
          <option v-for="m in models" :key="m" :value="m">{{ m }}</option>
        </select>
        <button class="btn ghost sm" :disabled="status.kind === 'busy'" @click="refreshModels">
          刷新模型列表
        </button>
        <input
          class="manual"
          v-model="s.model"
          spellcheck="false"
          placeholder="或手填模型名"
          @change="persist"
        />
      </div>
      <p class="hint">
        「刷新」会调用 <code>GET {baseUrl}/models</code> 获取该 key 可用的模型（下拉里的项来自这里）。
      </p>
    </div>

    <p v-if="status.msg" class="status" :class="status.kind">{{ status.msg }}</p>

    <div class="actions">
      <button class="btn" @click="persist">{{ saved ? '已保存 ✓' : '保存' }}</button>
      <a class="btn ghost" :href="u('/ask')">去试一下 →</a>
      <button class="btn danger" @click="reset">清除配置</button>
    </div>
  </div>
</template>

<style scoped>
.panel { max-width: 760px; }
.kicker { font-family: var(--mono); font-size: 11.5px; letter-spacing: .16em; text-transform: uppercase; color: var(--accent); margin: 0 0 8px; }
h1 { margin: 0 0 10px; }
.lede { color: var(--ink-2); max-width: 60ch; }

.presets { display: grid; grid-template-columns: repeat(auto-fit, minmax(180px, 1fr)); gap: 8px; margin: 22px 0 26px; }
.preset {
  text-align: left; cursor: pointer; font: inherit; padding: 10px 13px; border-radius: 10px;
  border: 1px solid var(--line); background: #fff; color: var(--ink-2);
  display: flex; flex-direction: column; gap: 3px; transition: .14s;
}
.preset:hover { border-color: var(--line-2); }
.preset.on { border-color: var(--accent); background: var(--accent-soft); color: var(--ink); }
.preset b { font-size: 13.5px; }
.preset span { font-size: 12px; color: var(--ink-3); }

.field { margin-bottom: 20px; }
.field > label { display: block; font-size: 13px; color: var(--ink-2); margin-bottom: 6px; }
.field input, .field select {
  font: inherit; font-size: 14px; padding: 8px 11px; border-radius: 9px;
  border: 1px solid var(--line-2); background: #fff; color: var(--ink); min-width: 0;
}
.field .row input { flex: 1; }
.field select { flex: 0 0 auto; max-width: 260px; }
.field .manual { flex: 0 0 180px; }
.field input:focus, .field select:focus { outline: none; border-color: var(--accent); }
.hint { font-size: 12.5px; color: var(--ink-3); margin: 6px 0 0; }
.hint code { font-family: var(--mono); background: var(--paper-3); padding: 1px 4px; border-radius: 4px; }
.btn.sm { padding: 6px 11px; font-size: 13px; }

.status { font-size: 13.5px; padding: 9px 13px; border-radius: 9px; margin: 4px 0 18px; }
.status.ok { background: var(--good-soft); color: var(--good); }
.status.err { background: var(--accent-soft); color: var(--accent); }
.status.busy { background: var(--warn-soft); color: var(--warn); }

.actions { display: flex; gap: 10px; flex-wrap: wrap; margin-top: 8px; }
</style>
