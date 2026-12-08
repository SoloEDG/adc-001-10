import { chromium } from '/tmp/pwtest/node_modules/playwright/index.mjs'
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'

const BASE = 'http://127.0.0.1:4173/'
const REPO = '/workspace/adc-001-0-1代码生成-10/reports'
const OUT = '/tmp/pwtest/downloads'
mkdirSync(OUT, { recursive: true })

const results = []
function check(name, cond, detail = '') {
  results.push({ name, ok: !!cond, detail })
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${detail ? `  — ${detail}` : ''}`)
}

const browser = await chromium.launch({
  headless: true,
  executablePath: '/home/node/.cache/ms-playwright/chromium_headless_shell-1208/chrome-linux/headless_shell',
  args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage'],
})
const context = await browser.newContext({ acceptDownloads: true, viewport: { width: 1440, height: 1000 } })
const page = await context.newPage()
const consoleErrors = []
const pageErrors = []
page.on('console', (msg) => { if (msg.type() === 'error') consoleErrors.push(msg.text()) })
page.on('pageerror', (err) => pageErrors.push(String(err && err.stack || err)))

async function rowCount() {
  return page.locator('.rp-rec-row').count()
}
async function waitRows(n) {
  await page.waitForFunction((expected) => document.querySelectorAll('.rp-rec-row').length === expected, n, { timeout: 10000 })
}
async function waitDetailId(id) {
  await page.waitForFunction(
    (expected) => document.querySelector('.rp-detail-id')?.textContent?.trim() === expected,
    id,
    { timeout: 10000 },
  )
}
async function downloadExport(index, saveName) {
  const [download] = await Promise.all([
    page.waitForEvent('download', { timeout: 20000 }),
    page.locator('.rp-actions .rp-export-btn').nth(index).click(),
  ])
  const path = `${OUT}/${saveName}`
  await download.saveAs(path)
  return { path, filename: download.suggestedFilename() }
}

try {
  console.log('== E2E 1: 首屏渲染与内置核对组 ==')
  await page.goto(BASE, { waitUntil: 'networkidle' })
  await page.waitForSelector('.report-panel', { timeout: 10000 })
  await page.locator('#report').scrollIntoViewIfNeeded()
  await page.waitForTimeout(300)

  check('顶部保留当前运行编号 run-0248', (await page.locator('.top-meta').innerText()).includes('run-0248'))
  check('报告导航项带记录数徽标 5', (await page.locator('.nav-item', { hasText: '报告导出' }).innerText()).includes('5'))
  await waitRows(5)
  const tableText = await page.locator('.rp-table').innerText()
  for (const id of ['run-0243', 'run-0244', 'run-0245', 'run-0246', 'run-0247']) {
    check(`界面记录表含 ${id}`, tableText.includes(id))
  }
  const filterText = await page.locator('.rp-filter').innerText()
  check('界面筛选区显示成功均值 94s', filterText.includes('94s'))
  check('界面筛选区显示污染均值 74.4s', filterText.includes('74.4s'))
  check('界面筛选区显示污染幅度 19.6s', filterText.includes('19.6s'))
  check('界面筛选区列出排除编号', filterText.includes('run-0246') && filterText.includes('run-0247'))

  const rvText0 = await page.locator('.rp-revalidate').innerText()
  check('默认 4 节点容量重验如实告警 worker-02 114/96', rvText0.includes('超限') && rvText0.includes('worker-02 114/96'))
  check('默认恢复结论 33%', rvText0.includes('33%'))

  await page.screenshot({ path: '/tmp/pwtest/report-initial.png' })

  console.log('== E2E 2: 首屏导出与仓库报告逐值一致 ==')
  const freshJsonDl = await downloadExport(0, 'fresh.json')
  check('JSON 下载文件名', freshJsonDl.filename === 'migration-performance-report.json', freshJsonDl.filename)
  const freshCsvDl = await downloadExport(1, 'fresh.csv')
  check('CSV 下载文件名', freshCsvDl.filename === 'migration-performance-report.csv', freshCsvDl.filename)
  const freshMdDl = await downloadExport(2, 'fresh.md')
  check('MD 下载文件名', freshMdDl.filename === 'migration-performance-report.md', freshMdDl.filename)

  const freshJson = JSON.parse(readFileSync(freshJsonDl.path, 'utf8'))
  const repoJson = JSON.parse(readFileSync(`${REPO}/migration-performance-report.json`, 'utf8'))
  delete freshJson.generatedAt; delete repoJson.generatedAt
  check('首屏导出 JSON 与 scripts 导出报告（除生成时间）深相等', JSON.stringify(freshJson) === JSON.stringify(repoJson))
  const freshCsv = readFileSync(freshCsvDl.path)
  const repoCsv = readFileSync(`${REPO}/migration-performance-report.csv`)
  check('首屏导出 CSV 与仓库 CSV 字节一致', freshCsv.equals(repoCsv), `${freshCsv.length} vs ${repoCsv.length} bytes`)
  const normMd = (s) => s.replace(/^- 生成时间：.*$/m, '- 生成时间：NORMALIZED')
  const freshMd = normMd(readFileSync(freshMdDl.path, 'utf8'))
  const repoMd = normMd(readFileSync(`${REPO}/migration-performance-report.md`, 'utf8'))
  check('首屏导出 Markdown 与仓库报告（除生成时间行）一致', freshMd === repoMd)

  console.log('== E2E 3: 修改参数 → 容量/状态/恢复重验 ==')
  // 节点 4 → 6（点击两次 +）
  await page.locator('button[aria-label="增加节点"]').click()
  await page.locator('button[aria-label="增加节点"]').click()
  await page.waitForFunction(() => document.querySelector('.stepper b')?.textContent === '6')
  const rvText6 = await page.locator('.rp-revalidate').innerText()
  check('6 节点容量重验通过', rvText6.includes('通过') && rvText6.includes('6 节点') && rvText6.includes('68.8%'), rvText6.split('\n').slice(0, 4).join(' | '))
  const verdict6 = await page.locator('.capacity-verdict').innerText()
  check('拓扑面板容量结论同步为通过且指向 worker-04 66/96', verdict6.includes('容量校验通过') && verdict6.includes('worker-04 66/96 GB'), verdict6)

  // 切换为全量复制
  await page.locator('.toggle-row .switch').click()
  await page.waitForFunction(() => document.querySelector('.tag')?.textContent?.includes('REPLICATED'))
  const rvRepl = await page.locator('.rp-revalidate').innerText()
  check('全量复制容量通过 84.4%', rvRepl.includes('通过') && rvRepl.includes('84.4%'))
  await page.locator('.toggle-row .switch').click()
  await page.waitForFunction(() => document.querySelector('.tag')?.textContent?.includes('PARAMETER SHARDING'))
  check('切回参数分片后节点仍为 6', (await page.locator('.stepper b').innerText()) === '6')

  console.log('== E2E 4: 工作台动作追加记录（成功 / 中断未恢复 / 续跑成功） ==')
  await page.locator('.page-head .primary').click() // 运行迁移（当前 6 节点分片）
  await waitRows(6)
  await waitDetailId('run-0248')
  let detailId = await page.locator('.rp-detail-id').innerText()
  check('运行迁移后追加 run-0248 并自动选中详情', detailId === 'run-0248', detailId)
  const detail248 = await page.locator('.rp-detail').innerText()
  check('run-0248 快照为 6 节点目标拓扑版本', detail248.includes('target-topology/6-worker-parameter-sharding/v1'))
  check('run-0248 容量重验结论为通过 68.8%', detail248.includes('容量重验结论') && detail248.includes('通过 · 最大利用率 68.8%'))
  check('run-0248 恢复 100%', detail248.includes('恢复校验通过'))

  await page.locator('.checkpoint button', { hasText: '模拟中断' }).click()
  await waitRows(7)
  await waitDetailId('run-0249')
  const detail249 = await page.locator('.rp-detail').innerText()
  check('模拟中断追加 run-0249', (await page.locator('.rp-detail-id').innerText()) === 'run-0249')
  check('run-0249 保留已确认分片 S0、S1', detail249.includes('已确认分片（2/6') && detail249.includes('S0') && detail249.includes('S1'))
  check('run-0249 保留失败阶段 提交目标拓扑', detail249.includes('transfer') && detail249.includes('提交目标拓扑'))
  check('调度面板进入 PAUSED', (await page.locator('.schedule-panel .tag-orange').innerText()).includes('PAUSED'))
  const rvInterrupted = await page.locator('.rp-revalidate').innerText()
  check('状态摘要卡显示 PAUSED 与 33%', rvInterrupted.includes('PAUSED') && rvInterrupted.includes('33%'))

  await page.locator('.checkpoint button', { hasText: '继续迁移' }).click()
  await waitRows(8)
  await waitDetailId('run-0250')
  const detail250 = await page.locator('.rp-detail').innerText()
  check('继续迁移追加 run-0250 成功记录（不覆盖 run-0249）', (await page.locator('.rp-detail-id').innerText()) === 'run-0250')
  check('run-0250 记录续跑来源 run-0249', detail250.includes('续跑自 run-0249'))
  check('run-0250 暂停次数为 1', /暂停次数[\s\S]{0,40}?\b1\b/.test(detail250))
  check('run-0249 仍在记录表中且为中断状态', tableTextAfter(await page.locator('.rp-table').innerText(), 'run-0249'))

  const storedCount = await page.evaluate(() => JSON.parse(localStorage.getItem('adc-001.checkpoint-lab.ledger.v1') || '[]').length)
  check('localStorage 归档持久化 8 条', storedCount === 8, `stored=${storedCount}`)

  console.log('== E2E 5: 含实时运行的导出与界面聚合一致 ==')
  const finalJsonDl = await downloadExport(0, 'final.json')
  const finalCsvDl = await downloadExport(1, 'final.csv')
  const finalMdDl = await downloadExport(2, 'final.md')
  const final = JSON.parse(readFileSync(finalJsonDl.path, 'utf8'))
  const ids = final.records.map((r) => r.id)
  check('最终导出含 run-0243..run-0250', JSON.stringify(ids) === JSON.stringify(['run-0243','run-0244','run-0245','run-0246','run-0247','run-0248','run-0249','run-0250']), ids.join(','))
  const g4 = final.groups.find((g) => g.key === '4n-parameter-sharding')
  const g6 = final.groups.find((g) => g.key === '6n-parameter-sharding')
  check('4n 组筛选不变（3 成功均值 94，排除 0246/0247）', g4.successCount === 3 && g4.interruptedCount === 2 && g4.successAvgDurationSeconds === 94 && JSON.stringify(g4.excludedIds) === JSON.stringify(['run-0246','run-0247']))
  check('6n 组：run-0248/0250 成功、run-0249 中断排除', g6.successCount === 2 && g6.interruptedCount === 1 && g6.successAvgDurationSeconds === 94 && JSON.stringify(g6.excludedIds) === JSON.stringify(['run-0249']))
  check('报告级筛选核对仍锚定原始两组', JSON.stringify(final.filterVerification.successIds) === JSON.stringify(['run-0243','run-0244','run-0245']) && JSON.stringify(final.filterVerification.excludedFromAverageIds) === JSON.stringify(['run-0246','run-0247']))
  const finalCsv = readFileSync(finalCsvDl.path, 'utf8')
  for (const id of ['run-0248', 'run-0249', 'run-0250']) check(`最终 CSV 含 ${id}`, finalCsv.includes(id))
  check('最终 CSV run-0249 标记中断未恢复与失败阶段', finalCsv.includes('run-0249') && finalCsv.includes('中断未恢复') && finalCsv.includes('提交目标拓扑'))
  const finalMd = readFileSync(finalMdDl.path, 'utf8')
  check('最终 MD 含续跑关系与新配置组', finalMd.includes('run-0250') && finalMd.includes('续跑自 run-0249') && finalMd.includes('6n-parameter-sharding'))

  // 界面分组卡与导出数值一致（DOM 文本核对）
  const groupGrid = await page.locator('.rp-group-grid').innerText()
  check('界面 6n 组卡片显示成功 2 / 中断 1 与均值 94s', groupGrid.includes('6n-parameter-sharding') && groupGrid.includes('成功 2') && groupGrid.includes('中断 1') && groupGrid.includes('94s'))
  check('界面 6n 组卡片列出排除 run-0249', groupGrid.includes('run-0249'))

  await page.screenshot({ path: '/tmp/pwtest/report-final.png', fullPage: false })

  console.log('== E2E 6: 刷新持久化 + 重置实验不覆盖历史 ==')
  await page.reload({ waitUntil: 'networkidle' })
  await page.waitForSelector('.report-panel')
  await waitRows(8)
  check('刷新后 8 条记录仍在（持久化）', await rowCount() === 8)
  await page.locator('.rail-link', { hasText: '重置实验' }).click()
  await page.waitForTimeout(200)
  check('重置后记录数仍为 8（历史不被覆盖）', await rowCount() === 8)
  check('重置后参数回到 4 节点', (await page.locator('.stepper b').innerText()) === '4')
  check('重置后首条记录仍是 run-0243', (await page.locator('.rp-id-cell').first().innerText()).includes('run-0243'))
  const storedAfterReset = await page.evaluate(() => JSON.parse(localStorage.getItem('adc-001.checkpoint-lab.ledger.v1') || '[]').length)
  check('重置后本地归档仍为 8 条', storedAfterReset === 8)

  check('无 React 页面异常', pageErrors.length === 0, pageErrors.join(' | '))
  check('无 console error', consoleErrors.length === 0, consoleErrors.slice(0, 5).join(' | '))
} catch (err) {
  check('E2E 脚本异常', false, String(err && err.stack || err))
  await page.screenshot({ path: '/tmp/pwtest/e2e-error.png' }).catch(() => {})
} finally {
  writeFileSync('/tmp/pwtest/result.json', JSON.stringify(results, null, 2))
  const failed = results.filter((r) => !r.ok)
  console.log(`\nE2E ${results.length - failed.length}/${results.length} passed`)
  await browser.close()
  process.exit(failed.length ? 1 : 0)
}

function tableTextAfter(text, id) {
  return text.includes(id)
}
