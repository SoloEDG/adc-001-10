# adc-001 Checkpoint Transfer Lab

Local run

```bash
npm ci
npm run dev
```

Container run

```bash
docker compose up --build
```

The workbench runs deterministic checkpoint migration scenarios in the browser. Tensor and optimizer digests are sample data.

## 迁移性能对比报告 / 运行记录

「报告导出」工作区（左侧导航第 6 项，`#report`）提供只追加的运行记录台账与性能对比报告：

- 每条运行记录保留：运行编号（`run-0243` 系列，与顶栏 `run-0248` 衔接）、记录时间、**源/目标拓扑版本**（含目标布局摘要）、**输入检查点摘要**（`checkpoint-48200`、step 48,200、6 shards、Tensor 108 GB + Optimizer 216 GB = 324 GB、digest）、**逐分片字节数**、**暂停次数**、四阶段耗时（冻结/打包/传输/恢复）、**传输耗时**、总时长、**已确认分片**、**恢复校验结果**与**失败阶段**。
- 守恒约束：每条记录的报告总时长恒等于阶段耗时之和（默认 4 节点参数分片模型为 `8 + 21 + 47 + 18 = 94s`，与「迁移耗时估计」面板同源）。
- 筛选规则：只有 `status=success`、恢复校验 `verified` 且阶段守恒的运行进入「相同运行配置」的成功均值；`interrupted`（中断后未恢复）运行只列示并显式排除。
- 内置核对样例：成功组 `run-0243 / run-0244 / run-0245`（同配置 4 节点参数分片，均值 94s），中断未恢复组 `run-0246 / run-0247`（停于「提交目标拓扑」，仅 S0、S1 已确认，33%）。若把中断组错误混入，均值会被拉低到 `74.4s`（污染幅度 19.6s），界面与导出均给出该对照。
- 修改节点数 / 参数分片开关后，报告面板的「容量重新验证 / 状态摘要 / 恢复结论」三卡与拓扑面板容量结论会用同一分配模型立即重算；容量按基线轮询分配如实计算（默认 4 节点时 worker-02 为 114/96 GB 超限，调到 6 节点后最大 66/96 GB 通过；2 节点全量复制 324/384 GB 通过）。
- 工作台动作追加记录：「运行迁移」追加成功记录；「模拟中断」追加中断未恢复记录；「继续迁移」追加带 `resumedFrom` 的成功记录（原中断记录保留）。台账持久化于 `localStorage`（`adc-001.checkpoint-lab.ledger.v1`），「重置实验」只复位参数与瞬时状态，**不覆盖历史运行**。
- 导出：报告面板右上角可下载 `migration-performance-report.json`（完整结构）、`.csv`（运行级扁平表，含全部字段与守恒列）、`.md`（核对报告）；三种格式与界面表格/分组均值由 `src/report.ts` 的同一 `buildReport` 模型生成。

## 核对脚本与已导出报告

```bash
npm run report:verify
```

该脚本（`scripts/verify-report.ts`，Node 22 原生运行 TS）执行 106 项断言：两组核对数据、阶段守恒、筛选均值与污染对照、三种序列化内容、参数变更后的容量重验、只追加归档，并把与首屏导出同构的报告写入 `reports/`：

- `reports/migration-performance-report.json` / `.csv` / `.md` —— 成功组 + 中断未恢复组的 canonical 导出（与浏览器首屏下载逐值一致，CSV 字节一致）。
- `reports/verification.log` —— 模型核对完整输出。
- `reports/e2e/` —— 真实 Chromium（Playwright）端到端核对证据：55 项断言全过（`e2e.log` / `e2e-result.json`）、界面截图、以及在界面中实际执行「运行迁移 → 模拟中断 → 继续迁移」后下载的 8 条运行报告（`ui-export-after-workbench-runs.*`）。
