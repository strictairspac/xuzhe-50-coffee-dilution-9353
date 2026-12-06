<script setup lang="ts">
import { computed } from 'vue'
import {
  DEADLINE_SEC,
  PRACTICE_ORDER,
  RECOMMENDED_ORDER,
  TOTAL_DEMAND_SEC,
  buildDecision,
  fmtClock,
  personById,
  type PersonId,
} from './domain/cupping'
import { reset, startPerson } from './sim/store'
import PlanTable from './components/PlanTable.vue'
import Simulator from './components/Simulator.vue'
import RecordPanel from './components/RecordPanel.vue'
import RulesGrid from './components/RulesGrid.vue'

const decision = buildDecision()

const heroOutcomes = computed(() =>
  (['jia', 'yi', 'bing'] as PersonId[]).map((id) => {
    const block = decision.recommended.blocks.find((b) => b.personId === id)!
    return {
      person: personById[id],
      outcome: decision.recommended.outcome[id],
      block,
      text:
        decision.recommended.outcome[id] === 'done'
          ? `连测 ${fmtClock(block.duration)}，${fmtClock(block.start)}–${fmtClock(block.end)} 恰在收杯点测满`
          : `本窗口排不进（投影 ${fmtClock(block.start)} 才开测），练习读数落空`,
    }
  }),
)

const nav = [
  { href: '#decision', label: '临场结论' },
  { href: '#plans', label: '六种排法' },
  { href: '#sandbox', label: '排杯沙盘' },
  { href: '#records', label: '记录与事件' },
  { href: '#rules', label: '排程口径' },
]

function runRecommended() {
  reset(RECOMMENDED_ORDER)
  startPerson('jia')
  document.getElementById('sandbox')?.scrollIntoView({ behavior: 'smooth', block: 'start' })
}

function runPractice() {
  reset(PRACTICE_ORDER)
  startPerson('yi')
  document.getElementById('sandbox')?.scrollIntoView({ behavior: 'smooth', block: 'start' })
}
</script>

<template>
  <div class="page">
    <header class="masthead">
      <a class="brand" href="#top">
        <span class="brand-mark" aria-hidden="true">折</span>
        <span class="brand-text">
          <strong>杯测排杯台</strong>
          <small>单台折射仪 · 临场排程</small>
        </span>
      </a>
      <nav class="top-nav" aria-label="页面锚点">
        <a v-for="n in nav" :key="n.href" :href="n.href">{{ n.label }}</a>
      </nav>
      <span class="masthead-tag">杯测课 · 收杯倒计时 2:00</span>
    </header>

    <main id="top">
      <!-- 临场结论 -->
      <section id="decision" class="hero">
        <div class="hero-copy">
          <p class="eyebrow">
            <span class="live-dot" />
            临场决策 · 仪器空着 · 甲、乙、丙均已到 · 距收杯 {{ fmtClock(DEADLINE_SEC) }}
          </p>
          <h1>下一杯，<span class="accent-word">先开甲</span></h1>
          <p class="hero-lede">
            甲要<strong>连测两分钟</strong>才能接上昨天的对照，这段时间恰好等于全部余量，一秒都不能拆、也不能先让别人插队。
            页面按“开测即锁定、收杯点终判”的口径排算了全部六种顺序：
            <strong>只有立刻开甲，才能保住对照；乙、丙的一分钟练习在这两分钟里必然错过。</strong>
          </p>

          <div class="hero-stats">
            <div class="stat">
              <span class="stat-num">{{ fmtClock(DEADLINE_SEC) }}</span>
              <span class="stat-label">收杯前可用窗口</span>
            </div>
            <div class="stat">
              <span class="stat-num">{{ fmtClock(TOTAL_DEMAND_SEC) }}</span>
              <span class="stat-label">三人需求合计</span>
            </div>
            <div class="stat stat-gap">
              <span class="stat-num">{{ fmtClock(TOTAL_DEMAND_SEC - DEADLINE_SEC) }}</span>
              <span class="stat-label">至少要放弃的时长</span>
            </div>
          </div>

          <div class="hero-actions">
            <button type="button" class="btn btn-primary btn-lg" @click="runRecommended">
              ▶ 按建议开测甲（0:00–2:00 连测）
            </button>
            <button type="button" class="btn btn-secondary btn-lg" @click="runPractice">
              改演乙→丙练习方案
            </button>
            <a class="btn btn-ghost btn-lg" href="#plans">查看六种排法对照</a>
          </div>
        </div>

        <aside class="hero-verdict" aria-label="推荐排法下谁会错过什么">
          <h2>推荐排法 · 谁成、谁错过</h2>
          <ol class="verdict-list">
            <li v-for="item in heroOutcomes" :key="item.person.id" class="verdict-item" :class="`tone-${item.person.id} outcome-${item.outcome}`">
              <span class="v-avatar">{{ item.person.label }}</span>
              <div class="v-body">
                <div class="v-top">
                  <strong>{{ item.person.name }}</strong>
                  <span class="v-result">
                    {{ item.outcome === 'done' ? '✓ 完测 · 保住对照' : '✕ 本时段缺测' }}
                  </span>
                </div>
                <p>{{ item.text }}</p>
                <p class="v-gain">{{ item.outcome === 'done' ? item.person.gain : `错过：${item.person.gain}` }}</p>
              </div>
            </li>
          </ol>
          <div class="verdict-note">
            <p><b>另一条路：</b>若先排乙 0:00–1:00、丙 1:00–2:00，两人都拿到练习读数；但甲要到 2:00 才开测，无法连满两分钟 → 甲缺测、昨天对照断档。教员“两头都想顾”，而时间预算不允许两全。</p>
          </div>
        </aside>
      </section>

      <PlanTable />
      <Simulator />
      <RecordPanel />
      <RulesGrid />
    </main>

    <footer class="site-footer">
      <p>杯测排杯台 · 单台折射仪临场排程演示 —— 排算与沙盘均在浏览器本地完成，刷新或“重置沙盘”即可重新演练。</p>
      <p class="footer-rules">口径：开测锁定余段可改 · 晚到记录按实测时刻腾仪器 · 重试不重复占时 · 中断恢复原开测时刻 · 收杯未测完记缺测</p>
    </footer>
  </div>
</template>
