# FeedLearn 开发进度

**当前版本**　0.5.0 Windows 开发预览，构建号 11。**文档版本**　3.0。**数据库版本**　6。

## v0.5.0 交接

- [M4-04](docs/tasks/M4/README.md) 自动刷新可选 15、30、60 或 180 分钟，默认关闭，限应用运行时。暂停保留缓存，确认退订只清理对应来源和文章、标记、解析设置，不清理历史备份。
- [M5-01](docs/tasks/M5/README.md) 通过“备份与迁移”导出或导入 JSON。上限 64 MiB，明文包含路径、正文和完整订阅地址。导入先校验、预览、备份当前库，再整体替换。自动刷新复位为关闭。不会合并两份库或重新映射文件夹路径。
- [数据库升级](docs/03-数据库设计.md) 首次打开版本 1～5 的磁盘库会保存 `feedlearn.db.pre-v6-<时间>.db`。用 0.4.1 内核打开升级前的公开源测试库快照副本并逐行核对 13 张表。故障用例验证版本 5 迁移失败回滚。
- 独立桌面测试使用公开 Rust 博客和隔离资料。核对开启刷新、刷新到期前后、重开、导出、退订、预览取消与确认恢复。10 篇及收藏恢复，未使用个人资料。
- 53 项 Rust 用例（首批 51 项，迁移测试新增 2 项后专项 4 项重跑），22 项无头、4 项 Windows 通过。连续翻页 6000 次，首尾各 500 次均值 0.578 ms、0.586 ms，搜索约 165.14 ms，内存采样 14/14。500 次代理按键、万卡更新通过，两份笔记提交分别为 389.19 ms 和 361.40 ms。24 张截图检查通过，人工查看了订阅、自动刷新、退订及迁移界面。真实高 DPI、实体触控板、干净机待测。

## 本地便携包

按 `release` 分段验证。首轮 `.tools/verify/20261220-164942-187/` 发现定时器导致设置变更后界面重建。修复后从桌面检查继续至翻页，见 `.tools/verify/050-followup-165206/`。截图完成标记仍为旧计数，修正后从截图复测至构建，见 `.tools/verify/050-followup-165534/`。额外迁移用例记录在 `.tools/transfer050.log`。

原窗口正在运行，默认单实例检查停止。改用 `smoke.ps1 -IsolatedId`，先验证原包清单，再修改解压副本的应用 ID。未验证原 ID 下的启动和转发。两个包均单独解压并核对资源和版本，用隔离资料启动，核对数据库完整性、版本 6 和六张示例卡。隐藏窗口无可关闭句柄时由脚本停止对应测试进程，未验证手动退出。

| release/ 下的文件 | ZIP | 解压后 | EXE | SHA256 |
| --- | ---: | ---: | ---: | --- |
| FeedLearn-0.5.0-windows.zip | 36.50 MiB | 87.71 MiB | 66.18 MiB | `BF9647AA7D820FF4E3C5DF9A13405E7AF0767CE313D5DF2DADFE2AD3F208DEC5` |
| FeedLearn-0.5.0-windows-compact.zip | 10.70 MiB | 21.31 MiB | 21.21 MiB | `9AC80E2973107FBD901EA94F4E65E5CABB985235A827A83CBA5B7321D0E57D94` |

精简包为实验性构建。两包均未签名和上传。当前环境未安装 Inno Setup，未生成安装器。

## 接手方式

1. `git status --short --branch`、`git log -5 --oneline`，先读本文件、[开发约定](AGENTS.md)、[任务清单](docs/tasks/README.md)。
2. 文档/脚本用 `.\scripts\verify.ps1 quick`；Rust 用 `.\scripts\verify.ps1 core`；桌面用 `.\scripts\verify.ps1 ui`（可加 `-Filter`）；交付用 `.\scripts\verify.ps1 release`（包含 full）。成功只回传计数与结论，完整日志在 `.tools/verify/<时间>/`。
3. 合成数据、原始日志和截图在 `.tools/bench*` / `.tools/verify`，不得提交；不要使用真实用户库做故障注入。`scripts/perf.ps1 -Update` 可重跑万张更新测量；`-Visual` 需要合成 visual 档位并人工查看 `shots/`。
4. 下一项为 [M6-01](docs/tasks/README.md)，先设计 WebDAV 手动备份、凭据存储和失败恢复，不自动同步或覆盖远端。

## 已保留的历史成果

- v0.4.1 补齐正文、摘要回退及逐源解析，见 [M4](docs/tasks/M4/README.md) 和 Git 提交 `cb1eeb6`。

- v0.4.0 引入 RSS、Atom 与 7∶3 混合阅读，见 [M4](docs/tasks/M4/README.md) 和 Git 提交 `10e7f99`。

- v0.3.0 引入全文检索、稍后再看与可选的智能回顾，见[性能记录](docs/performance/v0.3.0.md)和 Git 提交 `6acf044`。

- v0.2.0 引入文件夹导入与手动增量更新，见[迁移方案](docs/tasks/M2/目录迁移.md)、[性能记录](docs/performance/v0.2.0.md)和 Git 提交 `d2ce079`。

- v0.1.5 完成 M1-05，见[六项复验](docs/reviews/v0.1.5.md)和[性能对比](docs/performance/v0.1.5.md)。

- v0.1.4 增加更新预览、人工确认和归档管理，见[旧版更新实测](docs/performance/v0.1.4.md)。此前的完整交付记录保留在 Git 提交 `ac6a84d`。

- v0.1.2 启动按来源读紧凑索引、摘要按需读取，消除全量排序；v0.1.3 连续 6000 次新卡访问保持稳定并加入分级验证。历史记录见 [v0.1.2](docs/performance/v0.1.2.md)、[v0.1.3](docs/performance/v0.1.3.md) 及 Git 历史。
- 标准/精简构建、应用数据恢复、SQLite 快照与旧版手工验收证据按版本保留在 Git 历史；不带入已完成但未在新版本复测的项目。
