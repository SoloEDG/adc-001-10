import { allocateShards, checksum, seedShards } from './domain.ts'

/* ------------------------------------------------------------------ */
/* 类型定义：运行记录 / 拓扑版本 / 检查点摘要 / 阶段 / 恢复结论          */
/* ------------------------------------------------------------------ */

export type RunStatus = 'success' | 'interrupted'
export type PhaseKey = 'freeze' | 'package' | 'transfer' | 'restore'
export type PhaseState = 'done' | 'failed' | 'skipped'
export type ExportFormat = 'json' | 'csv' | 'markdown'

export interface RunConfig {
  nodes: number
  partitioned: boolean
}

export interface TopologyRef {
  /** 拓扑版本标识，源 / 目标各自保留 */
  version: string
  name: string
  nodes: number
  mode: string
}

export interface SlotSnapshot {
  nodeId: string
  shardIds: string[]
  usedGb: number
  capacityGb: number
  utilizationPct: number
  overCapacity: boolean
}

export interface CapacityReport {
  valid: boolean
  maxUtilizationPct: number
  overloadedNodes: string[]
  slots: SlotSnapshot[]
}

export interface ShardSnapshot {
  id: string
  weightGb: number
  optimizerGb: number
  totalGb: number
  tensorDigest: string
}

export interface CheckpointSummary {
  id: string
  model: string
  globalStep: number
  optimizer: string
  globalBatch: number
  shardCount: number
  tensorBytesGb: number
  optimizerBytesGb: number
  totalBytesGb: number
  digest: string
  integrity: string
}

export interface PhaseRecord {
  key: PhaseKey
  label: string
  /** 该阶段实际耗时（秒）；失败阶段为中断前已用时间，跳过阶段为 0 */
  seconds: number
  state: PhaseState
  note?: string
}

export interface RecoveryResult {
  status: 'verified' | 'incomplete'
  confirmedShards: string[]
  matchedShards: string[]
  expectedShardCount: number
  verifiedCount: number
  percent: number
  digestCheck: 'all-match' | 'partial' | 'none'
  conclusion: string
}

export interface RunRecord {
  /** 运行编号，与界面 run-0248 系列一致，导出全程保留 */
  id: string
  seq: number
  createdAt: string
  /** seed = 内置核对样例组；workbench = 工作台实时产生 */
  source: 'seed' | 'workbench'
  status: RunStatus
  config: RunConfig
  sourceTopology: TopologyRef
  targetTopology: TopologyRef
  targetLayoutDigest: string
  capacity: CapacityReport
  checkpoint: CheckpointSummary
  shards: ShardSnapshot[]
  /** 本次运行的暂停（模拟中断）次数 */
  pauseCount: number
  phases: PhaseRecord[]
  /** 传输阶段耗时（秒） */
  transferSeconds: number
  /** 报告总时长（秒），恒等于 phases 秒数之和 */
  durationSeconds: number
  confirmedShards: string[]
  /** 失败阶段 key；成功运行为 null */
  failedPhase: PhaseKey | null
  failedStageLabel: string | null
  recovery: RecoveryResult
  /** 若由某次中断运行继续而来，记录被续跑的运行编号（历史记录本身不被改写） */
  resumedFrom: string | null
  note: string
}

export interface ConfigGroupReport {
  key: string
  config: RunConfig
  targetTopologyVersion: string
  totalRuns: number
  successRuns: RunRecord[]
  interruptedRuns: RunRecord[]
  successCount: number
  interruptedCount: number
  successAvgDurationSeconds: number | null
  successAvgTransferSeconds: number | null
  successAvgPauseCount: number | null
  phaseAverages: Record<PhaseKey, number> | null
  /** 把失败/未完成运行也计入时的均值，仅用于筛选核对，不进入正式结论 */
  averageIncludingFailedSeconds: number
  excludedIds: string[]
}

export interface FilterVerification {
  rule: string
  configKey: string
  successIds: string[]
  interruptedIds: string[]
  includedInAverageIds: string[]
  excludedFromAverageIds: string[]
  successAverageDurationSeconds: number | null
  phaseAverageSeconds: Record<PhaseKey, number> | null
  /** 错误把失败/未完成运行并入后的均值 */
  averageIfFailedIncludedSeconds: number | null
  /** 污染幅度 = 正确成功均值 - 混入失败后的均值（秒，正值表示均值被拉低） */
  contaminationDeltaSeconds: number | null
  phaseSumInvariantOk: boolean
  invariantCheckedIds: string[]
}

export interface PerformanceReport {
  title: string
  generatedAt: string
  reportVersion: string
  lab: string
  linkBandwidthGbps: number
  phaseLabels: Record<PhaseKey, string>
  sourceTopology: TopologyRef
  records: RunRecord[]
  groups: ConfigGroupReport[]
  filterVerification: FilterVerification
  summary: {
    runCount: number
    successCount: number
    interruptedCount: number
    configGroupCount: number
    appendOnly: boolean
  }
}

/* ------------------------------------------------------------------ */
/* 固定样例数据与确定性计时模型                                          */
/* ------------------------------------------------------------------ */

export const LINK_BANDWIDTH_GBPS = 7.2

export const PHASE_SHORT: Record<PhaseKey, string> = {
  freeze: '冻结',
  package: '打包',
  transfer: '传输',
  restore: '恢复',
}

/** 调度面板四阶段名称，失败阶段使用这里的业务名 */
export const PHASE_STAGE_LABEL: Record<PhaseKey, string> = {
  freeze: '冻结训练步',
  package: '写入临时分片',
  transfer: '提交目标拓扑',
  restore: '恢复并校验',
}

export const SOURCE_TOPOLOGY: TopologyRef = {
  version: 'source-topology/decoder-v4-4worker-parameter-sharding/v1.4.0',
  name: 'decoder-v4 源训练拓扑 · 4 worker · 参数分片',
  nodes: 4,
  mode: 'PARAMETER SHARDING',
}

export const CHECKPOINT: CheckpointSummary = {
  id: 'checkpoint-48200',
  model: 'decoder-v4 / 18B',
  globalStep: 48200,
  optimizer: 'AdamW',
  globalBatch: 512,
  shardCount: seedShards.length,
  tensorBytesGb: seedShards.reduce((sum, shard) => sum + shard.bytes, 0),
  optimizerBytesGb: seedShards.reduce((sum, shard) => sum + shard.optimizerBytes, 0),
  totalBytesGb: seedShards.reduce((sum, shard) => sum + shard.bytes + shard.optimizerBytes, 0),
  digest: checksum(seedShards),
  integrity: 'crc32 verified · tensor/optimizer digest 确定性样例',
}

export function formatRunId(seq: number): string {
  return `run-${String(seq).padStart(4, '0')}`
}

export function nextRunSeq(records: RunRecord[]): number {
  return records.reduce((max, record) => Math.max(max, record.seq), 242) + 1
}

export function configKey(config: RunConfig): string {
  return `${config.nodes}n-${config.partitioned ? 'parameter-sharding' : 'replicated'}`
}

export function targetTopologyRef(config: RunConfig): TopologyRef {
  return {
    version: `target-topology/${config.nodes}-worker-${config.partitioned ? 'parameter-sharding' : 'replicated'}/v1`,
    name: `目标迁移拓扑 · ${config.nodes} 工作节点 · ${config.partitioned ? '参数分片' : '全量复制'}`,
    nodes: config.nodes,
    mode: config.partitioned ? 'PARAMETER SHARDING' : 'REPLICATED',
  }
}

/** FNV-1a，用于目标布局摘要（布局变化即变化） */
export function layoutDigest(text: string): string {
  let hash = 0x811c9dc5
  for (let index = 0; index < text.length; index += 1) {
    hash ^= text.charCodeAt(index)
    hash = Math.imul(hash, 0x01000193)
  }
  return (hash >>> 0).toString(16).padStart(8, '0')
}

export function snapshotShards(): ShardSnapshot[] {
  return seedShards.map((shard) => ({
    id: shard.id,
    weightGb: shard.bytes,
    optimizerGb: shard.optimizerBytes,
    totalGb: shard.bytes + shard.optimizerBytes,
    tensorDigest: shard.tensorHash,
  }))
}

/** 容量重验：与界面节点卡片使用同一套分配与字节数 */
export function evaluateCapacity(config: RunConfig): CapacityReport {
  const baseSlots = allocateShards(config.nodes)
  const slots = config.partitioned
    ? baseSlots
    : baseSlots.map((slot) => ({ ...slot, shards: seedShards.map((shard) => shard.id), capacity: 384 }))

  const snapshots: SlotSnapshot[] = slots.map((slot) => {
    const assigned = seedShards.filter((shard) => slot.shards.includes(shard.id))
    const usedGb = assigned.reduce((sum, shard) => sum + shard.bytes + shard.optimizerBytes, 0)
    return {
      nodeId: slot.id,
      shardIds: [...slot.shards],
      usedGb,
      capacityGb: slot.capacity,
      utilizationPct: Math.round((usedGb / slot.capacity) * 1000) / 10,
      overCapacity: usedGb > slot.capacity,
    }
  })

  return {
    valid: snapshots.every((slot) => !slot.overCapacity),
    maxUtilizationPct: Math.max(...snapshots.map((slot) => slot.utilizationPct)),
    overloadedNodes: snapshots.filter((slot) => slot.overCapacity).map((slot) => `${slot.nodeId} ${slot.usedGb}/${slot.capacityGb} GB`),
    slots: snapshots,
  }
}

/**
 * 确定性阶段耗时模型（默认 4 节点参数分片时与界面原模型一致：8/21/47/18 = 94s）。
 * 总时长一律由阶段秒数求和得到，保证守恒。
 */
export function planPhaseSeconds(_config?: RunConfig): Record<PhaseKey, number> {
  const totalBytes = CHECKPOINT.totalBytesGb
  return {
    freeze: 8,
    package: 1 + Math.round(totalBytes / 16), // 21
    transfer: 2 + Math.round(totalBytes / LINK_BANDWIDTH_GBPS), // 2 + 45 = 47
    restore: 18,
  }
}

export function plannedPhases(config: RunConfig): PhaseRecord[] {
  const seconds = planPhaseSeconds(config)
  return (Object.keys(PHASE_SHORT) as PhaseKey[]).map((key) => ({
    key,
    label: PHASE_SHORT[key],
    seconds: seconds[key],
    state: 'done' as PhaseState,
  }))
}

export function phaseSeconds(record: RunRecord, key: PhaseKey): number {
  return record.phases.find((phase) => phase.key === key)?.seconds ?? 0
}

export function sumPhaseSeconds(phases: PhaseRecord[]): number {
  return phases.reduce((sum, phase) => sum + phase.seconds, 0)
}

export function phaseSumMatchesTotal(record: RunRecord): boolean {
  return sumPhaseSeconds(record.phases) === record.durationSeconds
}

/* ------------------------------------------------------------------ */
/* 运行记录工厂（只追加，每条记录自带完整快照）                          */
/* ------------------------------------------------------------------ */

interface RecordBaseArgs {
  seq: number
  config: RunConfig
  createdAt?: string
  source?: RunRecord['source']
  note?: string
  resumedFrom?: string | null
}

export function buildSuccessRecord(args: RecordBaseArgs & { pauseCount?: number }): RunRecord {
  const id = formatRunId(args.seq)
  const capacity = evaluateCapacity(args.config)
  const phases = plannedPhases(args.config)
  const confirmed = seedShards.map((shard) => shard.id)
  const recovery: RecoveryResult = {
    status: 'verified',
    confirmedShards: [...confirmed],
    matchedShards: [...confirmed],
    expectedShardCount: seedShards.length,
    verifiedCount: confirmed.length,
    percent: 100,
    digestCheck: 'all-match',
    conclusion: `恢复校验通过：${confirmed.length}/${seedShards.length} 分片 tensor/optimizer 摘要全部 MATCH，global step ${CHECKPOINT.globalStep} 一致。`,
  }

  return {
    id,
    seq: args.seq,
    createdAt: args.createdAt ?? new Date().toISOString(),
    source: args.source ?? 'workbench',
    status: 'success',
    config: { ...args.config },
    sourceTopology: SOURCE_TOPOLOGY,
    targetTopology: targetTopologyRef(args.config),
    targetLayoutDigest: layoutDigest(JSON.stringify(capacity.slots.map((slot) => [slot.nodeId, slot.shardIds, slot.capacityGb]))),
    capacity,
    checkpoint: CHECKPOINT,
    shards: snapshotShards(),
    pauseCount: args.pauseCount ?? 0,
    phases,
    transferSeconds: phaseSecondsLike(phases, 'transfer'),
    durationSeconds: sumPhaseSeconds(phases),
    confirmedShards: [...confirmed],
    failedPhase: null,
    failedStageLabel: null,
    recovery,
    resumedFrom: args.resumedFrom ?? null,
    note: args.note ?? '',
  }
}

export function buildInterruptedRecord(
  args: RecordBaseArgs & { confirmedShards?: string[]; pauseCount?: number },
): RunRecord {
  const id = formatRunId(args.seq)
  const confirmed = args.confirmedShards ?? ['S0', 'S1']
  const capacity = evaluateCapacity(args.config)
  const planned = planPhaseSeconds(args.config)
  // 中断发生在传输/提交阶段：按已确认分片比例记录该阶段已用时间（确定性样例）
  const partialTransfer = Math.max(1, Math.round((planned.transfer * confirmed.length) / seedShards.length))

  const phases: PhaseRecord[] = [
    { key: 'freeze', label: PHASE_SHORT.freeze, seconds: planned.freeze, state: 'done', note: `global step ${CHECKPOINT.globalStep} 已固定` },
    { key: 'package', label: PHASE_SHORT.package, seconds: planned.package, state: 'done', note: `边界已确认分片：${confirmed.join('、')}` },
    {
      key: 'transfer',
      label: PHASE_SHORT.transfer,
      seconds: partialTransfer,
      state: 'failed',
      note: '停在提交目标拓扑边界，目标拓扑未提交',
    },
    { key: 'restore', label: PHASE_SHORT.restore, seconds: 0, state: 'skipped', note: '未进入恢复并校验' },
  ]

  const percent = Math.floor((confirmed.length / seedShards.length) * 100)
  const recovery: RecoveryResult = {
    status: 'incomplete',
    confirmedShards: [...confirmed],
    matchedShards: [...confirmed],
    expectedShardCount: seedShards.length,
    verifiedCount: confirmed.length,
    percent,
    digestCheck: confirmed.length === 0 ? 'none' : 'partial',
    conclusion: `中断后未恢复：仅 ${confirmed.length}/${seedShards.length} 分片已确认（${percent}%），提交目标拓扑阶段失败，恢复结论不通过；已确认分片可在续跑时跳过。`,
  }

  return {
    id,
    seq: args.seq,
    createdAt: args.createdAt ?? new Date().toISOString(),
    source: args.source ?? 'workbench',
    status: 'interrupted',
    config: { ...args.config },
    sourceTopology: SOURCE_TOPOLOGY,
    targetTopology: targetTopologyRef(args.config),
    targetLayoutDigest: layoutDigest(JSON.stringify(capacity.slots.map((slot) => [slot.nodeId, slot.shardIds, slot.capacityGb]))),
    capacity,
    checkpoint: CHECKPOINT,
    shards: snapshotShards(),
    pauseCount: args.pauseCount ?? 1,
    phases,
    transferSeconds: partialTransfer,
    durationSeconds: sumPhaseSeconds(phases),
    confirmedShards: [...confirmed],
    failedPhase: 'transfer',
    failedStageLabel: PHASE_STAGE_LABEL.transfer,
    recovery,
    resumedFrom: args.resumedFrom ?? null,
    note: args.note ?? '',
  }
}

function phaseSecondsLike(phases: PhaseRecord[], key: PhaseKey): number {
  return phases.find((phase) => phase.key === key)?.seconds ?? 0
}

/**
 * 内置核对样例：一组同配置（4 节点 / 参数分片）成功运行 run-0243..0245，
 * 一组中断后未恢复运行 run-0246..0247。与界面 run-0248 编号系列衔接。
 */
export function createSeedRecords(): RunRecord[] {
  const config: RunConfig = { nodes: 4, partitioned: true }
  return [
    buildSuccessRecord({ seq: 243, config, createdAt: '2026-12-08T09:24:31+08:00', source: 'seed', note: '核对组 A（成功组）1/3：基线配置全量迁移并通过恢复校验' }),
    buildSuccessRecord({ seq: 244, config, createdAt: '2026-12-08T09:29:58+08:00', source: 'seed', note: '核对组 A（成功组）2/3：同配置复跑，阶段耗时一致' }),
    buildSuccessRecord({ seq: 245, config, createdAt: '2026-12-08T09:35:12+08:00', source: 'seed', note: '核对组 A（成功组）3/3：同配置复跑，阶段耗时一致' }),
    buildInterruptedRecord({ seq: 246, config, createdAt: '2026-12-08T09:41:03+08:00', source: 'seed', note: '核对组 B（中断未恢复组）1/2：模拟中断后未继续，停于提交目标拓扑' }),
    buildInterruptedRecord({ seq: 247, config, createdAt: '2026-12-08T09:47:20+08:00', source: 'seed', note: '核对组 B（中断未恢复组）2/2：模拟中断后未继续，仅 S0、S1 已确认' }),
  ]
}

/* ------------------------------------------------------------------ */
/* 本地归档（只追加持久化；重置参数不会清空）                              */
/* ------------------------------------------------------------------ */

const LEDGER_KEY = 'adc-001.checkpoint-lab.ledger.v1'

export function loadLedger(): RunRecord[] {
  try {
    const raw = window.localStorage.getItem(LEDGER_KEY)
    if (!raw) return createSeedRecords()
    const parsed: unknown = JSON.parse(raw)
    if (!Array.isArray(parsed) || parsed.length === 0) return createSeedRecords()
    return parsed as RunRecord[]
  } catch {
    return createSeedRecords()
  }
}

export function persistLedger(records: RunRecord[]): void {
  try {
    window.localStorage.setItem(LEDGER_KEY, JSON.stringify(records))
  } catch {
    /* 存储不可用时退化为内存归档，不影响导出 */
  }
}

/* ------------------------------------------------------------------ */
/* 报告聚合与筛选                                                       */
/* ------------------------------------------------------------------ */

/** 只有成功且恢复校验通过、且阶段守恒的运行才能进入成功均值 */
export function isSuccessfulRun(record: RunRecord): boolean {
  return record.status === 'success' && record.recovery.status === 'verified' && phaseSumMatchesTotal(record)
}

function average(values: number[]): number | null {
  if (values.length === 0) return null
  return values.reduce((sum, value) => sum + value, 0) / values.length
}

function round1(value: number): number {
  return Math.round(value * 10) / 10
}

export function buildReport(records: RunRecord[]): PerformanceReport {
  const ordered = [...records].sort((a, b) => a.seq - b.seq)

  const groupsMap = new Map<string, RunRecord[]>()
  for (const record of ordered) {
    const key = configKey(record.config)
    const bucket = groupsMap.get(key)
    if (bucket) bucket.push(record)
    else groupsMap.set(key, [record])
  }

  const groups: ConfigGroupReport[] = [...groupsMap.entries()].map(([key, runs]) => {
    const successRuns = runs.filter(isSuccessfulRun)
    const interruptedRuns = runs.filter((record) => record.status === 'interrupted')
    const phaseAverages: Record<PhaseKey, number> | null = successRuns.length
      ? {
          freeze: average(successRuns.map((r) => phaseSeconds(r, 'freeze'))) ?? 0,
          package: average(successRuns.map((r) => phaseSeconds(r, 'package'))) ?? 0,
          transfer: average(successRuns.map((r) => phaseSeconds(r, 'transfer'))) ?? 0,
          restore: average(successRuns.map((r) => phaseSeconds(r, 'restore'))) ?? 0,
        }
      : null

    return {
      key,
      config: { ...runs[0].config },
      targetTopologyVersion: runs[0].targetTopology.version,
      totalRuns: runs.length,
      successRuns,
      interruptedRuns,
      successCount: successRuns.length,
      interruptedCount: interruptedRuns.length,
      successAvgDurationSeconds: average(successRuns.map((r) => r.durationSeconds)),
      successAvgTransferSeconds: average(successRuns.map((r) => r.transferSeconds)),
      successAvgPauseCount: average(successRuns.map((r) => r.pauseCount)),
      phaseAverages,
      averageIncludingFailedSeconds: average(runs.map((r) => r.durationSeconds)) ?? 0,
      excludedIds: interruptedRuns.map((r) => r.id),
    }
  })

  // 筛选核对：优先选择同时含成功组与中断未恢复组的配置组（内置核对样例所在组）
  const verificationGroup = groups.find((group) => group.interruptedCount > 0 && group.successCount > 0) ?? groups[0]
  const invariantCheckedIds = ordered.filter(phaseSumMatchesTotal).map((r) => r.id)
  const invariantOk = invariantCheckedIds.length === ordered.length

  const successAvg = verificationGroup?.successAvgDurationSeconds ?? null
  const contaminatedAvg = verificationGroup ? verificationGroup.averageIncludingFailedSeconds : null

  const filterVerification: FilterVerification = {
    rule: '仅 status=success、recovery.status=verified 且阶段耗时之和等于总时长的运行计入同配置成功均值；interrupted（中断后未恢复）运行只列示，不参与均值。',
    configKey: verificationGroup?.key ?? '',
    successIds: verificationGroup?.successRuns.map((r) => r.id) ?? [],
    interruptedIds: verificationGroup?.interruptedRuns.map((r) => r.id) ?? [],
    includedInAverageIds: verificationGroup?.successRuns.map((r) => r.id) ?? [],
    excludedFromAverageIds: verificationGroup?.interruptedRuns.map((r) => r.id) ?? [],
    successAverageDurationSeconds: successAvg === null ? null : round1(successAvg),
    phaseAverageSeconds: verificationGroup?.phaseAverages
      ? {
          freeze: round1(verificationGroup.phaseAverages.freeze),
          package: round1(verificationGroup.phaseAverages.package),
          transfer: round1(verificationGroup.phaseAverages.transfer),
          restore: round1(verificationGroup.phaseAverages.restore),
        }
      : null,
    averageIfFailedIncludedSeconds: contaminatedAvg === null ? null : round1(contaminatedAvg),
    contaminationDeltaSeconds:
      successAvg === null || contaminatedAvg === null ? null : round1(successAvg - contaminatedAvg),
    phaseSumInvariantOk: invariantOk,
    invariantCheckedIds,
  }

  return {
    title: '迁移性能对比报告',
    generatedAt: new Date().toISOString(),
    reportVersion: '1.0',
    lab: 'Checkpoint Transfer Lab · adc-001',
    linkBandwidthGbps: LINK_BANDWIDTH_GBPS,
    phaseLabels: PHASE_SHORT,
    sourceTopology: SOURCE_TOPOLOGY,
    records: ordered,
    groups,
    filterVerification,
    summary: {
      runCount: ordered.length,
      successCount: ordered.filter(isSuccessfulRun).length,
      interruptedCount: ordered.filter((r) => r.status === 'interrupted').length,
      configGroupCount: groups.length,
      appendOnly: true,
    },
  }
}

/* ------------------------------------------------------------------ */
/* 导出序列化：JSON / CSV / Markdown（与界面共用同一 report 对象）         */
/* ------------------------------------------------------------------ */

export function toJson(report: PerformanceReport): string {
  return JSON.stringify(report, null, 2)
}

function csvCell(value: string | number | null | undefined): string {
  const text = value === null || value === undefined ? '' : String(value)
  if (/[",\n\r]/.test(text)) return `"${text.replace(/"/g, '""')}"`
  return text
}

function phaseValue(record: RunRecord, key: PhaseKey): number {
  return phaseSeconds(record, key)
}

export function toCsv(report: PerformanceReport): string {
  const header = [
    '运行编号', '记录时间(ISO)', '运行状态', '来源拓扑版本', '目标拓扑版本', '目标节点数', '分片模式',
    '检查点ID', '全局step', '分片数', '张量字节GB', '优化器字节GB', '检查点总量GB', '分片字节明细(权重/优化器 GB)',
    '暂停次数', '冻结s', '打包s', '传输s', '恢复s', '阶段耗时合计s', '报告总时长s', '时长守恒',
    '已确认分片', '恢复一致率%', '恢复校验结论', '失败阶段', '失败阶段业务名', '容量校验', '容量最大利用率%',
    '超限节点', '续跑来源', '备注',
  ]
  const lines = [header.map(csvCell).join(',')]

  for (const record of report.records) {
    const shardDetail = record.shards.map((shard) => `${shard.id}=${shard.weightGb}/${shard.optimizerGb}`).join(';')
    const phaseSum = sumPhaseSeconds(record.phases)
    const row = [
      record.id,
      record.createdAt,
      record.status === 'success' ? '成功' : '中断未恢复',
      record.sourceTopology.version,
      record.targetTopology.version,
      record.config.nodes,
      record.config.partitioned ? '参数分片' : '全量复制',
      record.checkpoint.id,
      record.checkpoint.globalStep,
      record.checkpoint.shardCount,
      record.checkpoint.tensorBytesGb,
      record.checkpoint.optimizerBytesGb,
      record.checkpoint.totalBytesGb,
      shardDetail,
      record.pauseCount,
      phaseValue(record, 'freeze'),
      phaseValue(record, 'package'),
      phaseValue(record, 'transfer'),
      phaseValue(record, 'restore'),
      phaseSum,
      record.durationSeconds,
      phaseSum === record.durationSeconds ? 'OK' : 'MISMATCH',
      record.confirmedShards.join('|'),
      record.recovery.percent,
      record.recovery.conclusion,
      record.failedPhase ?? '',
      record.failedStageLabel ?? '',
      record.capacity.valid ? '通过' : '超限',
      record.capacity.maxUtilizationPct,
      record.capacity.overloadedNodes.join(';'),
      record.resumedFrom ?? '',
      record.note,
    ]
    lines.push(row.map(csvCell).join(','))
  }
  return `﻿${lines.join('\r\n')}\r\n`
}

function mdEscape(value: string | number | null | undefined): string {
  return String(value ?? '').replace(/\|/g, '\\|').replace(/\r?\n/g, ' ')
}

export function formatStamp(iso: string): string {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return iso
  return date.toLocaleString('zh-CN', {
    timeZone: 'Asia/Shanghai',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  })
}

export function toMarkdown(report: PerformanceReport): string {
  const fv = report.filterVerification
  const lines: string[] = []
  lines.push('# 迁移性能对比报告')
  lines.push('')
  lines.push(`- 实验：${report.lab}`)
  lines.push(`- 生成时间：${formatStamp(report.generatedAt)}（Asia/Shanghai）`)
  lines.push(`- 输入检查点：${report.sourceTopology.name} → ${report.records[0]?.checkpoint.id ?? CHECKPOINT.id}（step ${CHECKPOINT.globalStep}，${CHECKPOINT.shardCount} shards，Tensor ${CHECKPOINT.tensorBytesGb} GB / Optimizer ${CHECKPOINT.optimizerBytesGb} GB / 合计 ${CHECKPOINT.totalBytesGb} GB，${CHECKPOINT.integrity}）`)
  lines.push(`- 链路带宽模型：${report.linkBandwidthGbps} GB/s；阶段时长模型：冻结 8s / 打包 21s / 传输 47s / 恢复 18s（默认 4 节点参数分片）`)
  lines.push('- 归档方式：运行记录只追加（append-only），修改参数或重置实验不会覆盖历史运行。')
  lines.push('')
  lines.push('## 1. 筛选核对：一组成功运行 vs 一组中断后未恢复运行')
  lines.push('')
  lines.push(`筛选规则：${fv.rule}`)
  lines.push('')
  lines.push('| 核对组 | 运行编号 | 数量 | 总时长(s) | 传输耗时(s) | 暂停次数 | 恢复校验 | 失败阶段 |')
  lines.push('| --- | --- | --- | --- | --- | --- | --- | --- |')
  const successGroupRecords = report.records.filter((r) => fv.successIds.includes(r.id))
  const interruptedGroupRecords = report.records.filter((r) => fv.interruptedIds.includes(r.id))
  lines.push(
    `| 成功组（计入均值） | ${mdEscape(fv.successIds.join(', '))} | ${fv.successIds.length} | ${fv.successAverageDurationSeconds ?? '—'}（均值） | ${fv.phaseAverageSeconds?.transfer ?? '—'}（阶段均值） | 0 | 100% 一致 / 通过 | — |`,
  )
  for (const record of interruptedGroupRecords) {
    lines.push(
      `| 中断未恢复组（排除） | ${record.id} | 1 | ${record.durationSeconds}（实际） | ${record.transferSeconds}（中断前已用） | ${record.pauseCount} | ${record.recovery.percent}% / 不通过 | ${mdEscape(record.failedStageLabel ?? record.failedPhase ?? '—')} |`,
    )
  }
  lines.push('')
  lines.push(`- 正确筛选后同配置成功均值总时长：**${fv.successAverageDurationSeconds ?? '—'}s**（阶段均值 冻结 ${fv.phaseAverageSeconds?.freeze ?? '—'} / 打包 ${fv.phaseAverageSeconds?.package ?? '—'} / 传输 ${fv.phaseAverageSeconds?.transfer ?? '—'} / 恢复 ${fv.phaseAverageSeconds?.restore ?? '—'}）。`)
  lines.push(`- 若错误混入中断未恢复运行，均值为 ${fv.averageIfFailedIncludedSeconds ?? '—'}s（成功均值被拉低 ${fv.contaminationDeltaSeconds ?? '—'}s）；中断运行 ${fv.excludedFromAverageIds.join(', ')} 已排除。`)
  lines.push(`- 时长守恒校验（每条运行阶段耗时之和 = 报告总时长）：${fv.phaseSumInvariantOk ? '全部 OK' : '存在 MISMATCH'}（${fv.invariantCheckedIds.join(', ')}）。`)
  lines.push('')
  lines.push('## 2. 相同运行配置分组对比')
  lines.push('')
  lines.push('| 配置组 | 目标拓扑版本 | 运行数 | 成功 / 中断 | 成功均值总时长(s) | 成功均值传输(s) | 成功均值暂停次数 | 混入失败后的均值(s) | 排除编号 |')
  lines.push('| --- | --- | --- | --- | --- | --- | --- | --- | --- |')
  for (const group of report.groups) {
    lines.push(
      `| ${mdEscape(group.key)} | ${mdEscape(group.targetTopologyVersion)} | ${group.totalRuns} | ${group.successCount} / ${group.interruptedCount} | ${group.successAvgDurationSeconds === null ? '—' : round1(group.successAvgDurationSeconds)} | ${group.successAvgTransferSeconds === null ? '—' : round1(group.successAvgTransferSeconds)} | ${group.successAvgPauseCount === null ? '—' : round1(group.successAvgPauseCount)} | ${round1(group.averageIncludingFailedSeconds)} | ${mdEscape(group.excludedIds.join(', ') || '—')} |`,
    )
  }
  lines.push('')
  lines.push('## 3. 运行记录明细（含拓扑版本 / 检查点摘要 / 分片字节 / 已确认分片 / 失败阶段）')
  lines.push('')
  for (const record of report.records) {
    lines.push(`### ${record.id} · ${record.status === 'success' ? '成功' : '中断后未恢复'}`)
    lines.push('')
    lines.push(`- 记录时间：${formatStamp(record.createdAt)}（${record.createdAt}）；来源：${record.source === 'seed' ? '内置核对样例' : '工作台实时运行'}${record.resumedFrom ? `；续跑自 ${record.resumedFrom}` : ''}`)
    lines.push(`- 源拓扑版本：\`${record.sourceTopology.version}\`（${mdEscape(record.sourceTopology.name)}）`)
    lines.push(`- 目标拓扑版本：\`${record.targetTopology.version}\`（${mdEscape(record.targetTopology.name)}；布局摘要 \`${record.targetLayoutDigest}\`）`)
    lines.push(`- 输入检查点摘要：\`${record.checkpoint.id}\` / ${record.checkpoint.model} / step ${record.checkpoint.globalStep} / ${record.checkpoint.optimizer} / global batch ${record.checkpoint.globalBatch}；${record.checkpoint.shardCount} shards；Tensor ${record.checkpoint.tensorBytesGb} GB + Optimizer ${record.checkpoint.optimizerBytesGb} GB = ${record.checkpoint.totalBytesGb} GB；digest \`${record.checkpoint.digest}\`；${mdEscape(record.checkpoint.integrity)}`)
    lines.push(`- 分片字节数（GB，权重 / 优化器状态 / 合计 / tensor digest）：`)
    lines.push('')
    lines.push('  | Shard | 权重 bytes(GB) | 优化器 bytes(GB) | 合计(GB) | Tensor digest |')
    lines.push('  | --- | --- | --- | --- | --- |')
    for (const shard of record.shards) {
      lines.push(`  | ${shard.id} | ${shard.weightGb} | ${shard.optimizerGb} | ${shard.totalGb} | \`${shard.tensorDigest}\` |`)
    }
    lines.push('')
    lines.push(`- 暂停次数：${record.pauseCount}`)
    lines.push(`- 阶段耗时（秒）：${record.phases.map((phase) => `${phase.label} ${phase.seconds}s[${phase.state}]`).join(' + ')} → 合计 **${record.durationSeconds}s**（守恒：${sumPhaseSeconds(record.phases) === record.durationSeconds ? 'OK' : 'MISMATCH'}）；传输耗时 **${record.transferSeconds}s**`)
    lines.push(`- 容量重验：${record.capacity.valid ? '通过' : '超限'}；最大利用率 ${record.capacity.maxUtilizationPct}%${record.capacity.overloadedNodes.length ? `；超限节点 ${mdEscape(record.capacity.overloadedNodes.join(', '))}` : ''}`)
    lines.push(`- 目标节点布局：${record.capacity.slots.map((slot) => `${slot.nodeId}[${slot.shardIds.join('+') || '空'}] ${slot.usedGb}/${slot.capacityGb}GB`).join('；')}`)
    lines.push(`- 已确认分片：${record.confirmedShards.join(', ') || '无'}（${record.recovery.verifiedCount}/${record.recovery.expectedShardCount}，恢复一致率 ${record.recovery.percent}%）`)
    lines.push(`- 恢复校验结果：${record.recovery.status === 'verified' ? 'verified / 通过' : 'incomplete / 不通过'} —— ${mdEscape(record.recovery.conclusion)}`)
    lines.push(`- 失败阶段：${record.failedPhase ? `${record.failedPhase}（${mdEscape(record.failedStageLabel ?? '')}）` : '无（全阶段完成）'}`)
    if (record.note) lines.push(`- 备注：${mdEscape(record.note)}`)
    lines.push('')
  }
  lines.push('## 4. 参数修改后的重新验证')
  lines.push('')
  lines.push('在工作台调整节点数或参数分片开关后，界面会用同一分配模型立即重算：目标节点容量边界、迁移阶段状态摘要与恢复结论；重算结果只作用于当前视图与后续新运行记录，既有运行记录的快照保持不变（append-only）。')
  lines.push('')
  lines.push('| 配置 | 容量结论 | 最大利用率 | 超限节点 |')
  lines.push('| --- | --- | --- | --- |')
  const seen = new Set<string>()
  for (const record of report.records) {
    const key = configKey(record.config)
    if (seen.has(key)) continue
    seen.add(key)
    lines.push(`| ${mdEscape(key)} | ${record.capacity.valid ? '通过' : '容量超限'} | ${record.capacity.maxUtilizationPct}% | ${mdEscape(record.capacity.overloadedNodes.join(', ') || '无')} |`)
  }
  lines.push('')
  lines.push('---')
  lines.push('*本报告由 Checkpoint Transfer Lab 前端同一报告模型生成；JSON 为完整结构，CSV 为运行级扁平表，Markdown 为核对报告。*')
  return lines.join('\n')
}

export interface SerializedReport {
  filename: string
  mime: string
  content: string
}

export function serializeReport(report: PerformanceReport, format: ExportFormat): SerializedReport {
  if (format === 'json') {
    return { filename: 'migration-performance-report.json', mime: 'application/json;charset=utf-8', content: toJson(report) }
  }
  if (format === 'csv') {
    return { filename: 'migration-performance-report.csv', mime: 'text/csv;charset=utf-8', content: toCsv(report) }
  }
  return { filename: 'migration-performance-report.md', mime: 'text/markdown;charset=utf-8', content: toMarkdown(report) }
}

export function downloadReport(format: ExportFormat, report: PerformanceReport): void {
  const serialized = serializeReport(report, format)
  const blob = new Blob([serialized.content], { type: serialized.mime })
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = serialized.filename
  document.body.appendChild(anchor)
  anchor.click()
  anchor.remove()
  window.setTimeout(() => URL.revokeObjectURL(url), 1500)
}
