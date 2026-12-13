<script setup lang="ts">
import { onMounted, ref } from 'vue';
import { getCaseProgress, markRead } from '../lib/store';

const props = defineProps<{ slug: string }>();
const read = ref(false);
const ready = ref(false);

onMounted(() => {
  read.value = Boolean(getCaseProgress(props.slug).readAt);
  ready.value = true;
});

function toggle() {
  read.value = !read.value;
  markRead(props.slug, read.value);
}
</script>

<template>
  <div v-if="ready" class="marker" :class="{ on: read }">
    <button class="btn ghost" @click="toggle">
      {{ read ? '✓ 已精读（点此取消）' : '标记为已精读' }}
    </button>
    <span class="tip">
      {{ read ? '读完了就去自测——自测才是真正的学习。' : '读到能自己讲出来，再点这里。' }}
    </span>
  </div>
</template>

<style scoped>
.marker { display: flex; gap: 12px; align-items: center; flex-wrap: wrap; padding: 14px 0; border-top: 1px solid var(--line); margin-top: 36px; }
.marker.on .btn { color: var(--good); border-color: #c3ded0; background: var(--good-soft); }
.tip { font-size: 13px; color: var(--ink-3); }
</style>
