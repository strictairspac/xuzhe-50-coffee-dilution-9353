<script setup lang="ts">
import { computed } from 'vue'
import {
  DEADLINE_SEC,
  PRACTICE_ORDER,
  RECOMMENDED_ORDER,
  allOrders,
  evaluateOrder,
  fmtClock,
  personById,
  type OrderPlan,
  type PersonId,
} from '../domain/cupping'
import { loadOrder } from '../sim/store'

const MINI_DOMAIN = 240 // 三人时长合计 4:00，固定刻度便于比较

interface Row {
  plan: OrderPlan
  rank: number
  badge: string
  conclusion: string
  featured: 'recommend' | 'practice' | 'normal'
}

function orderKey(o: readonly PersonId[]): string {
  return o.join('-')
}

const rows = computed<Row[]>(() => {
  const list = allOrders().map((order) => {
    const plan = evaluateOrder(order)
    const key = orderKey(order)
    let featured: Row['featured'] = 'normal'
    let badge = `${plan.completedCount}/3 完测`
    let conclusion = ''
    if (key === orderKey(RECOMMENDED_ORDER)) {
      featured = 'recommend'
      badge = '推荐 · 保对照'
      conclusion = '甲恰在收杯点测满、接上昨天对照；乙、丙排不进，练习读数落空。'
    } else if (key === orderKey(PRACTICE_ORDER)) {
      featured = 'practice'
      badge = '练习优先 · 两头难全'
      conclusion = '乙 0:00–1:00、丙 1:00–2:00 各拿到练习读数；甲 2:00 才到点，无法连满两分钟，缺测。'
    } else if (plan.done.includes('jia')) {
      conclusion = '甲先开即可保对照；但其后的乙、丙都在收杯后，同样错过。'
    } else if (plan.done.length === 2) {
      const doneLabels = plan.done.map((id) => personById[id].label).join('、')
      conclusion = `${doneLabels}完成一分钟练习；甲被挤到收杯后或跨收杯，对照断掉。`
    } else if (plan.done.length === 1) {
      conclusion = `只有 ${personById[plan.done[0]].label} 能在收杯前完测，另外两人错过；且甲若排在一分钟杯之后仍会越线缺测。`
    } else {
      conclusion = '该顺序下无人能在收杯点前完整测完。'
    }
    return { plan, rank: featured === 'recommend' ? 0 : featured === 'practice' ? 1 : 2, badge, conclusion, featured }
  })
  return list.sort((a, b) => a.rank - b.rank || b.plan.completedCount - a.plan.completedCount)
})

function outcomeText(plan: OrderPlan, id: PersonId): string {
  const block = plan.blocks.find((b) => b.personId === id)
  if (!block) return '未排'
  if (block.verdict === 'complete') return `完测 ${fmtClock(block.start)}–${fmtClock(block.end)}`
  if (block.verdict === 'crosses') return `越线 ${fmtClock(block.start)}–${fmtClock(block.end)}`
  return `收杯后 ${fmtClock(block.start)} 起`
}

function load(plan: OrderPlan) {
  loadOrder(plan.order)
  document.getElementById('sandbox')?.scrollIntoView({ behavior: 'smooth', block: 'start' })
}
</script>

<template>
  <section class="panel plan-panel" id="plans">
    <header class="panel-head">
      <div>
        <h2>六种排法逐一对照：谁成、谁错过</h2>
        <p>单台仪器顺序占用，甲的两分钟必须整段落在 0:00–2:00 内。下表按“实际能在收杯点前完测”的结果判定；点击任一行可把该排法载入下方沙盘演练。</p>
      </div>
      <div class="plan-math">
        <span>窗口 <b>2:00</b></span>
        <span>需求 <b>4:00</b></span>
        <span class="math-gap">缺口 <b>2:00</b></span>
      </div>
    </header>

    <div class="plan-rows">
      <article
        v-for="row in rows"
        :key="orderKey(row.plan.order)"
        class="plan-row"
        :class="[`feature-${row.featured}`]"
      >
        <div class="pr-order">
          <span
            v-for="(id, i) in row.plan.order"
            :key="id"
            class="order-chip"
            :class="[`tone-${id}`, { 'is-first': i === 0 }]"
          >
            <em>{{ i + 1 }}</em>{{ personById[id].label }}
            <small>{{ fmtClock(personById[id].duration) }}</small>
          </span>
          <span class="pr-badge" :class="`badge-${row.featured}`">{{ row.badge }}</span>
        </div>

        <div class="pr-mini" aria-hidden="true">
          <div class="mini-track">
            <div class="mini-window" :style="{ width: `${(DEADLINE_SEC / MINI_DOMAIN) * 100}%` }" />
            <div
              v-for="b in row.plan.blocks"
              :key="b.personId"
              class="mini-block"
              :class="[`tone-${b.personId}`, `mini-${b.verdict}`]"
              :style="{
                left: `${(b.start / MINI_DOMAIN) * 100}%`,
                width: `${(b.duration / MINI_DOMAIN) * 100}%`,
              }"
              :title="`${personById[b.personId].label} ${outcomeText(row.plan, b.personId)}`"
            >
              {{ personById[b.personId].label }}
            </div>
            <div class="mini-deadline" :style="{ left: `${(DEADLINE_SEC / MINI_DOMAIN) * 100}%` }" />
          </div>
          <div class="mini-axis">
            <span style="left: 0%">0:00</span>
            <span :style="{ left: `${(DEADLINE_SEC / MINI_DOMAIN) * 100}%` }">收杯 2:00</span>
            <span style="left: 100%; transform: translateX(-100%)">4:00</span>
          </div>
        </div>

        <div class="pr-outcomes">
          <span
            v-for="id in (['jia', 'yi', 'bing'] as PersonId[])"
            :key="id"
            class="outcome-tag"
            :class="`out-${row.plan.outcome[id]}`"
          >
            <b>{{ personById[id].label }}</b>{{ outcomeText(row.plan, id) }}
          </span>
        </div>

        <p class="pr-conclusion">{{ row.conclusion }}</p>

        <button type="button" class="btn btn-secondary btn-sm pr-load" @click="load(row.plan)">
          载入沙盘
        </button>
      </article>
    </div>
  </section>
</template>
