# FeedLearn 开发进度

**当前版本**　0.3.0 Windows 开发预览，构建号 8。**文档版本**　3.0。**数据库版本**　3。

## v0.3.0 交接

- [M2-02](docs/tasks/M2/README.md) 与 [M3-01](docs/tasks/M3/README.md) 合并交付。Ctrl + K 后台检索全文，每页 25 条。智能回顾为可选模式，显示本轮推荐理由，优先回顾稍后和收藏，最近阅读与已掌握降频。退出后按原顺序阅读。详见[使用说明](README.md)。
- 首次打开版本 1 或 2 旧库，自动保存 `feedlearn.db.pre-v3-<时间>.db`，事务应用缺少的迁移并从已有卡片建索引。[回退](docs/03-数据库设计.md)需要旧快照。用 0.2.0 合成库副本验证升级、重建索引与重开，16 张活动卡、2 张归档卡、2 个文件夹及六张原表所有旧字段逐行一致。已测试升级失败回滚。还使用 0.2.0 标准便携包，在独立资料目录打开自动快照副本，六张表内容未变。
- [搜索性能](docs/performance/v0.3.0.md)覆盖 5,000 张长正文卡。双字“连接”首屏约 62 ms，其他四项约 10～11 ms。短词需要扫描，索引增加存储及更新开销。万张混合卡更新实测提交耗时比上版增加，首次迁移和批量确认仍可能阻塞界面。
- 内核格式与 Clippy、桥接格式及类型检查通过。36 项 Rust、20 项无头和 3 项 Windows 测试通过。专项覆盖 6000 次连续翻页、17 张 Windows 截图、500 次代理按键及万张卡片更新。发现最小窗口叠加 150% 软件缩放时来源列表空间不足，调整紧凑布局并增加最小高度断言，单独复测 4 项相关布局和 17 张 Windows 截图，人工确认 150% 下可见两行来源。实体触控板、真实高 DPI 和干净机仍待验证。

## 本地便携包

合并运行一次 `verify.ps1 release` 通过，日志在 `.tools/verify/20261220-150953-156/`，布局复测在 `.tools/verify/20261220-151352-594/` 与 `.tools/bench-eadad089ce51/`。两个最终包均在布局调整后生成，已单独解压、核对资源与版本、以隔离资料启动并检查 SQLite 完整性、版本和六张示例卡。隐藏窗口无可关闭句柄，脚本停止对应进程，未验证手动退出。

| release/ 下的文件 | ZIP | 解压后 | EXE | SHA256 |
| --- | ---: | ---: | ---: | --- |
| FeedLearn-0.3.0-windows.zip | 36.28 MiB | 87.14 MiB | 65.62 MiB | `335E0900B1EBE16CAF0E9AAF3FF906075D8829BCD5084365A8F820A9EE62CCF4` |
| FeedLearn-0.3.0-windows-compact.zip | 9.86 MiB | 19.76 MiB | 19.69 MiB | `689BE6DED00B0F098E2C5FE544B33CD95CE8EA013ADB4066FBE4B38D11AE516A` |

精简包为实验性构建。两包均未签名和上传。当前环境未安装 Inno Setup，未生成安装器。

## 接手方式

1. `git status --short --branch`、`git log -5 --oneline`，先读本文件、[开发约定](AGENTS.md)、[任务清单](docs/tasks/README.md)。
2. 文档/脚本用 `.\scripts\verify.ps1 quick`；Rust 用 `.\scripts\verify.ps1 core`；桌面用 `.\scripts\verify.ps1 ui`（可加 `-Filter`）；交付用 `.\scripts\verify.ps1 release`（包含 full）。成功只回传计数与结论，完整日志在 `.tools/verify/<时间>/`。
3. 合成数据、原始日志和截图在 `.tools/bench*` / `.tools/verify`，不得提交；不要使用真实用户库做故障注入。`scripts/perf.ps1 -Update` 可重跑万张更新测量；`-Visual` 需要合成 visual 档位并人工查看 `shots/`。
4. 下一项是 [M4-01](docs/tasks/README.md)，先确定 RSS 订阅、手动刷新、条件请求与离线缓存的边界，保持 Rust 内核无网络依赖。

## 已保留的历史成果

- v0.2.0 引入文件夹导入与手动增量更新，见[迁移方案](docs/tasks/M2/目录迁移.md)、[性能记录](docs/performance/v0.2.0.md)和 Git 提交 `d2ce079`。

- v0.1.5 完成 M1-05，见[六项复验](docs/reviews/v0.1.5.md)和[性能对比](docs/performance/v0.1.5.md)。

- v0.1.4 增加更新预览、人工确认和归档管理，见[旧版更新实测](docs/performance/v0.1.4.md)。此前的完整交付记录保留在 Git 提交 `ac6a84d`。

- v0.1.2 启动按来源读紧凑索引、摘要按需读取，消除全量排序；v0.1.3 连续 6000 次新卡访问保持稳定并加入分级验证。历史记录见 [v0.1.2](docs/performance/v0.1.2.md)、[v0.1.3](docs/performance/v0.1.3.md) 及 Git 历史。
- 标准/精简构建、应用数据恢复、SQLite 快照与旧版手工验收证据按版本保留在 Git 历史；不带入已完成但未在新版本复测的项目。
