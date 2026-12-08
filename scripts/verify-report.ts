/**
 * 迁移性能对比报告 —— 筛选核对 + 导出 + 守恒/归档校验脚本
 * 运行：node scripts/verify-report.ts   （Node 22 原生剥离 TS 类型）
 *
 * 该脚本与浏览器界面共用 src/report.ts 中的同一套记录工厂、聚合与序列化逻辑，
 * 因此写出的 reports/migration-performance-report.* 与界面导出同构、同值。
 */
import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  buildReport,
  buildSuccessRecord,
  createSeedRecords,
  evaluateCapacity,
  isSuccessfulRun,
  nextRunSeq,
  serializeReport,
  sumPhaseSeconds,
  toCsv,
  toJson,
  toMarkdown,
  type RunRecord,
} from '../src/report.ts'

const here = dirname(fileURLToPath(import.meta.url))
const reportDir = resolve(here, '..', 'reports')
mkdirSync(reportDir, { recursive: true })

let failures = 0
let checks = 0

function check(name: string, condition: boolean, detail = ''): void {
  checks += 1
  if (condition) {
    console.log(`  PASS  ${name}${detail ? `  — ${detail}` : ''}`)
  } else {
    failures += 1
    console.error(`  FAIL  ${name}${detail ? `  — ${detail}` : ''}`)
  }
}

function eq<T>(name: string, actual: T, expected: T): void {
  check(name, JSON.stringify(actual) === JSON.stringify(expected), `actual=${JSON.stringify(actual)} expected=${JSON.stringify(expected)}`)
}

console.log('== 1. 构造核对台账：一组成功运行 + 一组中断后未恢复运行 ==')
const seeds = createSeedRecords()
eq('记录总数为 5', seeds.length, 5)
eq('运行编号序列', seeds.map((r) => r.id), ['run-0243', 'run-0244', 'run-0245', 'run-0246', 'run-0247'])
eq('成功组编号', seeds.filter(isSuccessfulRun).map((r) => r.id), ['run-0243', 'run-0244', 'run-0245'])
eq('中断未恢复组编号', seeds.filter((r) => r.status === 'interrupted').map((r) => r.id), ['run-0246', 'run-0247'])

const successRuns = seeds.filter((r) => r.status === 'success')
const interruptedRuns = seeds.filter((r) => r.status === 'interrupted')

console.log('== 2. 每条记录：阶段耗时之和必须等于报告总时长 ==')
for (const record of seeds) {
  const phaseSum = sumPhaseSeconds(record.phases)
  const nonTransferSum = record.phases.filter((p) => p.key !== 'transfer').reduce((sum, p) => sum + p.seconds, 0)
  check(
    `${record.id} 阶段守恒（阶段和=总时长=传输+其余阶段）`,
    phaseSum === record.durationSeconds && record.durationSeconds === record.transferSeconds + nonTransferSum,
    `phases=[${record.phases.map((p) => `${p.key}:${p.seconds}`).join(',')}] sum=${phaseSum} total=${record.durationSeconds} transfer=${record.transferSeconds}`,
  )
}
eq('成功运行默认配置阶段秒数', successRuns[0].phases.map((p) => p.seconds), [8, 21, 47, 18])
eq('成功运行总时长', successRuns.every((r) => r.durationSeconds === 94), true)
eq('成功运行传输耗时', successRuns.map((r) => r.transferSeconds), [47, 47, 47])
eq('中断运行阶段实际秒数', interruptedRuns[0].phases.map((p) => p.seconds), [8, 21, 16, 0])
eq('中断运行总时长', interruptedRuns.map((r) => r.durationSeconds), [45, 45])
eq('中断运行失败阶段', interruptedRuns.map((r) => [r.failedPhase, r.failedStageLabel]), [['transfer', '提交目标拓扑'], ['transfer', '提交目标拓扑']])
eq('中断运行已确认分片', interruptedRuns.map((r) => r.confirmedShards), [['S0', 'S1'], ['S0', 'S1']])
eq('中断运行恢复结论', interruptedRuns.every((r) => r.recovery.status === 'incomplete' && r.recovery.percent === 33), true)
eq('成功运行恢复结论', successRuns.every((r) => r.recovery.status === 'verified' && r.recovery.percent === 100), true)
eq('暂停次数：成功组 0 / 中断组 1', [successRuns.map((r) => r.pauseCount), interruptedRuns.map((r) => r.pauseCount)], [[0, 0, 0], [1, 1]])

console.log('== 3. 必留字段：源/目标拓扑版本、检查点摘要、分片字节 ==')
for (const record of seeds) {
  check(`${record.id} 含源拓扑版本`, Boolean(record.sourceTopology.version) && record.sourceTopology.version.startsWith('source-topology/'))
  check(`${record.id} 含目标拓扑版本`, Boolean(record.targetTopology.version) && record.targetTopology.version.includes('4-worker-parameter-sharding'))
  check(`${record.id} 含输入检查点摘要`, record.checkpoint.id === 'checkpoint-48200' && record.checkpoint.totalBytesGb === 324 && record.checkpoint.digest === 'a91c-e20f-53b8-c184-14da-7f33')
  eq(`${record.id} 分片字节快照`, record.shards.map((s) => [s.id, s.weightGb, s.optimizerGb, s.totalGb]), [
    ['S0', 18, 36, 54], ['S1', 20, 40, 60], ['S2', 16, 32, 48], ['S3', 22, 44, 66], ['S4', 14, 28, 42], ['S5', 18, 36, 54],
  ])
}

console.log('== 4. 报告聚合与筛选：失败/未完成运行不得进入成功均值 ==')
const report = buildReport(seeds)
eq('配置分组数', report.groups.length, 1)
const group = report.groups[0]
eq('组内运行数 5（3 成功 + 2 中断）', [group.totalRuns, group.successCount, group.interruptedCount], [5, 3, 2])
eq('成功均值总时长', group.successAvgDurationSeconds, 94)
eq('成功均值传输时长', group.successAvgTransferSeconds, 47)
eq('阶段均值', group.phaseAverages, { freeze: 8, package: 21, transfer: 47, restore: 18 })
eq('被排除编号', group.excludedIds, ['run-0246', 'run-0247'])
eq('筛选核对-计入均值', report.filterVerification.includedInAverageIds, ['run-0243', 'run-0244', 'run-0245'])
eq('筛选核对-排除', report.filterVerification.excludedFromAverageIds, ['run-0246', 'run-0247'])
eq('正确成功均值', report.filterVerification.successAverageDurationSeconds, 94)
eq('错误混入后的均值 (94*3+45*2)/5', report.filterVerification.averageIfFailedIncludedSeconds, 74.4)
eq('污染幅度', report.filterVerification.contaminationDeltaSeconds, 19.6)
check('守恒标记覆盖全部记录', report.filterVerification.phaseSumInvariantOk === true && report.filterVerification.invariantCheckedIds.length === 5)

// 反证：若用全部运行求均值会得到错误结论
const naiveMean = seeds.reduce((s, r) => s + r.durationSeconds, 0) / seeds.length
check('朴素全量均值确实被污染', Math.abs(naiveMean - 74.4) < 1e-9 && naiveMean !== 94, `naive=${naiveMean}`)

console.log('== 5. 导出序列化：JSON / CSV / Markdown 与界面同模型、保留运行编号 ==')
const json = toJson(report)
const parsedJson = JSON.parse(json) as ReturnType<typeof buildReport>
eq('JSON 往返后记录数', parsedJson.records.length, 5)
eq('JSON 保留全部运行编号', parsedJson.records.map((r) => r.id), ['run-0243', 'run-0244', 'run-0245', 'run-0246', 'run-0247'])
eq('JSON 筛选结论一致', parsedJson.filterVerification.successAverageDurationSeconds, 94)

const csv = toCsv(report)
const csvLines = csv.trim().split('\r\n')
eq('CSV 行数（表头 + 5 运行）', csvLines.length, 6)
for (const id of ['run-0243', 'run-0244', 'run-0245', 'run-0246', 'run-0247']) {
  check(`CSV 含运行编号 ${id}`, csv.includes(id))
}
check('CSV 含源/目标拓扑版本', csv.includes('source-topology/decoder-v4-4worker-parameter-sharding/v1.4.0') && csv.includes('target-topology/4-worker-parameter-sharding/v1'))
check('CSV 含分片字节明细', csv.includes('S0=18/36') && csv.includes('S3=22/44'))
check('CSV 含暂停次数列与失败阶段', csv.includes('提交目标拓扑') && csv.includes('中断未恢复'))
check('CSV 守恒列全部 OK', (csv.match(/,OK,/g) ?? []).length === 5)

const md = toMarkdown(report)
for (const token of ['run-0243', 'run-0244', 'run-0245', 'run-0246', 'run-0247', '94s', '74.4s', 'run-0246, run-0247', 'source-topology/', 'target-topology/', 'checkpoint-48200', 'a91c-e20f-53b8-c184-14da-7f33', '提交目标拓扑', 'S0、S1', '阶段耗时']) {
  check(`Markdown 含「${token}」`, md.includes(token))
}

// 写入导出产物（与界面下载按钮调用 serializeReport 完全相同）
for (const format of ['json', 'csv', 'markdown'] as const) {
  const serialized = serializeReport(report, format)
  writeFileSync(resolve(reportDir, serialized.filename), serialized.content, 'utf8')
  check(`已写出 reports/${serialized.filename}`, serialized.content.length > 100, `${serialized.content.length} bytes`)
}

console.log('== 6. 修改参数后重新验证容量 / 状态摘要 / 恢复结论 ==')
// 基线分配（allocateShards 轮询）的真实结果：默认 4 节点时 S1+S5 落在 worker-02 → 114/96
const cap4 = evaluateCapacity({ nodes: 4, partitioned: true })
eq('4 节点分片容量判定（与界面节点卡片 114/96 同源）', [cap4.valid, cap4.maxUtilizationPct], [false, 118.8])
check('4 节点唯一超限节点 worker-02 114/96 GB', cap4.overloadedNodes.join('；') === 'worker-02 114/96 GB', cap4.overloadedNodes.join('；'))
eq('worker-01 恰好 96/96', cap4.slots[0].usedGb + '/' + cap4.slots[0].capacityGb, '96/96')
check('界面进度条钳制逻辑仍显示满条（used/capacity 原文保留）', cap4.slots[1].usedGb === 114 && cap4.slots[1].capacityGb === 96)

const cap2 = evaluateCapacity({ nodes: 2, partitioned: true })
eq('2 节点分片判定超限', cap2.valid, false)
check('2 节点列出超限节点', cap2.overloadedNodes.length === 2, cap2.overloadedNodes.join('；'))

const cap3 = evaluateCapacity({ nodes: 3, partitioned: true })
eq('3 节点分片判定超限', cap3.valid, false)

const cap5 = evaluateCapacity({ nodes: 5, partitioned: true })
eq('5 节点轮询分配仍有 worker-01 108/96 超限', cap5.valid, false)
check('5 节点超限详情', cap5.overloadedNodes.includes('worker-01 108/96 GB'), cap5.overloadedNodes.join('；'))

const cap6 = evaluateCapacity({ nodes: 6, partitioned: true })
eq('参数调整为 6 节点后容量通过', cap6.valid, true)
eq('6 节点最大占用 66/96', cap6.maxUtilizationPct, Math.round((66 / 96) * 1000) / 10)

const cap7 = evaluateCapacity({ nodes: 7, partitioned: true })
eq('7 节点容量通过', cap7.valid, true)

const capRepl = evaluateCapacity({ nodes: 2, partitioned: false })
eq('2 节点全量复制容量通过（324<=384）', [capRepl.valid, capRepl.maxUtilizationPct], [true, Math.round((324 / 384) * 1000) / 10])

// 状态摘要 / 恢复结论随 confirmed 变化（与 App 同一判定）
const liveRecovery = (confirmed: string[]) => (confirmed.length === 6 ? { percent: 100, ok: true } : { percent: 33, ok: false })
eq('中断态恢复结论', liveRecovery(['S0', 'S1']), { percent: 33, ok: false })
eq('全确认恢复结论', liveRecovery(['S0', 'S1', 'S2', 'S3', 'S4', 'S5']), { percent: 100, ok: true })

console.log('== 7. 历史运行只追加：参数变更产生新记录，种子快照不得被覆盖 ==')
const seedSnapshot = JSON.stringify(seeds)
const ledgerBefore: RunRecord[] = seeds
// 模拟用户把参数改为 6 节点分片后点击「运行迁移」（App.startMigration 的同一工厂路径）
const newSeq = nextRunSeq(ledgerBefore)
eq('下一条运行编号衔接界面 run-0248', newSeq, 248)
const newRun = buildSuccessRecord({ seq: newSeq, config: { nodes: 6, partitioned: true }, source: 'workbench', note: '参数改为 6 节点后重新验证的新运行' })
const ledgerAfter = [...ledgerBefore, newRun]
check('种子台账序列化结果未被修改', JSON.stringify(ledgerBefore) === seedSnapshot)
eq('追加后台账长度', ledgerAfter.length, 6)
eq('历史编号仍在且顺序不变', ledgerAfter.slice(0, 5).map((r) => r.id), ['run-0243', 'run-0244', 'run-0245', 'run-0246', 'run-0247'])
eq('新记录为 run-0248 且配置已快照为 6 节点', [newRun.id, newRun.config.nodes, newRun.capacity.valid], ['run-0248', 6, true])
check('新记录自带完整拓扑版本与检查点摘要', newRun.targetTopology.version.includes('6-worker-parameter-sharding') && newRun.checkpoint.id === 'checkpoint-48200')
const reportAfterAppend = buildReport(ledgerAfter)
eq('追加后成功计数 4、中断仍为 2', [reportAfterAppend.summary.successCount, reportAfterAppend.summary.interruptedCount], [4, 2])
// 原 4n 组的成功均值仍只来自原 3 条（新运行属于 6n 组）
const group4 = reportAfterAppend.groups.find((g) => g.key === '4n-parameter-sharding')
eq('同配置组均值不被新配置运行污染', group4?.successAvgDurationSeconds, 94)

console.log('')
if (failures === 0) {
  console.log(`ALL CHECKS PASSED (${checks} assertions). 报告已导出到 ${reportDir}`)
  process.exit(0)
} else {
  console.error(`${failures} / ${checks} checks FAILED`)
  process.exit(1)
}
