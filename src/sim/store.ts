/**
 * 排杯沙盘状态机（单例 reactive store）
 *
 * 落实题目中的五条操作口径：
 * 1. 开测的杯占住仪器：块一旦创建即锁定，时间轴上不可拖动/删除；只有队列中
 *    尚未开测的杯（余下时段）可以改排。
 * 2. 晚到的完测记录按实测时刻腾出仪器：仪器释放时刻取块的 actualEnd
 *    （实测完测），与记录送达时刻 arrivedAt 无关。
 * 3. 重试不重复占时：重试只追加读数/尝试次数，不新增块、不改变区间。
 * 4. 中断后恢复原开测时刻：块的 start 始终是首次开测锚点；中断只累计
 *    中断墙钟秒数，恢复后沿用原 start 续测。
 * 5. 收杯点（clock=120）仍未测完的块记为缺测（cutoff），未开测的队列杯同样缺测。
 */
import { reactive, computed } from 'vue'
import {
  DEADLINE_SEC,
  PEOPLE,
  SPEED_STEPS,
  personById,
  retryReading,
  type PersonId,
} from '../domain/cupping'

export type Phase = 'ready' | 'running' | 'paused' | 'finished'
export type BlockStatus = 'active' | 'done' | 'cutoff'
export type LogTone = 'info' | 'good' | 'warn' | 'bad'

export interface InterruptSpan {
  start: number
  end: number | null
}

export interface SimBlock {
  uid: number
  personId: PersonId
  /** 原开测时刻（相对 T0，秒）——中断恢复后不变 */
  start: number
  /** 规定占用时长（重试不增加） */
  duration: number
  /** 已累计的有效测量秒数（中断期间不增长） */
  progress: number
  status: BlockStatus
  /** 是否正处于中断 */
  interrupted: boolean
  /** 本次中断开始的时钟时刻 */
  interruptStart: number | null
  /** 累计中断墙钟秒数 */
  interruptSeconds: number
  /** 中断区间（用于时间轴画斜纹段） */
  spans: InterruptSpan[]
  /** 实测完测时刻 = start + duration + interruptSeconds；仪器按此腾出 */
  actualEnd: number | null
  /** 测量/读数尝试次数（首次开测计 1，重试 +1） */
  attempts: number
  /** 历次读数 */
  readings: number[]
}

export interface CompletionRecord {
  uid: number
  personId: PersonId
  /** 实测开测时刻 */
  measuredStart: number
  /** 实测完测时刻（= 仪器腾出时刻） */
  measuredEnd: number
  /** 末次读数 */
  reading: number
  attempts: number
  /** 完测记录送达/录入时刻（晚到规则只改它） */
  arrivedAt: number
  late: boolean
}

export interface LogLine {
  id: number
  t: number
  text: string
  tone: LogTone
}

export interface SimState {
  /** 虚拟墙钟（相对 T0 的秒，整数步进） */
  clock: number
  phase: Phase
  /** SPEED_STEPS 的下标 */
  speedIndex: number
  /** 完测后是否自动开队列下一杯 */
  autoNext: boolean
  /** 待开测队列（只含尚未开测的杯，可任意改排） */
  queue: PersonId[]
  /** 已开测并锁定的占用块（每人至多一块） */
  blocks: SimBlock[]
  activeUid: number | null
  records: CompletionRecord[]
  logs: LogLine[]
}

const TICK_MS = 200

let uidSeq = 1
let logSeq = 1

function initialLogs(): LogLine[] {
  return [
    {
      id: logSeq++,
      t: 0,
      tone: 'info',
      text: 'T0：折射仪空闲，甲、乙、丙均已到；距收杯还有 2:00。',
    },
    {
      id: logSeq++,
      t: 0,
      tone: 'warn',
      text: '需求合计 4:00，窗口只有 2:00——排下一杯时必须有人错过。',
    },
  ]
}

export const sim = reactive<SimState>({
  clock: 0,
  phase: 'ready',
  speedIndex: 1,
  autoNext: true,
  queue: ['jia', 'yi', 'bing'],
  blocks: [],
  activeUid: null,
  records: [],
  logs: initialLogs(),
})

/* ------------------------------ 派生状态 ------------------------------ */

export const activeBlock = computed<SimBlock | null>(() => {
  if (sim.activeUid == null) return null
  return sim.blocks.find((b) => b.uid === sim.activeUid) ?? null
})

export const countdown = computed(() => Math.max(0, DEADLINE_SEC - sim.clock))

export const startedIds = computed<Set<PersonId>>(() => new Set(sim.blocks.map((b) => b.personId)))

export type FinalStatus =
  | 'done'
  | 'missing-cross'
  | 'missing-after'
  | 'active'
  | 'queued'
  | 'unqueued'

export interface PersonVerdict {
  personId: PersonId
  status: FinalStatus
  detail: string
  block: SimBlock | null
  record: CompletionRecord | null
}

/** 任一时刻的个人判定（收杯后为最终结果） */
export const verdicts = computed<Record<PersonId, PersonVerdict>>(() => {
  const result = {} as Record<PersonId, PersonVerdict>
  for (const p of PEOPLE) {
    const block = sim.blocks.find((b) => b.personId === p.id) ?? null
    const record = sim.records.find((r) => r.personId === p.id) ?? null
    let status: FinalStatus
    let detail: string
    if (block?.status === 'done') {
      status = 'done'
      detail = `实测 ${fmt(block.start)}–${fmt(block.actualEnd ?? block.start + block.duration)} 完测，读数 ${
        block.readings[block.readings.length - 1]?.toFixed(2) ?? '—'
      }%`
    } else if (block?.status === 'cutoff') {
      status = 'missing-cross'
      detail = `已于 ${fmt(block.start)} 开测，收杯时仅测 ${block.progress}/${block.duration}s，未连满 → 缺测`
    } else if (block?.status === 'active') {
      status = 'active'
      detail = block.interrupted
        ? `中断中，已测 ${block.progress}/${block.duration}s；恢复后锚定原开测时刻 ${fmt(block.start)}`
        : `测量中，已测 ${block.progress}/${block.duration}s，开测于 ${fmt(block.start)}`
    } else if (sim.phase === 'finished') {
      // 收杯终判：没有完测块的人一律缺测
      status = 'missing-after'
      detail = sim.queue.includes(p.id)
        ? `收杯前仍在队列第 ${sim.queue.indexOf(p.id) + 1} 位，未开测 → 缺测`
        : '本时段未开测 → 缺测'
    } else if (sim.queue.includes(p.id)) {
      status = 'queued'
      detail = `队列第 ${sim.queue.indexOf(p.id) + 1} 位，等待开测；开测后该杯即锁定仪器`
    } else {
      status = 'unqueued'
      detail = '当前不在队列，可加入队列，或在仪器空闲时直接开测'
    }
    result[p.id] = { personId: p.id, status, detail, block, record }
  }
  return result
})

export const finishedSummary = computed(() => {
  if (sim.phase !== 'finished') return null
  const done = PEOPLE.filter((p) => verdicts.value[p.id].status === 'done')
  const missing = PEOPLE.filter((p) => verdicts.value[p.id].status !== 'done')
  return {
    done,
    missing,
    text:
      done.length === 0
        ? '收杯：三人都没有在收杯点前完成测量，全部记为缺测。'
        : `收杯判定：${done.map((p) => p.label).join('、')} 完测；${
            missing.length ? `${missing.map((p) => p.label).join('、')} 记为缺测。` : '无人缺测。'
          }`,
  }
})

/* ------------------------------ 日志与工具 ------------------------------ */

function log(text: string, tone: LogTone = 'info') {
  sim.logs.unshift({ id: logSeq++, t: sim.clock, text, tone })
  if (sim.logs.length > 120) sim.logs.length = 120
}

function fmt(sec: number): string {
  const s = Math.max(0, Math.round(sec))
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
}

function findBlock(personId: PersonId): SimBlock | undefined {
  return sim.blocks.find((b) => b.personId === personId)
}

/* ------------------------------ 队列改排 ------------------------------ */
/* 仅队列中尚未开测的杯可改排；已开测块锁定，不在队列中。 */

export function moveQueue(index: number, delta: -1 | 1) {
  if (sim.phase === 'finished') return
  const target = index + delta
  if (index < 0 || target < 0 || target >= sim.queue.length) return
  const [id] = sim.queue.splice(index, 1)
  sim.queue.splice(target, 0, id)
  log(`余下时段改排：队列调整为 ${sim.queue.map((id) => personById[id].label).join(' → ')}（已开测的杯不动）。`)
}

export function removeFromQueue(personId: PersonId) {
  if (sim.phase === 'finished') return
  const i = sim.queue.indexOf(personId)
  if (i === -1) return
  sim.queue.splice(i, 1)
  log(`${personById[personId].label} 移出本时段队列；已开测的杯不受影响。`, 'warn')
}

export function addToQueue(personId: PersonId) {
  if (sim.phase === 'finished') return
  if (findBlock(personId) || sim.queue.includes(personId)) return
  sim.queue.push(personId)
  log(`${personById[personId].label} 重新排入余下队列。`)
}

export function setSpeed(index: number) {
  sim.speedIndex = Math.min(SPEED_STEPS.length - 1, Math.max(0, index))
}

export function toggleAutoNext() {
  sim.autoNext = !sim.autoNext
  log(sim.autoNext ? '已开启：一杯完测并腾出仪器后，自动开队列下一杯。' : '已关闭自动连排：完测后仪器空闲，需手动开下一杯。')
}

/* ------------------------------ 开测与推进 ------------------------------ */

/** 为某位学员开测（机器必须空闲、尚未开过、未到收杯点） */
export function startPerson(personId: PersonId): boolean {
  if (sim.phase === 'finished') return false
  if (sim.activeUid != null) {
    log(`仪器正被 ${personById[activeBlock.value?.personId ?? 'jia'].label} 的杯占用，开测杯未结束前不能开新杯。`, 'warn')
    return false
  }
  if (findBlock(personId)) return false
  if (sim.clock >= DEADLINE_SEC) return false

  const person = personById[personId]
  const qi = sim.queue.indexOf(personId)
  if (qi !== -1) sim.queue.splice(qi, 1)

  const block: SimBlock = {
    uid: uidSeq++,
    personId,
    start: sim.clock,
    duration: person.duration,
    progress: 0,
    status: 'active',
    interrupted: false,
    interruptStart: null,
    interruptSeconds: 0,
    spans: [],
    actualEnd: null,
    attempts: 1,
    readings: [person.baseReading],
  }
  sim.blocks.push(block)
  sim.activeUid = block.uid
  if (sim.phase === 'ready' || sim.phase === 'paused') sim.phase = 'running'
  log(
    `${person.label} 开测，锁定仪器 ${fmt(person.duration)}（${fmt(block.start)} 起）。` +
      (person.continuous ? ' 该杯要求连测整段，不可拆段。' : ''),
    'good',
  )
  return true
}

/** 开队列最前一杯 */
export function startNext(): boolean {
  if (sim.activeUid != null) return false
  const next = sim.queue[0]
  if (!next) {
    log('队列已空，没有待开测的杯。')
    return false
  }
  return startPerson(next)
}

function completeBlock(block: SimBlock) {
  const person = personById[block.personId]
  block.status = 'done'
  block.interrupted = false
  block.interruptStart = null
  // 实测完测时刻：原开测锚点 + 规定时长 + 中断占用的墙钟
  block.actualEnd = block.start + block.duration + block.interruptSeconds
  sim.activeUid = null

  const reading = block.readings[block.readings.length - 1] ?? person.baseReading
  const record: CompletionRecord = {
    uid: uidSeq++,
    personId: block.personId,
    measuredStart: block.start,
    measuredEnd: block.actualEnd,
    reading,
    attempts: block.attempts,
    arrivedAt: block.actualEnd,
    late: false,
  }
  sim.records.push(record)
  log(
    `${person.label} 完测：实测 ${fmt(block.start)}–${fmt(block.actualEnd)}` +
      `（有效测量 ${fmt(block.duration)}${block.interruptSeconds ? `，含中断 ${fmt(block.interruptSeconds)}` : ''}），` +
      `读数 ${reading.toFixed(2)}%；仪器按实测完测时刻腾出。`,
    'good',
  )
}

function finalizeDeadline() {
  if (sim.phase === 'finished') return
  sim.clock = DEADLINE_SEC
  sim.phase = 'finished'

  const block = activeBlock.value
  if (block && block.status === 'active') {
    block.status = 'cutoff'
    block.interrupted = false
    if (block.interruptStart != null) {
      block.spans.push({ start: block.interruptStart, end: DEADLINE_SEC })
      block.interruptStart = null
    }
    const p = personById[block.personId]
    log(
      `收杯点 ${fmt(DEADLINE_SEC)}：${p.label} 仍未测完（${block.progress}/${block.duration}s），记为缺测。`,
      'bad',
    )
  }

  const pending = sim.queue.map((id) => personById[id].label)
  if (pending.length) {
    log(`收杯：队列中 ${pending.join('、')} 本时段未开测，记为缺测。`, 'bad')
  }

  const doneLabels = sim.blocks.filter((b) => b.status === 'done').map((b) => personById[b.personId].label)
  log(
    `收杯判定完成：完测 ${doneLabels.length ? doneLabels.join('、') : '无'}；` +
      `缺测 ${PEOPLE.filter((p) => !sim.blocks.some((b) => b.personId === p.id && b.status === 'done')).map((p) => p.label).join('、')}。`,
    'warn',
  )
}

/** 推进一个虚拟秒（离散、整数时刻，保证时刻口径精确） */
function advanceOneSecond() {
  if (sim.phase === 'finished') return
  sim.clock += 1

  const block = activeBlock.value
  if (block && block.status === 'active') {
    if (block.interrupted) {
      block.interruptSeconds += 1
    } else {
      block.progress += 1
    }
    if (block.progress >= block.duration) {
      completeBlock(block)
    }
  }

  if (sim.clock >= DEADLINE_SEC) {
    finalizeDeadline()
    return
  }

  // 完测腾出仪器后，按当前队列自动接下一杯（开测时刻 = 当前时钟 = 实测腾出时刻）
  if (sim.activeUid == null && sim.autoNext && sim.queue.length > 0) {
    startPerson(sim.queue[0])
  }
}

function advanceSeconds(n: number) {
  for (let i = 0; i < n; i += 1) {
    advanceOneSecond()
    if (sim.phase === 'finished') break
  }
}

/* ------------------------------ 播放控制 ------------------------------ */

export function play() {
  if (sim.phase === 'finished') return
  if (sim.phase === 'ready') {
    if (sim.activeUid == null && sim.queue.length > 0) startPerson(sim.queue[0])
    sim.phase = 'running'
  } else if (sim.phase === 'paused') {
    sim.phase = 'running'
    log('继续推演。')
  }
}

export function pause() {
  if (sim.phase !== 'running') return
  sim.phase = 'paused'
  log('沙盘暂停：虚拟时钟停走，已开测的杯仍锁定在原时段。')
}

export function togglePlay() {
  if (sim.phase === 'running') pause()
  else play()
}

/** 暂停状态下单步推进 1 个虚拟秒 */
export function stepOne() {
  if (sim.phase === 'finished') return
  if (sim.phase === 'ready') {
    // 未开测时步进无意义，先按队列开第一杯再走一秒
    if (sim.activeUid == null && sim.queue.length > 0) startPerson(sim.queue[0])
  }
  if (sim.phase === 'paused' || sim.phase === 'ready' || sim.phase === 'running') {
    advanceOneSecond()
    if (sim.phase === 'running') sim.phase = 'paused'
  }
}

/** 一键推演到收杯：按当前队列与自动连排快速跑完 */
export function fastForward() {
  if (sim.phase === 'finished') return
  if (sim.phase === 'ready' && sim.activeUid == null && sim.queue.length > 0) {
    startPerson(sim.queue[0])
  }
  sim.phase = 'running'
  let guard = 0
  while (sim.clock < DEADLINE_SEC && guard < 500) {
    advanceOneSecond()
    guard += 1
    // 即使用户关闭了自动连排，“推演到收杯”也按队列把余下杯依次跑完
    if (sim.clock < DEADLINE_SEC && sim.activeUid == null && sim.queue.length > 0) {
      startPerson(sim.queue[0])
    }
  }
  if (sim.clock < DEADLINE_SEC) finalizeDeadline()
}

export function reset(order?: PersonId[]) {
  sim.clock = 0
  sim.phase = 'ready'
  sim.queue = order ? [...order] : ['jia', 'yi', 'bing']
  sim.blocks = []
  sim.activeUid = null
  sim.records = []
  sim.logs = initialLogs()
}

/** 载入某套排法到沙盘（重置演练） */
export function loadOrder(order: readonly PersonId[]) {
  reset([...order])
  log(`已载入排法：${order.map((id) => personById[id].label).join(' → ')}。时间轴虚线为按此顺序的预排投影，可直接开测或快进到收杯。`, 'info')
}

/* ------------------------------ 中断 / 恢复 / 重试 / 晚到 ------------------------------ */

export function toggleInterrupt() {
  const block = activeBlock.value
  if (!block || block.status !== 'active') return
  const p = personById[block.personId]
  if (!block.interrupted) {
    block.interrupted = true
    block.interruptStart = sim.clock
    log(
      `中断 ${p.label} 的测量：进度冻结，杯仍占住仪器；恢复后按原开测时刻 ${fmt(block.start)} 续测，不重新锚定。`,
      'warn',
    )
  } else {
    const start = block.interruptStart ?? sim.clock
    const end = sim.clock
    block.spans.push({ start, end })
    block.interruptStart = null
    block.interrupted = false
    log(
      `恢复 ${p.label}：沿用原开测时刻 ${fmt(block.start)}（中断 ${fmt(Math.max(0, end - start))} 已计入占用），继续测满剩余时长。`,
      'info',
    )
  }
}

/** 重试读数：只追加一次读数尝试，不重复占用仪器时间 */
export function retryReadingOf(personId: PersonId) {
  const block = findBlock(personId)
  if (!block || block.status !== 'done' || block.actualEnd == null) {
    log('只有已完测的杯可以重试读数；重试不会增加仪器占用。', 'warn')
    return
  }
  block.attempts += 1
  const reading = retryReading(personById[personId].baseReading, block.attempts)
  block.readings.push(reading)
  const record = sim.records.find((r) => r.personId === personId)
  if (record) {
    record.reading = reading
    record.attempts = block.attempts
  }
  log(
    `${personById[personId].label} 重试读数（第 ${block.attempts} 次）：${reading.toFixed(2)}%。` +
      `重试不重复占时，时间轴区间仍为实测 ${fmt(block.start)}–${fmt(block.actualEnd)}。`,
    'info',
  )
}

/** 把一条完测记录标记为晚到：只改送达时刻，仪器腾出仍以实测完测为准 */
export function markRecordLate(uid: number) {
  const record = sim.records.find((r) => r.uid === uid)
  if (!record) return
  record.late = true
  record.arrivedAt = record.measuredEnd + 15
  log(
    `${personById[record.personId].label} 的完测记录晚到：${fmt(record.arrivedAt)} 才送达；` +
      `但仪器已于实测完测 ${fmt(record.measuredEnd)} 腾出，排程按实测时刻释放，不按送达时刻占时。`,
    'warn',
  )
}

/* ------------------------------ 时钟驱动 ------------------------------ */

// 单一 ticker：只在 phase==='running' 时推进；组件卸载无需处理（应用单页生命周期）
if (typeof setInterval !== 'undefined') {
  setInterval(() => {
    if (sim.phase === 'running') {
      advanceSeconds(SPEED_STEPS[sim.speedIndex])
    }
  }, TICK_MS)
}
