# 用量优化：常驻容器 → 定时唤醒采集（2026-11-24）→ 安静模式 + 每小时节拍（2026-11-26 C+）

## C+ 追加（2026-11-26）

11-24 上线后实测（见 verification.json `post_c_measurement`）：新日均 ~2,800 点
（旧 ~4,100），PG 仍占 70%。根因：`Coordinator._run` 每 5 秒自探活 + 租约心跳，
**进程活着就跑**——容器被自己的循环拖着几乎不睡（`_state` 更新 203 次/小时 ≈ 满速），
共享 PG 因心跳始终"有使用"而持续计费。

C+ 修复：

- **活动窗口门控**：协调器只在窗口内（tick 周期中、写入突发后）发心跳/探活；
  缓存待恢复（invalid/rebuilding）仍保持活跃。窗口外循环零网络。
- **写路径自愈**：安静期租约过期后，用户写入同步重取租约（`_write_reacquire`，
  ~1 秒），成功后开一个短突发窗口；失败按原 PersistenceReadOnly 语义拒绝。
- **周期主动取租**：`ensure_writer()` 取代纯轮询 `can_write`，tick 周期开始
  开 20 分钟窗口，结束即关（`end_activity`）。
- **节拍放宽**：定时器 `0 15,45 * * * * *` → `0 15 * * * * *`（每小时 :15）。
  推送判定窗口（提前量开启→开球时刻）不受影响；nowcast 新鲜度（25 分钟）在
  60 分钟节拍下大半时间超龄，推送自动回退到 3 小时新鲜的官方预报概率。
- 测试：`tests/test_quiet_mode.py` 7 例（门控、零网络安静、心跳续租、
  ensure_writer、写自愈、周期开关窗），全量 228 通过。

预期：日均 ~2,800 → ~1,000 点（容器真正休眠 + PG 只在周期窗口活跃 + 函数 24 次/天）。


## 背景

个人版套餐（3000 资源点/月）下，2026-11-10 起账单周期内两项消耗失控：

| 项 | 14 天消耗 | 全月折算 | 根因 |
|---|---|---|---|
| 云托管 CPU/内存 | 98.85 核时 / 197.69 GB·时 | ~9.5 万点 | Min=1 常驻：0.25 核 × 7×24 |
| PostgreSQL 计算 | 86.61 核时 | ~6.4 万点 | 持久化租约**每 20 秒心跳**写 `_state`，使共享实例每个 5 分钟计费窗口都"有使用"（86.61 ≈ 0.5 核 × 半数窗口 × 14.4 天，与心跳节奏完全吻合） |

## 方案（定时唤醒模式）

容器缩容到 0，采集改为云函数定时唤醒：

```
Timer (cron 0 15,45 * * * * *)          CloudRun weather-helper (Min=0, Max=1)
  └─ 云函数 weather-helper-tick ─POST─▶ /api/admin/tick (X-Admin-Token)
       ├─ 冷启动：缓存重建期间 API 503 → 函数每 5s 重试（2~4 分钟）
       ├─ 周期：按 kv 戳门控跑到期任务（热任务同步、长任务后台线程）
       └─ 轮询 GET /api/admin/tick 至周期完成（函数超时 600s）
```

### 代码改动

- `backend/app/tick.py`（新增）：staleness 门控的采集周期。任务清单与间隔沿用
  `scheduler.JOBS`；每任务上次运行时间戳持久化于 `kv_cache`（`tick:last:*`，
  跨重启有效）。`purge`/`climate_update`/`database_backup` 在后台线程串行执行。
- `backend/app/api/admin.py`：`POST /api/admin/tick`（发起周期，单飞）、
  `GET /api/admin/tick`（周期状态 + 各任务戳）。
- `backend/app/scheduler.py`：`note_external_run()` 把 tick 驱动的运行记入
  管理看板的任务状态；进程内调度器保留，由 `SCHEDULER_ENABLED` 开关。
- `backend/app/services/push.py`：Web Push 判定窗口从 ±5 分钟带加宽为
  「提前量开启（-5 分钟早开）→ 开球时刻」，避免 30 分钟节拍整体跳过窗口；
  过期（开球后 10 分钟）静默关闭，无雨不推送（语义不变）。
- `cloudfunctions/weather-helper-tick/`（新增）：零依赖 Node 18+ Event 函数。
- 测试：`tests/test_tick.py`（门控/戳回写/周期执行/异常隔离）、
  `tests/test_push_window.py`（窗口判定）。全量 220 通过。

### 线上配置变更

| 项 | 旧 | 新 |
|---|---|---|
| 云托管 MinNum | 1 | 0（MaxNum 保持 1，单写租约不允许 >1） |
| `SCHEDULER_ENABLED` | （默认 true） | `false` |
| `FIRST_BOOT_INGEST_ENABLED` | （默认 true） | `false`（防止每次唤醒无条件重抓） |
| 新增 `TICK_WAIT_SECONDS` | — | `90` |
| 云函数 | — | `weather-helper-tick`，cron `0 15,45 * * * * *`，内存 128M，超时 600s |

## 已知代价与后续可选优化

- **冷启动 503 窗口**：每次从 0 唤醒需全量重建查询缓存（~60 万行，2~4 分钟），
  期间业务 API 503。用户低峰访问也会触发。若不可接受，可评估：快照页并行拉取、
  RPC 增量同步协议、或恢复定时扩缩容（白天保 1 实例）。
- **采集密度减半**：nowcast/观测从 12~15 分钟一次变为 30 分钟一次；
  预报验证与临近预报精度略降（nowcast 25 分钟新鲜度在 30 分钟节拍下约半数时间超龄，
  推送判定自动回退到 3 小时新鲜的官方预报概率）。
- **PG 消耗构成变化**：心跳随容器休眠消失，剩余消耗集中在每轮唤醒的缓存重建
  与提交窗口。真实降幅以账单周期数据为准（见下方验证）。

## 验证

部署后核对（证据补录于本目录 `verification.json`）：

- [ ] 函数日志：每小时两次触发，wake 尝试数、poll 次数、`ok: true`
- [ ] `pg_stat_user_tables`：`_state` 更新次数按 tick 突增（而非每 20 秒线性增长）
- [ ] 云托管实例在无流量时 `ScaleStatus: zero`
- [ ] 业务抽查：`/api/health` 正常、看板新鲜度按 :15/:45 推进、推送按时到达
- [ ] 下一个账单周期资源点降幅

## 暂停运行（2026-11-28）

账户资源点仅剩约 200（C+ 实测日均 1,069 点），已删除定时触发器
`tick-timer-hourly`（函数本体保留，闲置免费）。残余消耗 <5 点/天
（PG 存储 + COS 备份存储）。恢复方式：

- **临时演示**：直接打开线上地址——访问自动唤醒容器，TICK_ON_BOOT
  会补抓过期数据（约 4 分钟），单次访问约 5 点。
- **恢复常态**：重建触发器即可
  （`manageFunctions createFunctionTrigger`，cron `0 15 * * * * *`）。

⚠️ 环境套餐 2026-12-09 到期且未开自动续费；PG 数据与加密备份桶
均为环境内资源，不续费最终随环境销毁。若确定不续费，到期前应把
`weather-helper-backups` 桶内最新加密备份下载到本地保存。
