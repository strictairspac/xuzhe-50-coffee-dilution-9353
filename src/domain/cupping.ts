/**
 * 杯测课 · 单台折射仪排杯 —— 纯领域模型与排算规则
 *
 * 时间口径：以“现在（仪器空着、甲乙丙都到了）”为 T0，单位秒；
 * 收杯点 DEADLINE_SEC = 120（离收杯还有两分钟）。
 * 所有时刻均为相对 T0 的虚拟秒，页面上以 m:ss 展示。
 */

export type PersonId = 'jia' | 'yi' | 'bing'

export interface PersonDef {
  id: PersonId
  /** 单字称谓 */
  label: string
  /** 全名 */
  name: string
  /** 本次必须连续占用仪器的秒数 */
  duration: number
  /** 是否要求整段连续（甲的对照测量不能拆段） */
  continuous: boolean
  /** 业务诉求 */
  need: string
  /** 测完能拿到什么 */
  gain: string
  /** 演示用基准读数（折射仪 TDS，%） */
  baseReading: number
  /** 主题色键，对应 CSS 中的 --person-* */
  tone: 'jia' | 'yi' | 'bing'
}

/** 距收杯的可用窗口：2 分钟 */
export const DEADLINE_SEC = 120

/** 一虚拟秒在沙盘上的步进档位（每 200ms 真实 tick 推进的虚拟秒数） */
export const SPEED_STEPS = [1, 2, 4] as const

export const PEOPLE: PersonDef[] = [
  {
    id: 'jia',
    label: '甲',
    name: '学员甲',
    duration: 120,
    continuous: true,
    need: '连测两分钟，整段不能中断或拆段',
    gain: '接上昨天的对照读数（昨日对照 1.25%）',
    baseReading: 1.26,
    tone: 'jia',
  },
  {
    id: 'yi',
    label: '乙',
    name: '学员乙',
    duration: 60,
    continuous: false,
    need: '测一分钟即可',
    gain: '拿到一次练习读数',
    baseReading: 1.09,
    tone: 'yi',
  },
  {
    id: 'bing',
    label: '丙',
    name: '学员丙',
    duration: 60,
    continuous: false,
    need: '测一分钟即可',
    gain: '拿到一次练习读数',
    baseReading: 1.13,
    tone: 'bing',
  },
]

export const personById: Record<PersonId, PersonDef> = PEOPLE.reduce(
  (acc, p) => {
    acc[p.id] = p
    return acc
  },
  {} as Record<PersonId, PersonDef>,
)

/** 推荐的开排顺序：先保甲的连续对照，余下两人本窗口排不进 */
export const RECOMMENDED_ORDER: PersonId[] = ['jia', 'yi', 'bing']
/** “两头都想顾”的练习优先方案：乙、丙各一分钟，甲无法在收杯前连满 */
export const PRACTICE_ORDER: PersonId[] = ['yi', 'bing', 'jia']

/** 把秒格式化为 m:ss（允许超过 2 分钟，用于越界块） */
export function fmtClock(sec: number): string {
  const s = Math.max(0, Math.round(sec))
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
}

/** 倒计时展示，固定 mm:ss（如 02:00） */
export function fmtCountdown(sec: number): string {
  const s = Math.max(0, Math.ceil(sec))
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`
}

/** 需求总时长（秒） */
export const TOTAL_DEMAND_SEC = PEOPLE.reduce((sum, p) => sum + p.duration, 0)

/* ------------------------------------------------------------------ */
/* 静态排算：给定顺序，顺序占用单台仪器，判定每个人在收杯点的结果        */
/* ------------------------------------------------------------------ */

export type BlockVerdict = 'complete' | 'crosses' | 'after'
export type PersonOutcome = 'done' | 'missing-cross' | 'missing-after'

export interface PlannedBlock {
  personId: PersonId
  /** 开测时刻（顺序游标） */
  start: number
  /** 规定时长 */
  duration: number
  /** 计划完测时刻 = start + duration */
  end: number
  verdict: BlockVerdict
}

export interface OrderPlan {
  order: PersonId[]
  blocks: PlannedBlock[]
  outcome: Record<PersonId, PersonOutcome>
  done: PersonId[]
  missing: PersonId[]
  /** 是否三人都能在收杯前测完 */
  allComplete: boolean
  /** 该顺序下“实际能完整完测”的人数 */
  completedCount: number
}

/**
 * 按顺序做最早可行排程（单台仪器、顺序占用）。
 * - end <= 120：收杯点前（含恰在收杯点）测完，记完测；
 * - start < 120 < end：已开测但收杯时仍未测完 → 缺测；
 * - start >= 120：收杯前尚未开测 → 缺测。
 */
export function evaluateOrder(order: readonly PersonId[]): OrderPlan {
  let cursor = 0
  const blocks: PlannedBlock[] = order.map((id) => {
    const duration = personById[id].duration
    const start = cursor
    const end = start + duration
    cursor = end
    const verdict: BlockVerdict =
      end <= DEADLINE_SEC ? 'complete' : start >= DEADLINE_SEC ? 'after' : 'crosses'
    return { personId: id, start, duration, end, verdict }
  })

  const outcome = {} as Record<PersonId, PersonOutcome>
  for (const b of blocks) {
    outcome[b.personId] =
      b.verdict === 'complete'
        ? 'done'
        : b.verdict === 'crosses'
          ? 'missing-cross'
          : 'missing-after'
  }
  // 未出现在顺序中的人（理论上排列都是全排列，这里兜底）
  for (const p of PEOPLE) {
    if (!outcome[p.id]) outcome[p.id] = 'missing-after'
  }

  const done = blocks.filter((b) => b.verdict === 'complete').map((b) => b.personId)
  const missing = PEOPLE.map((p) => p.id).filter((id) => outcome[id] !== 'done')

  return {
    order: [...order],
    blocks,
    outcome,
    done,
    missing,
    allComplete: done.length === PEOPLE.length,
    completedCount: done.length,
  }
}

/** 三人的全部 6 种排列 */
export function allOrders(): PersonId[][] {
  const ids: PersonId[] = ['jia', 'yi', 'bing']
  const out: PersonId[][] = []
  const permute = (rest: PersonId[], acc: PersonId[]) => {
    if (rest.length === 0) {
      out.push([...acc])
      return
    }
    for (let i = 0; i < rest.length; i += 1) {
      permute(
        rest.slice(0, i).concat(rest.slice(i + 1)),
        [...acc, rest[i]],
      )
    }
  }
  permute(ids, [])
  return out
}

/* ------------------------------------------------------------------ */
/* 决策结论                                                            */
/* ------------------------------------------------------------------ */

export interface Decision {
  /** 页面推荐的下一杯 */
  next: PersonId
  /** 推荐排法 */
  recommended: OrderPlan
  /** 练习优先排法 */
  practiceFirst: OrderPlan
  /** 关键推理条目 */
  reasons: string[]
  /** 一句话结论 */
  headline: string
}

export function buildDecision(): Decision {
  const recommended = evaluateOrder(RECOMMENDED_ORDER)
  const practiceFirst = evaluateOrder(PRACTICE_ORDER)
  const reasons = [
    `窗口只有 ${fmtClock(DEADLINE_SEC)}，三人需求合计 ${fmtClock(TOTAL_DEMAND_SEC)}，超出整整 ${fmtClock(
      TOTAL_DEMAND_SEC - DEADLINE_SEC,
    )}，任何顺序都不可能三人全完测。`,
    `甲需要连续 ${fmtClock(personById.jia.duration)} 且要接昨天对照；要在收杯前测满，甲的开测时刻只能是 T0——即下一杯必须立刻开甲。`,
    `若先排乙或丙的一分钟，甲最早也要 1:00 后才能开测，到收杯仅测 1 分钟，未连满 → 甲按缺测处理，昨天对照断档。`,
    `先开甲时，甲的时段恰为 0:00–2:00，在收杯点测满，按“收杯点仍未测完才记缺测”的口径算完测；乙、丙本窗口排不进，练习读数落空。`,
  ]
  return {
    next: 'jia',
    recommended,
    practiceFirst,
    reasons,
    headline: '下一杯先开甲：这是唯一能保住“昨天对照”的排法；乙、丙的一分钟练习本时段只能错过。',
  }
}

/** 重试读数的确定性小幅波动（不改变占用时长） */
export function retryReading(base: number, attempt: number): number {
  const delta = ((attempt % 3) - 1) * 0.01
  return Number((base + delta).toFixed(2))
}
