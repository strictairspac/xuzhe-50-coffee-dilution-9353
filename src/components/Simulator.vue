<script setup lang="ts">
import { computed } from 'vue'
import {
  DEADLINE_SEC,
  PEOPLE,
  SPEED_STEPS,
  fmtCountdown,
  fmtClock,
  personById,
  type PersonId,
} from '../domain/cupping'
import TimelineGantt from './TimelineGantt.vue'
import PersonCard from './PersonCard.vue'
import {
  countdown,
  fastForward,
  finishedSummary,
  moveQueue,
  pause,
  play,
  removeFromQueue,
  reset,
  setSpeed,
  sim,
  stepOne,
  toggleAutoNext,
  togglePlay,
} from '../sim/store'

const phaseLabel = computed(() => {
  switch (sim.phase) {
    case 'ready':
      return '待开测'
    case 'running':
      return '推演中'
    case 'paused':
      return '已暂停'
    case 'finished':
      return '收杯终判'
  }
})

const speedLabels = ['慢 1×', '中 2×', '快 4×']

function onReset() {
  reset()
}

function move(i: number, d: -1 | 1) {
  moveQueue(i, d)
}

function remove(id: PersonId) {
  removeFromQueue(id)
}
</script>

<template>
  <section class="panel sandbox-panel" id="sandbox">
    <header class="panel-head sandbox-head">
      <div>
        <h2>排杯沙盘：亲手排一次，看谁错过</h2>
        <p>虚线是当前队列的预排投影；点学员卡上的“开测”或用播放键推进虚拟时钟。开测块锁定，队列余杯随时可改排。</p>
      </div>
      <div class="clock-readout" :class="{ 'clock-end': sim.phase === 'finished' }">
        <span class="clock-label">距收杯</span>
        <strong class="clock-time">{{ fmtCountdown(countdown) }}</strong>
        <span class="clock-phase" :class="`phase-${sim.phase}`">{{ phaseLabel }}</span>
      </div>
    </header>

    <!-- 传输控制 -->
    <div class="transport">
      <button
        type="button"
        class="btn btn-primary"
        :disabled="sim.phase === 'finished'"
        @click="togglePlay"
      >
        <span class="btn-icon">{{ sim.phase === 'running' ? '❚❚' : '▶' }}</span>
        {{ sim.phase === 'running' ? '暂停' : sim.phase === 'paused' ? '继续' : '播放推演' }}
      </button>
      <button
        type="button"
        class="btn btn-secondary"
        :disabled="sim.phase === 'finished' || sim.phase === 'running'"
        title="推进 1 个虚拟秒（暂停时可用）"
        @click="stepOne"
      >
        ＋1 秒
      </button>
      <button type="button" class="btn btn-secondary" :disabled="sim.phase === 'finished'" @click="fastForward">
        ⏩ 快进到收杯
      </button>
      <button type="button" class="btn btn-ghost" @click="onReset">↺ 重置沙盘</button>

      <div class="speed-group" role="group" aria-label="推演速度">
        <span class="ctrl-label">速度</span>
        <button
          v-for="(step, i) in SPEED_STEPS"
          :key="step"
          type="button"
          class="seg-btn"
          :class="{ active: sim.speedIndex === i }"
          @click="setSpeed(i)"
        >
          {{ speedLabels[i] }}
        </button>
      </div>

      <label class="auto-toggle">
        <input type="checkbox" :checked="sim.autoNext" @change="toggleAutoNext" />
        完测后自动开下一杯
      </label>
    </div>

    <!-- 队列改排 -->
    <div class="queue-board">
      <div class="queue-title">
        <h3>余下队列（仅未开测的杯可改排）</h3>
        <span class="queue-lock-note">🔒 已开测的杯占住仪器，块已锁定</span>
      </div>
      <div class="queue-chips">
        <div v-if="sim.queue.length === 0" class="queue-empty">队列空——可在下方学员卡把人“加入队列”，或直接点“立即开测”。</div>
        <div
          v-for="(id, i) in sim.queue"
          :key="id"
          class="queue-chip"
          :class="[`tone-${id}`, { 'chip-head': i === 0 }]"
        >
          <span class="qc-order">{{ i + 1 }}</span>
          <span class="qc-name">{{ personById[id].label }}</span>
          <span class="qc-dur">{{ fmtClock(personById[id].duration) }}</span>
          <span class="qc-actions">
            <button type="button" class="icon-btn" :disabled="i === 0 || sim.phase === 'finished'" title="前移" @click="move(i, -1)">↑</button>
            <button type="button" class="icon-btn" :disabled="i === sim.queue.length - 1 || sim.phase === 'finished'" title="后移" @click="move(i, 1)">↓</button>
            <button type="button" class="icon-btn icon-remove" :disabled="sim.phase === 'finished'" title="移出队列" @click="remove(id)">×</button>
          </span>
        </div>
      </div>
    </div>

    <TimelineGantt />

    <!-- 收杯终判横幅 -->
    <transition name="banner">
      <div v-if="finishedSummary" class="final-banner" :class="finishedSummary.missing.length ? 'has-missing' : 'all-done'">
        <div class="fb-title">收杯判定（{{ fmtClock(DEADLINE_SEC) }}）</div>
        <p>{{ finishedSummary.text }}</p>
        <div class="fb-roster">
          <span
            v-for="p in PEOPLE"
            :key="p.id"
            class="roster-item"
            :class="sim.blocks.some((b) => b.personId === p.id && b.status === 'done') ? 'roster-done' : 'roster-miss'"
          >
            {{ p.label }} ·
            {{ sim.blocks.some((b) => b.personId === p.id && b.status === 'done') ? '完测' : '缺测' }}
          </span>
        </div>
      </div>
    </transition>

    <!-- 学员卡 -->
    <div class="person-grid">
      <PersonCard v-for="p in PEOPLE" :key="p.id" :person="p" />
    </div>
  </section>
</template>
