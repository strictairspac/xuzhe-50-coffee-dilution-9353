<script setup lang="ts">
import { fmtClock, personById } from '../domain/cupping'
import { markRecordLate, sim } from '../sim/store'
</script>

<template>
  <section class="panel records-panel" id="records">
    <header class="panel-head">
      <div>
        <h2>完测记录与事件流</h2>
        <p>仪器腾出时刻一律取记录里的<b>实测完测时刻</b>；记录单晚到只改变“送达时刻”。重试只追加读数，不新增占用块。</p>
      </div>
    </header>

    <div class="records-grid">
      <div class="record-table-wrap">
        <h3 class="block-title">完测记录单</h3>
        <table class="record-table">
          <thead>
            <tr>
              <th>学员</th>
              <th>实测开测</th>
              <th>实测完测 · 腾出仪器</th>
              <th>读数（尝试）</th>
              <th>记录送达</th>
              <th>状态 / 操作</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="r in sim.records" :key="r.uid" :class="{ 'row-late': r.late }">
              <td>
                <span class="person-dot" :class="`tone-${r.personId}`" />
                {{ personById[r.personId].label }}
              </td>
              <td class="mono">{{ fmtClock(r.measuredStart) }}</td>
              <td class="mono strong">{{ fmtClock(r.measuredEnd) }}</td>
              <td class="mono">{{ r.reading.toFixed(2) }}%<small>（{{ r.attempts }} 次）</small></td>
              <td class="mono">{{ fmtClock(r.arrivedAt) }}</td>
              <td>
                <span v-if="r.late" class="tag tag-late">晚到记录</span>
                <span v-else class="tag tag-ontime">准时</span>
                <button
                  v-if="!r.late"
                  type="button"
                  class="link-btn"
                  title="模拟记录单延迟 15 秒送达：排程仍按实测完测时刻腾仪器"
                  @click="markRecordLate(r.uid)"
                >
                  模拟晚到
                </button>
              </td>
            </tr>
            <tr v-if="sim.records.length === 0">
              <td colspan="6" class="table-empty">
                尚无完测记录。在上方沙盘开测并推演到收杯后，这里会按实测时刻生成记录。
              </td>
            </tr>
          </tbody>
        </table>
        <p class="table-note">
          口径：<code>仪器空闲时刻 = max(已锁定块的实测完测)</code>，与记录何时录入无关；
          对已完测杯点“重试读数”只会增加尝试次数，时间轴区间保持不变。
        </p>
      </div>

      <div class="event-log-wrap">
        <h3 class="block-title">排程事件流 <span class="log-count">{{ sim.logs.length }}</span></h3>
        <ol class="event-log">
          <li v-for="line in sim.logs" :key="line.id" class="log-line" :class="`tone-${line.tone}`">
            <span class="log-t">{{ fmtClock(line.t) }}</span>
            <span class="log-text">{{ line.text }}</span>
          </li>
        </ol>
      </div>
    </div>
  </section>
</template>
