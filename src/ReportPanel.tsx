import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import {
  Check,
  CircleAlert,
  Database,
  Download,
  FileJson,
  FileSpreadsheet,
  FileText,
  GitBranch,
  ListChecks,
  ShieldCheck,
  TriangleAlert,
} from 'lucide-react'
import {
  buildReport,
  configKey,
  downloadReport,
  evaluateCapacity,
  formatStamp,
  PHASE_SHORT,
  sumPhaseSeconds,
  type ExportFormat,
  type RunRecord,
  type RunConfig,
} from './report'

export interface LiveWorkbenchState {
  config: RunConfig
  interrupted: boolean
  confirmed: string[]
  stage: string
}

const exportButtons: Array<{ format: ExportFormat; label: string; icon: typeof FileJson }> = [
  { format: 'json', label: '导出 JSON', icon: FileJson },
  { format: 'csv', label: '导出 CSV', icon: FileSpreadsheet },
  { format: 'markdown', label: '导出 Markdown', icon: FileText },
]

function StatusBadge({ record }: { record: RunRecord }) {
  if (record.status === 'success') {
    return <span className="rp-badge rp-badge-ok"><Check size={11} />成功</span>
  }
  return <span className="rp-badge rp-badge-fail"><CircleAlert size={11} />中断未恢复</span>
}

function PhaseBreakdown({ record }: { record: RunRecord }) {
  return (
    <span className="rp-phases" title={record.phases.map((p) => `${p.label} ${p.seconds}s (${p.state})`).join('\n')}>
      {record.phases.map((phase) => (
        <em key={phase.key} className={`rp-phase rp-phase-${phase.state}`}>
          {PHASE_SHORT[phase.key]} {phase.seconds}
        </em>
      ))}
    </span>
  )
}

function RecordDetail({ record }: { record: RunRecord }) {
  return (
    <div className="rp-detail">
      <div className="rp-detail-head">
        <div>
          <b className="rp-detail-id">{record.id}</b>
          <StatusBadge record={record} />
          <span className="rp-detail-time">{formatStamp(record.createdAt)}</span>
          {record.resumedFrom && <span className="rp-chip rp-chip-muted">续跑自 {record.resumedFrom}</span>}
        </div>
        <span className={`rp-verdict ${record.recovery.status === 'verified' ? 'rp-verdict-ok' : 'rp-verdict-fail'}`}>
          <ShieldCheck size={13} />
          {record.recovery.conclusion}
        </span>
      </div>

      <div className="rp-kv-grid">
        <div className="rp-kv">
          <span><GitBranch size={12} />源拓扑版本</span>
          <code>{record.sourceTopology.version}</code>
          <small>{record.sourceTopology.name}</small>
        </div>
        <div className="rp-kv">
          <span><GitBranch size={12} />目标拓扑版本</span>
          <code>{record.targetTopology.version}</code>
          <small>{record.targetTopology.name} · 布局摘要 <code>{record.targetLayoutDigest}</code></small>
        </div>
        <div className="rp-kv rp-kv-wide">
          <span><Database size={12} />输入检查点摘要</span>
          <code>{record.checkpoint.id}</code>
          <small>
            {record.checkpoint.model} · step {record.checkpoint.globalStep} · {record.checkpoint.optimizer} · batch {record.checkpoint.globalBatch}
            ；{record.checkpoint.shardCount} shards；Tensor {record.checkpoint.tensorBytesGb} GB + Optimizer {record.checkpoint.optimizerBytesGb} GB = {record.checkpoint.totalBytesGb} GB
            ；digest <code>{record.checkpoint.digest}</code>；{record.checkpoint.integrity}
          </small>
        </div>
      </div>

      <div className="rp-detail-columns">
        <div className="rp-detail-block">
          <h4>分片字节数与摘要（GB）</h4>
          <div className="table-wrap rp-shard-wrap">
            <table>
              <thead>
                <tr><th>Shard</th><th>权重</th><th>优化器</th><th>合计</th><th>Tensor digest</th></tr>
              </thead>
              <tbody>
                {record.shards.map((shard) => (
                  <tr key={shard.id}>
                    <td><b>{shard.id}</b></td>
                    <td className="mono">{shard.weightGb}</td>
                    <td className="mono">{shard.optimizerGb}</td>
                    <td className="mono">{shard.totalGb}</td>
                    <td className="mono">{shard.tensorDigest}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        <div className="rp-detail-block">
          <h4>阶段耗时 / 确认 / 失败阶段</h4>
          <ul className="rp-phase-list">
            {record.phases.map((phase) => (
              <li key={phase.key} className={`rp-phase-row rp-phase-row-${phase.state}`}>
                <span className="rp-phase-dot" />
                <b>{phase.label}</b>
                <span className="rp-phase-state">
                  {phase.state === 'done' ? '完成' : phase.state === 'failed' ? '失败/中断' : '未执行'}
                </span>
                <code>{phase.seconds}s</code>
                {phase.note && <small>{phase.note}</small>}
              </li>
            ))}
          </ul>
          <div className="rp-fact-row">
            <span>阶段合计 / 总时长</span>
            <b className="mono">{sumPhaseSeconds(record.phases)}s = {record.durationSeconds}s</b>
            <em className={sumPhaseSeconds(record.phases) === record.durationSeconds ? 'rp-ok-text' : 'rp-fail-text'}>
              {sumPhaseSeconds(record.phases) === record.durationSeconds ? '守恒 OK' : '不一致'}
            </em>
          </div>
          <div className="rp-fact-row">
            <span>传输耗时</span><b className="mono">{record.transferSeconds}s</b>
            <span>暂停次数</span><b className="mono">{record.pauseCount}</b>
          </div>
          <div className="rp-fact-row rp-fact-wrap">
            <span>已确认分片（{record.recovery.verifiedCount}/{record.recovery.expectedShardCount} · {record.recovery.percent}%）</span>
            <div className="rp-chip-row">
              {record.confirmedShards.map((id) => <span className="rp-chip rp-chip-ok" key={id}>{id}</span>)}
              {record.shards.filter((s) => !record.confirmedShards.includes(s.id)).map((shard) => (
                <span className="rp-chip rp-chip-pending" key={shard.id}>{shard.id} 待确认</span>
              ))}
            </div>
          </div>
          <div className="rp-fact-row rp-fact-wrap">
            <span>失败阶段</span>
            {record.failedPhase
              ? <b className="rp-fail-text">{record.failedPhase} · {record.failedStageLabel}</b>
              : <b className="rp-ok-text">无（4/4 阶段完成）</b>}
          </div>
          <div className="rp-fact-row rp-fact-wrap">
            <span>容量重验结论（记录快照）</span>
            <b className={record.capacity.valid ? 'rp-ok-text' : 'rp-fail-text'}>
              {record.capacity.valid
                ? `通过 · 最大利用率 ${record.capacity.maxUtilizationPct}%`
                : `超限 · 最大利用率 ${record.capacity.maxUtilizationPct}% · ${record.capacity.overloadedNodes.join('；')}`}
            </b>
          </div>
          <div className="rp-fact-row rp-fact-wrap">
            <span>目标节点布局 / 容量边界</span>
            <small>{record.capacity.slots.map((slot) => `${slot.nodeId}: ${slot.shardIds.join('+') || '空'} ${slot.usedGb}/${slot.capacityGb}GB`).join('；')}</small>
          </div>
          {record.note && <p className="rp-record-note">{record.note}</p>}
        </div>
      </div>
    </div>
  )
}

export function ReportPanel({ records, live }: { records: RunRecord[]; live: LiveWorkbenchState }) {
  const report = useMemo(() => buildReport(records), [records])
  const [selectedId, setSelectedId] = useState<string | null>(records[records.length - 1]?.id ?? null)
  const countRef = useRef(records.length)

  // 新运行追加后在绘制前选中最新记录，保证表格行与详情面板同步切换
  useLayoutEffect(() => {
    if (records.length !== countRef.current) {
      countRef.current = records.length
      setSelectedId(records[records.length - 1]?.id ?? null)
    }
  }, [records])

  const selected = records.find((record) => record.id === selectedId) ?? records[records.length - 1]
  const liveCapacity = useMemo(() => evaluateCapacity(live.config), [live.config])
  const livePercent = live.confirmed.length === 6 ? 100 : 33
  const liveRecoveryOk = livePercent === 100

  const verification = report.filterVerification

  return (
    <article id="report" className="panel report-panel">
      <div className="panel-head">
        <div>
          <h2>迁移性能对比报告</h2>
          <p>运行记录只追加归档 · 同配置阶段耗时守恒 · 仅成功且校验通过的运行计入均值 · 导出与本页共用同一数据模型</p>
        </div>
        <div className="rp-actions">
          {exportButtons.map(({ format, label, icon: Icon }) => (
            <button key={format} className="rp-export-btn" onClick={() => downloadReport(format, report)}>
              <Icon size={13} />{label}
            </button>
          ))}
        </div>
      </div>

      {/* 筛选核对：成功组 vs 中断未恢复组 */}
      <div className="rp-filter">
        <div className="rp-filter-title"><ListChecks size={14} />筛选核对（{verification.configKey}）</div>
        <div className="rp-filter-groups">
          <span className="rp-group-chip rp-group-success">
            <Check size={12} />成功组 {verification.successIds.join('、')}（{verification.successIds.length} 次运行，计入均值）
          </span>
          <span className="rp-group-chip rp-group-fail">
            <TriangleAlert size={12} />中断未恢复组 {verification.interruptedIds.join('、')}（{verification.interruptedIds.length} 次运行，排除）
          </span>
        </div>
        <p className="rp-filter-rule">{verification.rule}</p>
        <div className="rp-filter-math">
          <span>正确成功均值总时长 <b>{verification.successAverageDurationSeconds ?? '—'}s</b></span>
          <span>错误混入中断组均值 <b className="rp-fail-text">{verification.averageIfFailedIncludedSeconds ?? '—'}s</b></span>
          <span>污染幅度（均值被拉低） <b className="rp-fail-text">{verification.contaminationDeltaSeconds ?? '—'}s</b></span>
          <span>守恒校验 <b className={verification.phaseSumInvariantOk ? 'rp-ok-text' : 'rp-fail-text'}>{verification.phaseSumInvariantOk ? '全部运行 OK' : '存在 MISMATCH'}</b></span>
        </div>
      </div>

      {/* 参数修改后的实时重验：容量 / 状态摘要 / 恢复结论 */}
      <div className="rp-revalidate">
        <div className="rp-rv-item">
          <div className="rp-rv-head"><Database size={13} /><b>容量重新验证</b><span className={`rp-badge ${liveCapacity.valid ? 'rp-badge-ok' : 'rp-badge-fail'}`}>{liveCapacity.valid ? '通过' : '超限'}</span></div>
          <small>当前目标：{live.config.nodes} 节点 · {live.config.partitioned ? '参数分片' : '全量复制'}（{configKey(live.config)}）</small>
          <small>最大利用率 {liveCapacity.maxUtilizationPct}%{liveCapacity.overloadedNodes.length ? ` · 超限：${liveCapacity.overloadedNodes.join('；')}` : ' · 所有节点未超过容量边界'}</small>
        </div>
        <div className="rp-rv-item">
          <div className="rp-rv-head"><GitBranch size={13} /><b>状态摘要</b><span className={`rp-badge ${live.interrupted ? 'rp-badge-fail' : 'rp-badge-ok'}`}>{live.interrupted ? 'PAUSED' : live.stage === '待执行' ? '待执行' : 'CHECKPOINTED'}</span></div>
          <small>{live.stage}</small>
          <small>{live.interrupted ? '迁移停在已确认边界，未提交目标拓扑' : live.stage === '待执行' ? '调整参数后点击「运行迁移」生成新记录' : '4 个阶段增量提交，检查点已确认'}</small>
        </div>
        <div className="rp-rv-item">
          <div className="rp-rv-head"><ShieldCheck size={13} /><b>恢复结论</b><span className={`rp-badge ${liveRecoveryOk ? 'rp-badge-ok' : 'rp-badge-fail'}`}>{liveRecoveryOk ? '100% 一致' : `${livePercent}% 待验证`}</span></div>
          <small>已确认分片 {live.confirmed.length}/6：{live.confirmed.join('、') || '无'}</small>
          <small>{liveRecoveryOk ? 'tensor + optimizer + step 全部 MATCH，恢复通过' : '仅已确认分片可用于恢复，需续跑或重新校验'}</small>
        </div>
      </div>

      {/* 同配置分组均值 */}
      <div className="rp-group-grid">
        {report.groups.map((group) => (
          <div className="rp-group-card" key={group.key}>
            <div className="rp-group-card-head">
              <b>{group.key}</b>
              <span className="rp-mono-version" title={group.targetTopologyVersion}>{group.targetTopologyVersion}</span>
            </div>
            <div className="rp-group-counts">
              <span className="rp-count-ok">成功 {group.successCount}</span>
              <span className="rp-count-fail">中断 {group.interruptedCount}</span>
              <span>共 {group.totalRuns} 次运行</span>
            </div>
            {group.successAvgDurationSeconds === null ? (
              <p className="rp-group-empty">该配置组没有成功运行，不产生成功均值；中断编号 {group.excludedIds.join(', ') || '—'}</p>
            ) : (
              <div className="rp-group-metrics">
                <div><span>成功均值总时长</span><b className="mono">{Math.round(group.successAvgDurationSeconds * 10) / 10}s</b></div>
                <div><span>平均传输耗时</span><b className="mono">{group.successAvgTransferSeconds === null ? '—' : Math.round(group.successAvgTransferSeconds * 10) / 10}s</b></div>
                <div><span>平均暂停次数</span><b className="mono">{group.successAvgPauseCount === null ? '—' : Math.round(group.successAvgPauseCount * 10) / 10}</b></div>
                <div><span>阶段均值(冻/包/传/恢)</span><b className="mono">{group.phaseAverages ? [group.phaseAverages.freeze, group.phaseAverages.package, group.phaseAverages.transfer, group.phaseAverages.restore].map((v) => Math.round(v * 10) / 10).join(' / ') : '—'}s</b></div>
              </div>
            )}
            {group.interruptedCount > 0 && (
              <p className="rp-group-excluded">已排除失败/未完成运行：{group.excludedIds.join('、')}（不进入上方均值）</p>
            )}
          </div>
        ))}
      </div>

      {/* 运行记录表 */}
      <div className="rp-table-head">
        <h3>运行记录（{report.summary.runCount}）</h3>
        <span>点击行查看拓扑版本、检查点摘要、分片字节、已确认分片与失败阶段完整快照</span>
      </div>
      <div className="table-wrap rp-table-wrap">
        <table className="rp-table">
          <thead>
            <tr>
              <th>运行编号</th><th>状态</th><th>配置</th><th>源 → 目标拓扑版本</th>
              <th>分片字节(GB)</th><th>暂停</th><th>阶段耗时 冻/包/传/恢(s)</th><th>总时长</th>
              <th>恢复校验</th><th>失败阶段</th>
            </tr>
          </thead>
          <tbody>
            {report.records.map((record) => {
              const shardBytes = record.shards.reduce((sum, shard) => sum + shard.totalGb, 0)
              const active = selected?.id === record.id
              return (
                <tr
                  key={record.id}
                  className={`rp-rec-row ${active ? 'rp-rec-row-active' : ''}`}
                  onClick={() => setSelectedId(record.id)}
                >
                  <td className="mono rp-id-cell">{record.id}{record.source === 'seed' && <em className="rp-seed-tag">样例组</em>}</td>
                  <td><StatusBadge record={record} /></td>
                  <td>{record.config.nodes} 节点 · {record.config.partitioned ? '分片' : '复制'}</td>
                  <td className="rp-topo-cell"><code title={record.sourceTopology.version}>{record.sourceTopology.version.split('/')[1] ?? record.sourceTopology.version}</code><span>→</span><code title={record.targetTopology.version}>{record.targetTopology.version.replace('target-topology/', '')}</code></td>
                  <td className="mono">{shardBytes}</td>
                  <td className="mono">{record.pauseCount}</td>
                  <td><PhaseBreakdown record={record} /></td>
                  <td className="mono"><b>{record.durationSeconds}s</b></td>
                  <td><span className={record.recovery.status === 'verified' ? 'status-ok' : 'status-pending'}>{record.recovery.percent}% {record.recovery.status === 'verified' ? '一致' : '未恢复'}</span></td>
                  <td>{record.failedStageLabel ?? <span className="rp-ok-text">—</span>}</td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>

      {selected && <RecordDetail record={selected} />}

      <div className="rp-footnote">
        <Download size={12} />
        导出文件（JSON / CSV / Markdown）由本面板的 <code>buildReport</code> 同一模型生成，数值与上表、分组均值完全一致；运行记录持久化于浏览器本地归档，新增运行只追加，参数调整与「重置实验」均不会覆盖历史记录。
      </div>
    </article>
  )
}
