<script setup lang="ts">
import { onMounted, ref } from 'vue';
import {
  ApiError, api, apiBase, clearAuth, getAuth, saveAuth, setApiBase, type Auth,
} from '../lib/account';
import { localCounts, syncAll, type KindResult } from '../lib/sync';

const auth = ref<Auth | null>(null);
const username = ref('');
const password = ref('');
const base = ref('');
const busy = ref(false);
const msg = ref<{ kind: 'ok' | 'err'; text: string } | null>(null);
const results = ref<KindResult[] | null>(null);
const counts = ref(localCounts());

const LABEL: Record<string, string> = { progress: '阅读进度', breakpoints: '断点清单', cases: '我的案例' };

onMounted(() => {
  auth.value = getAuth();
  base.value = apiBase();
  counts.value = localCounts();
});

function refreshCounts() { counts.value = localCounts(); }

function saveBase() {
  if (!base.value.trim()) { msg.value = { kind: 'err', text: 'API 地址不能为空' }; return; }
  setApiBase(base.value);
  base.value = apiBase();
  msg.value = { kind: 'ok', text: `API 地址已保存：${base.value}` };
}

async function submit(kind: 'login' | 'register') {
  if (!username.value.trim() || !password.value) {
    msg.value = { kind: 'err', text: '用户名和密码都要填' };
    return;
  }
  busy.value = true; msg.value = null; results.value = null;
  try {
    const r = await api<Auth>(`/api/auth/${kind}`, {
      method: 'POST',
      body: { username: username.value.trim(), password: password.value },
    });
    saveAuth(r);
    auth.value = r;
    password.value = '';
    msg.value = { kind: 'ok', text: kind === 'login' ? '登录成功' : '注册成功，已登录' };
  } catch (e) {
    msg.value = { kind: 'err', text: (e as Error).message };
  } finally {
    busy.value = false;
  }
}

async function logout() {
  try { await api('/api/auth/logout', { method: 'POST' }); } catch { /* 本地登出即可 */ }
  clearAuth(); auth.value = null; results.value = null;
  msg.value = { kind: 'ok', text: '已退出登录（本机数据保留）' };
}

async function doSync() {
  busy.value = true; msg.value = null; results.value = null;
  try {
    results.value = await syncAll();
    refreshCounts();
    msg.value = { kind: 'ok', text: '同步完成：已把本机与云端合并（刷新页面可看到最新状态）' };
  } catch (e) {
    if (e instanceof ApiError && e.status === 401) {
      auth.value = null;
      msg.value = { kind: 'err', text: '登录已失效，请重新登录' };
    } else {
      msg.value = { kind: 'err', text: (e as Error).message };
    }
  } finally {
    busy.value = false;
  }
}
</script>

<template>
  <div class="panel">
    <p class="kicker">账号与同步（可选）</p>
    <h1>换台设备，进度还在</h1>
    <p class="lede">
      不登录也能用：所有进度本来就存在这台浏览器里。
      登录后可以<strong>把三份数据同步到自己的后端</strong>：阅读进度、断点清单、我的案例。
      AI 的 Key 不会上传。
    </p>

    <div class="card local">
      <b>本机当前数据</b>
      <div class="row">
        <span class="pill">阅读进度 {{ counts.progress }}</span>
        <span class="pill">断点 {{ counts.breakpoints }}</span>
        <span class="pill">我的案例 {{ counts.cases }}</span>
      </div>
    </div>

    <!-- 未登录 -->
    <div v-if="!auth" class="card">
      <h3>登录 / 注册</h3>
      <div class="field">
        <label>用户名</label>
        <input v-model="username" spellcheck="false" autocomplete="username" placeholder="3–32 位字母/数字/下划线" />
      </div>
      <div class="field">
        <label>密码</label>
        <input v-model="password" type="password" autocomplete="current-password" placeholder="6–64 位" @keyup.enter="submit('login')" />
      </div>
      <div class="row">
        <button class="btn" :disabled="busy" @click="submit('login')">{{ busy ? '请稍等…' : '登录' }}</button>
        <button class="btn ghost" :disabled="busy" @click="submit('register')">注册并登录</button>
      </div>
      <p class="hint">
        后端默认跑在 <code>http://localhost:8080</code>（<code>server/</code> 里的 Spring Boot + MySQL）。
        没启动后端时这里会报「Failed to fetch」。
      </p>
    </div>

    <!-- 已登录 -->
    <div v-else class="card">
      <div class="row">
        <span class="pill worked">已登录：{{ auth.username }}</span>
        <span v-if="auth.expiresAt" class="small muted">令牌有效期至 {{ auth.expiresAt.slice(0, 16).replace('T', ' ') }}</span>
      </div>
      <div class="row" style="margin-top: 12px">
        <button class="btn" :disabled="busy" @click="doSync">{{ busy ? '同步中…' : '立即同步（拉 → 合 → 推）' }}</button>
        <button class="btn ghost" :disabled="busy" @click="logout">退出登录</button>
      </div>
      <p class="hint">
        同步按「并集 + 取新」合并：断点按 id 合并、案例按 lid 合并、进度取时间更晚的；不会覆盖你在另一台设备上新增的内容。
      </p>

      <table v-if="results" class="res">
        <thead><tr><th>数据</th><th>合并后条数</th><th>服务端版本</th><th>结果</th></tr></thead>
        <tbody>
          <tr v-for="r in results" :key="r.kind">
            <td>{{ LABEL[r.kind] }}</td>
            <td>{{ r.count }}</td>
            <td>v{{ r.version }}</td>
            <td>{{ r.action }}</td>
          </tr>
        </tbody>
      </table>
    </div>

    <!-- 后端地址 -->
    <div class="card">
      <h3>后端地址</h3>
      <div class="row">
        <input v-model="base" class="grow" spellcheck="false" placeholder="http://localhost:8080" />
        <button class="btn ghost sm" @click="saveBase">保存</button>
      </div>
      <p class="hint">本地调试默认 <code>http://localhost:8080</code>；以后部署到服务器，改成你的域名即可。</p>
    </div>

    <p v-if="msg" class="msg" :class="msg.kind">{{ msg.text }}</p>
  </div>
</template>

<style scoped>
.panel { max-width: 760px; }
.kicker { font-family: var(--mono); font-size: 11.5px; letter-spacing: .16em; text-transform: uppercase; color: var(--accent); margin: 0 0 8px; }
h1 { margin: 0 0 10px; }
.lede { color: var(--ink-2); max-width: 62ch; }
.card { margin-top: 18px; }
.card h3 { margin-top: 0; }
.local { display: flex; flex-direction: column; gap: 10px; }
.field { margin-bottom: 14px; }
.field label { display: block; font-size: 13px; color: var(--ink-2); margin-bottom: 6px; }
.field input, .grow {
  font: inherit; font-size: 14px; padding: 8px 11px; border-radius: 9px;
  border: 1px solid var(--line-2); background: #fff; color: var(--ink); width: 100%; min-width: 0;
}
.grow { flex: 1; }
.field input:focus, .grow:focus { outline: none; border-color: var(--accent); }
.btn.sm { padding: 6px 12px; font-size: 13px; }
.hint { font-size: 12.5px; color: var(--ink-3); margin: 10px 0 0; }
.hint code { font-family: var(--mono); background: var(--paper-3); padding: 1px 4px; border-radius: 4px; }
.res { width: 100%; border-collapse: collapse; margin-top: 14px; font-size: 13.5px; }
.res th, .res td { border: 1px solid var(--line); padding: 6px 10px; text-align: left; }
.res th { background: var(--paper-2); font-size: 12px; color: var(--ink-2); }
.msg { margin: 16px 0 0; font-size: 14px; padding: 10px 14px; border-radius: 9px; }
.msg.ok { background: var(--good-soft); color: var(--good); }
.msg.err { background: var(--accent-soft); color: var(--accent); }
</style>
