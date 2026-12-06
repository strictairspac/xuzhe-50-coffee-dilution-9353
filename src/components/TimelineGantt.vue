<script setup lang="ts">
import { computed } from 'vue'
import {
  DEADLINE_SEC,
  PEOPLE,
  fmtClock,
  personById,
  type BlockVerdict,
  type PersonId,
} from '../domain/cupping'
import { activeBlock, sim, type InterruptSpan, type SimBlock } from '../sim/store'

interface Ghost {
  key: string
  personId: PersonId
  start: number
  end: number
  verdict: BlockVerdict
  head: boolean
}

/** 时间轴最大刻度：至少覆盖收杯点，并为越界块/预排投影留出空间（30s 取整） */
const domain = computed(() => {
  let maxEnd = DEADLINE_SEC
  maxEnd = Math.max(maxEnd, sim.clock)
  for (const b of sim.blocks) {
    maxEnd = Math.max(maxEnd, blockEnd(b))
  }
  let cursor = ghostCursor()
  for (const id of sim.queue) {
    cursor += personById[id].duration
    maxEnd = Math.max(maxEnd, cursor)
  }
  return Math.ceil(maxEnd / 30) * 30
})

function blockEnd(b: SimBlock): number {
  return b.actualEnd ?? b.start + b.duration + b.interruptSeconds
}

/** 队列虚线投影的起始游标：活动块之后 / 已完成块之后 / 当前时钟 */
function ghostCursor(): number {
  const active = activeBlock.value
  if (active) return blockEnd(active)
  if (sim.blocks.length) {
    return Math.max(sim.clock, ...sim.blocks.map((b) => blockEnd(b)))
  }
  return sim.clock
}

const ghosts = computed<Ghost[]>(() => {
  let cursor = ghostCursor()
  return sim.queue.map((id, index) => {
    const duration = personById[id].duration
    const start = cursor
    const end = start + duration
    cursor = end
    const verdict: BlockVerdict =
      end <= DEADLINE_SEC ? 'complete' : start >= DEADLINE_SEC ? 'after' : 'crosses'
    return { key: `ghost-${id}`, personId: id, start, end, verdict, head: index === 0 }
  })
})

const ticks = computed(() => {
  const arr: number[] = []
  for (let t = 0; t <= domain.value; t += 30) arr.push(t)
  return arr
})

function pct(sec: number): string {
  return `${(sec / domain.value) * 100}%`
}

function blocksOf(id: PersonId): SimBlock[] {
  return sim.blocks.filter((b) => b.personId === id)
}

function ghostsOf(id: PersonId): Ghost[] {
  return ghosts.value.filter((g) => g.personId === id)
}

/** 中断斜纹段的几何（段位于块内部，百分比按“块自身时间跨度”换算） */
function interruptRects(b: SimBlock): Array<{ left: string; width: string; key: string }> {
  const span = blockEnd(b) - b.start
  const spans: InterruptSpan[] = [...b.spans]
  if (b.interrupted && b.interruptStart != null) {
    spans.push({ start: b.interruptStart, end: sim.clock })
  }
  return spans
    .map((s, i) => ({ s, i }))
    .filter(({ s }) => s.end != null && s.end > s.start)
    .map(({ s, i }) => ({
      key: `is-${b.uid}-${i}`,
      left: `${((s.start - b.start) / span) * 100}%`,
      width: `${(((s.end as number) - s.start) / span) * 100}%`,
    }))
}

/** 收杯点之后的越界部分（块内相对几何，缺测/未完成示意） */
function overflowRect(b: SimBlock): { left: string; width: string } | null {
  const end = blockEnd(b)
  if (end <= DEADLINE_SEC) return null
  const overflowStart = Math.max(b.start, DEADLINE_SEC)
  if (end <= overflowStart) return null
  const span = end - b.start
  return {
    left: `${((overflowStart - b.start) / span) * 100}%`,
    width: `${((end - overflowStart) / span) * 100}%`,
  }
}

/** 有效测量进度在整块占用跨度中的比例 */
function progressWidth(b: SimBlock): string {
  const span = blockEnd(b) - b.start
  return `${Math.min(100, (b.progress / span) * 100)}%`
}

function blockLabel(b: SimBlock): string {
  return `${personById[b.personId].label} · ${fmtClock(b.start)}–${fmtClock(blockEnd(b))}`
}
</script>

<template>
  <div class="gantt" role="img" aria-label="折射仪占用时间轴：红色竖线为收杯点 2:00，实线块为已开测杯，虚线块为队列预排">
    <div class="gantt-grid">
      <!-- 刻度行 -->
      <div class="axis-corner">时间</div>
      <div class="axis-track">
        <div
          v-for="t in ticks"
          :key="`tick-${t}`"
          class="tick"
          :class="{ 'tick-deadline': t === DEADLINE_SEC, 'tick-end': t === domain }"
          :style="{ left: pct(t) }"
        >
          <span class="tick-mark" />
          <span class="tick-label">{{ t === DEADLINE_SEC ? `收杯 ${fmtClock(t)}` : fmtClock(t) }}</span>
        </div>
      </div>

      <!-- 学员行 -->
      <template v-for="person in PEOPLE" :key="person.id">
        <div class="row-label" :class="`tone-${person.tone}`">
          <span class="row-dot" />
          <div class="row-label-text">
            <strong>{{ person.label }}</strong>
            <small>{{ fmtClock(person.duration) }}<template v-if="person.continuous"> · 连测</template></small>
          </div>
        </div>

        <div class="row-track">
          <!-- 收杯窗口底纹 -->
          <div class="window-zone" :style="{ width: pct(DEADLINE_SEC) }" />

          <!-- 预排虚线投影 -->
          <div
            v-for="g in ghostsOf(person.id)"
            :key="g.key"
            class="ghost-block"
            :class="[`ghost-${g.verdict}`, { 'ghost-head': g.head }]"
            :style="{ left: pct(g.start), width: pct(g.end - g.start) }"
          >
            <span class="ghost-label">
              {{ person.label }} {{ fmtClock(g.start) }}–{{ fmtClock(g.end) }}
              <em v-if="g.head && sim.phase !== 'finished'">建议下一杯</em>
            </span>
          </div>

          <!-- 已开测的锁定块 -->
          <div
            v-for="b in blocksOf(person.id)"
            :key="b.uid"
            class="occ-block"
            :class="[
              `tone-${person.tone}`,
              `state-${b.status}`,
              { 'is-interrupted': b.interrupted },
            ]"
            :style="{ left: pct(b.start), width: pct(blockEnd(b) - b.start) }"
            :title="`${person.name}：${blockLabel(b)}${b.actualEnd ? `，实测腾出 ${fmtClock(b.actualEnd)}` : ''}`"
          >
            <div
              class="occ-progress"
              :style="{ width: progressWidth(b) }"
            />
            <div
              v-for="r in interruptRects(b)"
              :key="r.key"
              class="interrupt-seg"
              :style="{ left: r.left, width: r.width }"
            />
            <div v-if="overflowRect(b)" class="overflow-seg" :style="overflowRect(b) ?? undefined" />
            <span class="occ-label">
              <span class="occ-time">{{ blockLabel(b) }}</span>
              <i v-if="b.status === 'active' && !b.interrupted">测量中</i>
              <i v-else-if="b.interrupted">中断中</i>
              <i v-else-if="b.status === 'done'">读数 {{ b.readings[b.readings.length - 1]?.toFixed(2) }}%</i>
              <i v-else-if="b.status === 'cutoff'">缺测</i>
            </span>
          </div>

          <!-- 收杯线 / 当前时钟线：画在每条轨道内，负向延伸覆盖行间距形成连续线 -->
          <div class="deadline-line" :style="{ left: pct(DEADLINE_SEC) }" aria-hidden="true" />
          <div
            v-if="sim.phase !== 'ready' || sim.clock > 0"
            class="now-line"
            :style="{ left: pct(sim.clock) }"
            aria-hidden="true"
          />
        </div>
      </template>
    </div>

    <div class="gantt-legend">
      <span><i class="lg-solid tone-jia" />已开测并锁定</span>
      <span><i class="lg-ghost" />队列预排（可改排）</span>
      <span><i class="lg-interrupt" />中断占用段</span>
      <span><i class="lg-overflow" />越过收杯点</span>
      <span><i class="lg-deadline" />收杯点</span>
    </div>
  </div>
</template>
