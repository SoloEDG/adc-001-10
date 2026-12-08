# 迁移性能对比报告

- 实验：Checkpoint Transfer Lab · adc-001
- 生成时间：2026/12/09 00:33:38（Asia/Shanghai）
- 输入检查点：decoder-v4 源训练拓扑 · 4 worker · 参数分片 → checkpoint-48200（step 48200，6 shards，Tensor 108 GB / Optimizer 216 GB / 合计 324 GB，crc32 verified · tensor/optimizer digest 确定性样例）
- 链路带宽模型：7.2 GB/s；阶段时长模型：冻结 8s / 打包 21s / 传输 47s / 恢复 18s（默认 4 节点参数分片）
- 归档方式：运行记录只追加（append-only），修改参数或重置实验不会覆盖历史运行。

## 1. 筛选核对：一组成功运行 vs 一组中断后未恢复运行

筛选规则：仅 status=success、recovery.status=verified 且阶段耗时之和等于总时长的运行计入同配置成功均值；interrupted（中断后未恢复）运行只列示，不参与均值。

| 核对组 | 运行编号 | 数量 | 总时长(s) | 传输耗时(s) | 暂停次数 | 恢复校验 | 失败阶段 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 成功组（计入均值） | run-0243, run-0244, run-0245 | 3 | 94（均值） | 47（阶段均值） | 0 | 100% 一致 / 通过 | — |
| 中断未恢复组（排除） | run-0246 | 1 | 45（实际） | 16（中断前已用） | 1 | 33% / 不通过 | 提交目标拓扑 |
| 中断未恢复组（排除） | run-0247 | 1 | 45（实际） | 16（中断前已用） | 1 | 33% / 不通过 | 提交目标拓扑 |

- 正确筛选后同配置成功均值总时长：**94s**（阶段均值 冻结 8 / 打包 21 / 传输 47 / 恢复 18）。
- 若错误混入中断未恢复运行，均值为 74.4s（成功均值被拉低 19.6s）；中断运行 run-0246, run-0247 已排除。
- 时长守恒校验（每条运行阶段耗时之和 = 报告总时长）：全部 OK（run-0243, run-0244, run-0245, run-0246, run-0247, run-0248, run-0249, run-0250）。

## 2. 相同运行配置分组对比

| 配置组 | 目标拓扑版本 | 运行数 | 成功 / 中断 | 成功均值总时长(s) | 成功均值传输(s) | 成功均值暂停次数 | 混入失败后的均值(s) | 排除编号 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 4n-parameter-sharding | target-topology/4-worker-parameter-sharding/v1 | 5 | 3 / 2 | 94 | 47 | 0 | 74.4 | run-0246, run-0247 |
| 6n-parameter-sharding | target-topology/6-worker-parameter-sharding/v1 | 3 | 2 / 1 | 94 | 47 | 0.5 | 77.7 | run-0249 |

## 3. 运行记录明细（含拓扑版本 / 检查点摘要 / 分片字节 / 已确认分片 / 失败阶段）

### run-0243 · 成功

- 记录时间：2026/12/08 09:24:31（2026-12-08T09:24:31+08:00）；来源：内置核对样例
- 源拓扑版本：`source-topology/decoder-v4-4worker-parameter-sharding/v1.4.0`（decoder-v4 源训练拓扑 · 4 worker · 参数分片）
- 目标拓扑版本：`target-topology/4-worker-parameter-sharding/v1`（目标迁移拓扑 · 4 工作节点 · 参数分片；布局摘要 `aa3e0f02`）
- 输入检查点摘要：`checkpoint-48200` / decoder-v4 / 18B / step 48200 / AdamW / global batch 512；6 shards；Tensor 108 GB + Optimizer 216 GB = 324 GB；digest `a91c-e20f-53b8-c184-14da-7f33`；crc32 verified · tensor/optimizer digest 确定性样例
- 分片字节数（GB，权重 / 优化器状态 / 合计 / tensor digest）：

  | Shard | 权重 bytes(GB) | 优化器 bytes(GB) | 合计(GB) | Tensor digest |
  | --- | --- | --- | --- | --- |
  | S0 | 18 | 36 | 54 | `a91c` |
  | S1 | 20 | 40 | 60 | `e20f` |
  | S2 | 16 | 32 | 48 | `53b8` |
  | S3 | 22 | 44 | 66 | `c184` |
  | S4 | 14 | 28 | 42 | `14da` |
  | S5 | 18 | 36 | 54 | `7f33` |

- 暂停次数：0
- 阶段耗时（秒）：冻结 8s[done] + 打包 21s[done] + 传输 47s[done] + 恢复 18s[done] → 合计 **94s**（守恒：OK）；传输耗时 **47s**
- 容量重验：超限；最大利用率 118.8%；超限节点 worker-02 114/96 GB
- 目标节点布局：worker-01[S0+S4] 96/96GB；worker-02[S1+S5] 114/96GB；worker-03[S2] 48/96GB；worker-04[S3] 66/96GB
- 已确认分片：S0, S1, S2, S3, S4, S5（6/6，恢复一致率 100%）
- 恢复校验结果：verified / 通过 —— 恢复校验通过：6/6 分片 tensor/optimizer 摘要全部 MATCH，global step 48200 一致。
- 失败阶段：无（全阶段完成）
- 备注：核对组 A（成功组）1/3：基线配置全量迁移并通过恢复校验

### run-0244 · 成功

- 记录时间：2026/12/08 09:29:58（2026-12-08T09:29:58+08:00）；来源：内置核对样例
- 源拓扑版本：`source-topology/decoder-v4-4worker-parameter-sharding/v1.4.0`（decoder-v4 源训练拓扑 · 4 worker · 参数分片）
- 目标拓扑版本：`target-topology/4-worker-parameter-sharding/v1`（目标迁移拓扑 · 4 工作节点 · 参数分片；布局摘要 `aa3e0f02`）
- 输入检查点摘要：`checkpoint-48200` / decoder-v4 / 18B / step 48200 / AdamW / global batch 512；6 shards；Tensor 108 GB + Optimizer 216 GB = 324 GB；digest `a91c-e20f-53b8-c184-14da-7f33`；crc32 verified · tensor/optimizer digest 确定性样例
- 分片字节数（GB，权重 / 优化器状态 / 合计 / tensor digest）：

  | Shard | 权重 bytes(GB) | 优化器 bytes(GB) | 合计(GB) | Tensor digest |
  | --- | --- | --- | --- | --- |
  | S0 | 18 | 36 | 54 | `a91c` |
  | S1 | 20 | 40 | 60 | `e20f` |
  | S2 | 16 | 32 | 48 | `53b8` |
  | S3 | 22 | 44 | 66 | `c184` |
  | S4 | 14 | 28 | 42 | `14da` |
  | S5 | 18 | 36 | 54 | `7f33` |

- 暂停次数：0
- 阶段耗时（秒）：冻结 8s[done] + 打包 21s[done] + 传输 47s[done] + 恢复 18s[done] → 合计 **94s**（守恒：OK）；传输耗时 **47s**
- 容量重验：超限；最大利用率 118.8%；超限节点 worker-02 114/96 GB
- 目标节点布局：worker-01[S0+S4] 96/96GB；worker-02[S1+S5] 114/96GB；worker-03[S2] 48/96GB；worker-04[S3] 66/96GB
- 已确认分片：S0, S1, S2, S3, S4, S5（6/6，恢复一致率 100%）
- 恢复校验结果：verified / 通过 —— 恢复校验通过：6/6 分片 tensor/optimizer 摘要全部 MATCH，global step 48200 一致。
- 失败阶段：无（全阶段完成）
- 备注：核对组 A（成功组）2/3：同配置复跑，阶段耗时一致

### run-0245 · 成功

- 记录时间：2026/12/08 09:35:12（2026-12-08T09:35:12+08:00）；来源：内置核对样例
- 源拓扑版本：`source-topology/decoder-v4-4worker-parameter-sharding/v1.4.0`（decoder-v4 源训练拓扑 · 4 worker · 参数分片）
- 目标拓扑版本：`target-topology/4-worker-parameter-sharding/v1`（目标迁移拓扑 · 4 工作节点 · 参数分片；布局摘要 `aa3e0f02`）
- 输入检查点摘要：`checkpoint-48200` / decoder-v4 / 18B / step 48200 / AdamW / global batch 512；6 shards；Tensor 108 GB + Optimizer 216 GB = 324 GB；digest `a91c-e20f-53b8-c184-14da-7f33`；crc32 verified · tensor/optimizer digest 确定性样例
- 分片字节数（GB，权重 / 优化器状态 / 合计 / tensor digest）：

  | Shard | 权重 bytes(GB) | 优化器 bytes(GB) | 合计(GB) | Tensor digest |
  | --- | --- | --- | --- | --- |
  | S0 | 18 | 36 | 54 | `a91c` |
  | S1 | 20 | 40 | 60 | `e20f` |
  | S2 | 16 | 32 | 48 | `53b8` |
  | S3 | 22 | 44 | 66 | `c184` |
  | S4 | 14 | 28 | 42 | `14da` |
  | S5 | 18 | 36 | 54 | `7f33` |

- 暂停次数：0
- 阶段耗时（秒）：冻结 8s[done] + 打包 21s[done] + 传输 47s[done] + 恢复 18s[done] → 合计 **94s**（守恒：OK）；传输耗时 **47s**
- 容量重验：超限；最大利用率 118.8%；超限节点 worker-02 114/96 GB
- 目标节点布局：worker-01[S0+S4] 96/96GB；worker-02[S1+S5] 114/96GB；worker-03[S2] 48/96GB；worker-04[S3] 66/96GB
- 已确认分片：S0, S1, S2, S3, S4, S5（6/6，恢复一致率 100%）
- 恢复校验结果：verified / 通过 —— 恢复校验通过：6/6 分片 tensor/optimizer 摘要全部 MATCH，global step 48200 一致。
- 失败阶段：无（全阶段完成）
- 备注：核对组 A（成功组）3/3：同配置复跑，阶段耗时一致

### run-0246 · 中断后未恢复

- 记录时间：2026/12/08 09:41:03（2026-12-08T09:41:03+08:00）；来源：内置核对样例
- 源拓扑版本：`source-topology/decoder-v4-4worker-parameter-sharding/v1.4.0`（decoder-v4 源训练拓扑 · 4 worker · 参数分片）
- 目标拓扑版本：`target-topology/4-worker-parameter-sharding/v1`（目标迁移拓扑 · 4 工作节点 · 参数分片；布局摘要 `aa3e0f02`）
- 输入检查点摘要：`checkpoint-48200` / decoder-v4 / 18B / step 48200 / AdamW / global batch 512；6 shards；Tensor 108 GB + Optimizer 216 GB = 324 GB；digest `a91c-e20f-53b8-c184-14da-7f33`；crc32 verified · tensor/optimizer digest 确定性样例
- 分片字节数（GB，权重 / 优化器状态 / 合计 / tensor digest）：

  | Shard | 权重 bytes(GB) | 优化器 bytes(GB) | 合计(GB) | Tensor digest |
  | --- | --- | --- | --- | --- |
  | S0 | 18 | 36 | 54 | `a91c` |
  | S1 | 20 | 40 | 60 | `e20f` |
  | S2 | 16 | 32 | 48 | `53b8` |
  | S3 | 22 | 44 | 66 | `c184` |
  | S4 | 14 | 28 | 42 | `14da` |
  | S5 | 18 | 36 | 54 | `7f33` |

- 暂停次数：1
- 阶段耗时（秒）：冻结 8s[done] + 打包 21s[done] + 传输 16s[failed] + 恢复 0s[skipped] → 合计 **45s**（守恒：OK）；传输耗时 **16s**
- 容量重验：超限；最大利用率 118.8%；超限节点 worker-02 114/96 GB
- 目标节点布局：worker-01[S0+S4] 96/96GB；worker-02[S1+S5] 114/96GB；worker-03[S2] 48/96GB；worker-04[S3] 66/96GB
- 已确认分片：S0, S1（2/6，恢复一致率 33%）
- 恢复校验结果：incomplete / 不通过 —— 中断后未恢复：仅 2/6 分片已确认（33%），提交目标拓扑阶段失败，恢复结论不通过；已确认分片可在续跑时跳过。
- 失败阶段：transfer（提交目标拓扑）
- 备注：核对组 B（中断未恢复组）1/2：模拟中断后未继续，停于提交目标拓扑

### run-0247 · 中断后未恢复

- 记录时间：2026/12/08 09:47:20（2026-12-08T09:47:20+08:00）；来源：内置核对样例
- 源拓扑版本：`source-topology/decoder-v4-4worker-parameter-sharding/v1.4.0`（decoder-v4 源训练拓扑 · 4 worker · 参数分片）
- 目标拓扑版本：`target-topology/4-worker-parameter-sharding/v1`（目标迁移拓扑 · 4 工作节点 · 参数分片；布局摘要 `aa3e0f02`）
- 输入检查点摘要：`checkpoint-48200` / decoder-v4 / 18B / step 48200 / AdamW / global batch 512；6 shards；Tensor 108 GB + Optimizer 216 GB = 324 GB；digest `a91c-e20f-53b8-c184-14da-7f33`；crc32 verified · tensor/optimizer digest 确定性样例
- 分片字节数（GB，权重 / 优化器状态 / 合计 / tensor digest）：

  | Shard | 权重 bytes(GB) | 优化器 bytes(GB) | 合计(GB) | Tensor digest |
  | --- | --- | --- | --- | --- |
  | S0 | 18 | 36 | 54 | `a91c` |
  | S1 | 20 | 40 | 60 | `e20f` |
  | S2 | 16 | 32 | 48 | `53b8` |
  | S3 | 22 | 44 | 66 | `c184` |
  | S4 | 14 | 28 | 42 | `14da` |
  | S5 | 18 | 36 | 54 | `7f33` |

- 暂停次数：1
- 阶段耗时（秒）：冻结 8s[done] + 打包 21s[done] + 传输 16s[failed] + 恢复 0s[skipped] → 合计 **45s**（守恒：OK）；传输耗时 **16s**
- 容量重验：超限；最大利用率 118.8%；超限节点 worker-02 114/96 GB
- 目标节点布局：worker-01[S0+S4] 96/96GB；worker-02[S1+S5] 114/96GB；worker-03[S2] 48/96GB；worker-04[S3] 66/96GB
- 已确认分片：S0, S1（2/6，恢复一致率 33%）
- 恢复校验结果：incomplete / 不通过 —— 中断后未恢复：仅 2/6 分片已确认（33%），提交目标拓扑阶段失败，恢复结论不通过；已确认分片可在续跑时跳过。
- 失败阶段：transfer（提交目标拓扑）
- 备注：核对组 B（中断未恢复组）2/2：模拟中断后未继续，仅 S0、S1 已确认

### run-0248 · 成功

- 记录时间：2026/12/09 00:33:38（2026-12-08T16:33:38.330Z）；来源：工作台实时运行
- 源拓扑版本：`source-topology/decoder-v4-4worker-parameter-sharding/v1.4.0`（decoder-v4 源训练拓扑 · 4 worker · 参数分片）
- 目标拓扑版本：`target-topology/6-worker-parameter-sharding/v1`（目标迁移拓扑 · 6 工作节点 · 参数分片；布局摘要 `81de916b`）
- 输入检查点摘要：`checkpoint-48200` / decoder-v4 / 18B / step 48200 / AdamW / global batch 512；6 shards；Tensor 108 GB + Optimizer 216 GB = 324 GB；digest `a91c-e20f-53b8-c184-14da-7f33`；crc32 verified · tensor/optimizer digest 确定性样例
- 分片字节数（GB，权重 / 优化器状态 / 合计 / tensor digest）：

  | Shard | 权重 bytes(GB) | 优化器 bytes(GB) | 合计(GB) | Tensor digest |
  | --- | --- | --- | --- | --- |
  | S0 | 18 | 36 | 54 | `a91c` |
  | S1 | 20 | 40 | 60 | `e20f` |
  | S2 | 16 | 32 | 48 | `53b8` |
  | S3 | 22 | 44 | 66 | `c184` |
  | S4 | 14 | 28 | 42 | `14da` |
  | S5 | 18 | 36 | 54 | `7f33` |

- 暂停次数：0
- 阶段耗时（秒）：冻结 8s[done] + 打包 21s[done] + 传输 47s[done] + 恢复 18s[done] → 合计 **94s**（守恒：OK）；传输耗时 **47s**
- 容量重验：通过；最大利用率 68.8%
- 目标节点布局：worker-01[S0] 54/96GB；worker-02[S1] 60/96GB；worker-03[S2] 48/96GB；worker-04[S3] 66/96GB；worker-05[S4] 42/96GB；worker-06[S5] 54/96GB
- 已确认分片：S0, S1, S2, S3, S4, S5（6/6，恢复一致率 100%）
- 恢复校验结果：verified / 通过 —— 恢复校验通过：6/6 分片 tensor/optimizer 摘要全部 MATCH，global step 48200 一致。
- 失败阶段：无（全阶段完成）
- 备注：工作台「运行迁移」：按当前参数执行完整迁移，4 阶段完成并通过恢复校验

### run-0249 · 中断后未恢复

- 记录时间：2026/12/09 00:33:38（2026-12-08T16:33:38.382Z）；来源：工作台实时运行
- 源拓扑版本：`source-topology/decoder-v4-4worker-parameter-sharding/v1.4.0`（decoder-v4 源训练拓扑 · 4 worker · 参数分片）
- 目标拓扑版本：`target-topology/6-worker-parameter-sharding/v1`（目标迁移拓扑 · 6 工作节点 · 参数分片；布局摘要 `81de916b`）
- 输入检查点摘要：`checkpoint-48200` / decoder-v4 / 18B / step 48200 / AdamW / global batch 512；6 shards；Tensor 108 GB + Optimizer 216 GB = 324 GB；digest `a91c-e20f-53b8-c184-14da-7f33`；crc32 verified · tensor/optimizer digest 确定性样例
- 分片字节数（GB，权重 / 优化器状态 / 合计 / tensor digest）：

  | Shard | 权重 bytes(GB) | 优化器 bytes(GB) | 合计(GB) | Tensor digest |
  | --- | --- | --- | --- | --- |
  | S0 | 18 | 36 | 54 | `a91c` |
  | S1 | 20 | 40 | 60 | `e20f` |
  | S2 | 16 | 32 | 48 | `53b8` |
  | S3 | 22 | 44 | 66 | `c184` |
  | S4 | 14 | 28 | 42 | `14da` |
  | S5 | 18 | 36 | 54 | `7f33` |

- 暂停次数：1
- 阶段耗时（秒）：冻结 8s[done] + 打包 21s[done] + 传输 16s[failed] + 恢复 0s[skipped] → 合计 **45s**（守恒：OK）；传输耗时 **16s**
- 容量重验：通过；最大利用率 68.8%
- 目标节点布局：worker-01[S0] 54/96GB；worker-02[S1] 60/96GB；worker-03[S2] 48/96GB；worker-04[S3] 66/96GB；worker-05[S4] 42/96GB；worker-06[S5] 54/96GB
- 已确认分片：S0, S1（2/6，恢复一致率 33%）
- 恢复校验结果：incomplete / 不通过 —— 中断后未恢复：仅 2/6 分片已确认（33%），提交目标拓扑阶段失败，恢复结论不通过；已确认分片可在续跑时跳过。
- 失败阶段：transfer（提交目标拓扑）
- 备注：工作台「模拟中断」：停在已确认边界且未继续，作为中断后未恢复运行归档

### run-0250 · 成功

- 记录时间：2026/12/09 00:33:38（2026-12-08T16:33:38.431Z）；来源：工作台实时运行；续跑自 run-0249
- 源拓扑版本：`source-topology/decoder-v4-4worker-parameter-sharding/v1.4.0`（decoder-v4 源训练拓扑 · 4 worker · 参数分片）
- 目标拓扑版本：`target-topology/6-worker-parameter-sharding/v1`（目标迁移拓扑 · 6 工作节点 · 参数分片；布局摘要 `81de916b`）
- 输入检查点摘要：`checkpoint-48200` / decoder-v4 / 18B / step 48200 / AdamW / global batch 512；6 shards；Tensor 108 GB + Optimizer 216 GB = 324 GB；digest `a91c-e20f-53b8-c184-14da-7f33`；crc32 verified · tensor/optimizer digest 确定性样例
- 分片字节数（GB，权重 / 优化器状态 / 合计 / tensor digest）：

  | Shard | 权重 bytes(GB) | 优化器 bytes(GB) | 合计(GB) | Tensor digest |
  | --- | --- | --- | --- | --- |
  | S0 | 18 | 36 | 54 | `a91c` |
  | S1 | 20 | 40 | 60 | `e20f` |
  | S2 | 16 | 32 | 48 | `53b8` |
  | S3 | 22 | 44 | 66 | `c184` |
  | S4 | 14 | 28 | 42 | `14da` |
  | S5 | 18 | 36 | 54 | `7f33` |

- 暂停次数：1
- 阶段耗时（秒）：冻结 8s[done] + 打包 21s[done] + 传输 47s[done] + 恢复 18s[done] → 合计 **94s**（守恒：OK）；传输耗时 **47s**
- 容量重验：通过；最大利用率 68.8%
- 目标节点布局：worker-01[S0] 54/96GB；worker-02[S1] 60/96GB；worker-03[S2] 48/96GB；worker-04[S3] 66/96GB；worker-05[S4] 42/96GB；worker-06[S5] 54/96GB
- 已确认分片：S0, S1, S2, S3, S4, S5（6/6，恢复一致率 100%）
- 恢复校验结果：verified / 通过 —— 恢复校验通过：6/6 分片 tensor/optimizer 摘要全部 MATCH，global step 48200 一致。
- 失败阶段：无（全阶段完成）
- 备注：从中断运行 run-0249 继续，跳过已确认 S0、S1 后完成迁移与恢复校验

## 4. 参数修改后的重新验证

在工作台调整节点数或参数分片开关后，界面会用同一分配模型立即重算：目标节点容量边界、迁移阶段状态摘要与恢复结论；重算结果只作用于当前视图与后续新运行记录，既有运行记录的快照保持不变（append-only）。

| 配置 | 容量结论 | 最大利用率 | 超限节点 |
| --- | --- | --- | --- |
| 4n-parameter-sharding | 容量超限 | 118.8% | worker-02 114/96 GB |
| 6n-parameter-sharding | 通过 | 68.8% | 无 |

---
*本报告由 Checkpoint Transfer Lab 前端同一报告模型生成；JSON 为完整结构，CSV 为运行级扁平表，Markdown 为核对报告。*