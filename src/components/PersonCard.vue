<script setup lang="ts">
import { computed } from 'vue'
import { fmtClock, type PersonDef } from '../domain/cupping'
import {
  addToQueue,
  retryReadingOf,
  startPerson,
  toggleInterrupt,
  sim,
  verdicts,
  activeBlock,
} from '../sim/store'

const props = defineProps<{ person: PersonDef }>()

const verdict = computed(() => verdicts.value[props.person.id])
const isActive = computed(() => verdict.value.status === 'active')
const isDone = computed(() => verdict.value.status === 'done')
const isMissing = computed(
  () => verdict.value.status === 'missing-cross' || verdict.value.status === 'missing-after',
)
const queuePos = computed(() => sim.queue.indexOf(props.person.id))
const machineBusy = computed(() => sim.activeUid != null)
const isCurrentActive = computed(() => activeBlock.value?.personId === props.person.id)

const progressPct = computed(() => {
  const b = sim.blocks.find((x) => x.personId === props.person.id)
  return b ? Math.min(100, (b.progress / b.duration) * 100) : 0
})

const latestReading = computed(() => {
  const b = sim.blocks.find((x) => x.personId === props.person.id)
  return b && b.readings.length ? b.readings[b.readings.length - 1] : null
})

const canStart = computed(
  () =>
    sim.phase !== 'finished' &&
    !machineBusy.value &&
    !sim.blocks.some((b) => b.personId === props.person.id) &&
    sim.clock < 120,
)

function onStart() {
  startPerson(props.person.id)
}
function onAdd() {
  addToQueue(props.person.id)
}
function onInterrupt() {
  toggleInterrupt()
}
function onRetry() {
  retryReadingOf(props.person.id)
}
</script>

<template>
  <article class="person-card" :class="[`tone-${person.tone}`, { 'is-done': isDone, 'is-missing': isMissing, 'is-active': isCurrentActive }]">
    <header class="pc-head">
      <span class="pc-avatar">{{ person.label }}</span>
      <div class="pc-title">
        <h3>{{ person.name }}</h3>
        <span class="pc-duration">{{ fmtClock(person.duration) }} 占用<template v-if="person.continuous"> · 必须连测</template></span>
      </div>
      <span class="pc-status" :class="`st-${verdict.status}`">
        <template v-if="isCurrentActive && activeBlock?.interrupted">中断中</template>
        <template v-else-if="verdict.status === 'active'">测量中</template>
        <template v-else-if="isDone">已完测</template>
        <template v-else-if="isMissing">缺测</template>
        <template v-else-if="queuePos !== -1">队列 #{{ queuePos + 1 }}</template>
        <template v-else>待排</template>
      </span>
    </header>

    <p class="pc-need">{{ person.need }}</p>
    <p class="pc-gain"><span>测成后：</span>{{ person.gain }}</p>

    <div class="pc-detail" :class="`detail-${verdict.status}`">{{ verdict.detail }}</div>

    <div v-if="isCurrentActive" class="pc-progress">
      <div class="pc-progress-track">
        <div class="pc-progress-fill" :style="{ width: `${progressPct}%` }" />
      </div>
      <span>{{ progressPct.toFixed(0) }}%</span>
    </div>

    <div v-if="latestReading != null" class="pc-readings">
      <span class="reading-value">{{ latestReading.toFixed(2) }}%</span>
      <span class="reading-meta">
        末次读数 · 共 {{ sim.blocks.find((b) => b.personId === person.id)?.attempts ?? 1 }} 次尝试
        <template v-if="sim.records.find((r) => r.personId === person.id)?.late"> · 记录晚到</template>
      </span>
    </div>

    <footer class="pc-actions">
      <button
        v-if="!sim.blocks.some((b) => b.personId === person.id) && queuePos !== -1"
        type="button"
        class="btn btn-primary btn-sm"
        :disabled="!canStart"
        :title="machineBusy ? '仪器正被其他杯占用：开测的杯占住仪器' : '立即为该学员开测（从当前时钟时刻起算）'"
        @click="onStart"
      >
        {{ queuePos === 0 ? '立即开测' : '提前开测' }}
      </button>
      <button
        v-else-if="!sim.blocks.some((b) => b.personId === person.id)"
        type="button"
        class="btn btn-secondary btn-sm"
        :disabled="sim.phase === 'finished'"
        @click="onAdd"
      >
        加入队列
      </button>

      <button
        v-if="isCurrentActive"
        type="button"
        class="btn btn-warn btn-sm"
        @click="onInterrupt"
      >
        {{ activeBlock?.interrupted ? '恢复（锚定原开测时刻）' : '中断' }}
      </button>

      <button
        v-if="isDone"
        type="button"
        class="btn btn-secondary btn-sm"
        title="重试只追加读数，不重复占用仪器时间"
        @click="onRetry"
      >
        重试读数（不重复占时）
      </button>

      <span v-if="machineBusy && !isCurrentActive && !isDone && !isMissing" class="pc-lock-hint">
        仪器占用中，需等当前杯按实测时刻腾出
      </span>
    </footer>
  </article>
</template>
