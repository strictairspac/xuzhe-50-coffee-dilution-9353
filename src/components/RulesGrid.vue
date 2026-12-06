<script setup lang="ts">
import { DEADLINE_SEC, TOTAL_DEMAND_SEC, fmtClock } from '../domain/cupping'

const rules = [
  {
    no: '01',
    title: '开测的杯占住仪器，余下时段才可改排',
    body: '点“开测”后该杯立即在时间轴生成锁定块：不可拖动、不可删除，仪器也不会分给别人。队列里尚未开测的杯才可以上下移序、移出或提前开测。',
    tone: 'jia',
  },
  {
    no: '02',
    title: '晚到的完测记录按实测时刻腾出仪器',
    body: '每条完测单都记录实测开测与实测完测时刻。记录单哪怕延迟送达，仪器也在“实测完测”那一刻释放，后续杯按该时刻接续；送达时刻只影响记录列表。',
    tone: 'yi',
  },
  {
    no: '03',
    title: '重试不重复占时',
    body: '对同一杯重试读数只追加一次读数尝试与数值，不新增占用块、不后移任何后续排程。三人的仪器占用仍分别是 2:00、1:00、1:00。',
    tone: 'bing',
  },
  {
    no: '04',
    title: '中断后恢复原开测时刻',
    body: '中断只冻结有效测量进度并在时间轴留下中断斜纹段；恢复时块的起点仍是首次开测时刻，中断消耗的墙钟计入占用。若中断拖到收杯仍未测满，照样记缺测。',
    tone: 'warn',
  },
  {
    no: '05',
    title: '收杯点仍未测完的记为缺测',
    body: `虚拟时钟走到 ${fmtClock(DEADLINE_SEC)}（收杯）立即终判：恰在收杯点测满算完测；已开测但跨线未连满、或收杯前根本没开测，一律记为缺测。`,
    tone: 'bad',
  },
]
</script>

<template>
  <section class="panel rules-panel" id="rules">
    <header class="panel-head">
      <div>
        <h2>排程口径：题目五条规则在页面里如何生效</h2>
        <p>沙盘引擎按同一套时刻口径计算，所有判定都可在下方演练中复现。</p>
      </div>
      <div class="rules-budget">
        <span>时间预算</span>
        <b>{{ fmtClock(TOTAL_DEMAND_SEC) }} 需求 / {{ fmtClock(DEADLINE_SEC) }} 窗口</b>
      </div>
    </header>
    <div class="rules-grid">
      <article v-for="r in rules" :key="r.no" class="rule-card" :class="`rule-${r.tone}`">
        <span class="rule-no">{{ r.no }}</span>
        <h3>{{ r.title }}</h3>
        <p>{{ r.body }}</p>
      </article>
    </div>
  </section>
</template>
