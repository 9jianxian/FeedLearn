# FeedLearn 开发进度

**当前版本**　0.5.1 Windows 开发预览，构建号 12。**文档版本**　3.0。**数据库版本**　6。

## v0.5.1 交接

- [M5-02](docs/tasks/M5/README.md) 统一整理导入的笔记。左下角打开笔记管理，按文件名、路径或来源筛选，查看笔记及其归档，可单份或勾选多份移除。内置示例、订阅不进入笔记删除清单。清理会删除对应卡片、归档、学习标记和续读记录，保留原文件与历史备份。
- [界面规范](docs/04-UI设计规范.md) 顶部切换阅读范围、搜索和导入笔记。左下角集中管理笔记、订阅和备份。文件夹管理从笔记管理进入。项目首页使用内置示例的 Windows 实际截图。
- 沿用 0.5.0 的数据库版本，无需新迁移。更新前可创建快照。删除后的标记需要从操作前备份找回，重新导入文件只恢复正文。[备份说明](docs/03-数据库设计.md)。
- 56 项 Rust、23 项无头、4 项 Windows 测试通过。覆盖批量移除、事务回滚、文件夹同名笔记、例外来源、搜索和续读清理。连续翻页 6000 次，首尾各 500 次处理均值 0.980 ms、0.596 ms，搜索 159.73 ms，内存采样 14/14。测量时独立预览的 Windows 宿主正在编译，时间仅供参考。
- 500 次 Windows 代理按键及万张卡片更新通过，两份各 5000 张卡的笔记提交分别耗时 395.01 ms、360.98 ms。26 张 Windows 截图检查通过，人工核对首屏、笔记列表、删除确认、订阅管理和最小窗口 150% 软件缩放。实体触控板、真实高 DPI 和干净机器仍待测。

## 本地便携包

按 `release` 分段验证。首轮 `.tools/verify/20261220-171926-761/` 中 Rust 和桥格式检查通过，类型检查发现归档空页面仍引用已移除的插画。改用归档图标后，从类型检查继续，日志见 `.tools/verify/051-followup-172020/`。首屏和空状态在独立的 `.tools/preview051-e9910916/` 中核对。

两个包均单独解压并核对资源和版本，用隔离资料启动，核对数据库完整性、版本 6 和六张示例卡。隐藏窗口无可关闭句柄时由脚本停止对应测试进程，未验证手动退出。

| release/ 下的文件 | ZIP | 解压后 | EXE | SHA256 |
| --- | ---: | ---: | ---: | --- |
| FeedLearn-0.5.1-windows.zip | 36.51 MiB | 87.76 MiB | 66.22 MiB | `60D36139C8095065596CFB6AF7C71DD5FE32A40550F5DCCEFF34213EE02B2404` |
| FeedLearn-0.5.1-windows-compact.zip | 10.71 MiB | 21.34 MiB | 21.23 MiB | `6F4629352D470AC722105884E611F22ED407566C2B885728D6F95043D44DAD2B` |

精简包为实验性构建。两包均未签名和上传。当前环境未安装 Inno Setup，未生成安装器。

## 接手方式

1. `git status --short --branch`、`git log -5 --oneline`，先读本文件、[开发约定](AGENTS.md)、[任务清单](docs/tasks/README.md)。
2. 文档/脚本用 `.\scripts\verify.ps1 quick`；Rust 用 `.\scripts\verify.ps1 core`；桌面用 `.\scripts\verify.ps1 ui`（可加 `-Filter`）；交付用 `.\scripts\verify.ps1 release`（包含 full）。成功只回传计数与结论，完整日志在 `.tools/verify/<时间>/`。
3. 合成数据、原始日志和截图在 `.tools/bench*` / `.tools/verify`，不得提交；不要使用真实用户库做故障注入。`scripts/perf.ps1 -Update` 可重跑万张更新测量；`-Visual` 需要合成 visual 档位并人工查看 `shots/`。
4. 下一项为 [M6-01](docs/tasks/README.md)，先设计 WebDAV 手动备份、凭据存储和失败恢复，不自动同步或覆盖远端。

## 已保留的历史成果

- v0.5.0 提供订阅定时刷新、退订清理及 JSON 整库迁移。见 [M4](docs/tasks/M4/README.md)、[M5](docs/tasks/M5/README.md) 和 Git 提交 `59e2ca3`。

- v0.4.1 补齐正文、摘要回退及逐源解析，见 [M4](docs/tasks/M4/README.md) 和 Git 提交 `cb1eeb6`。

- v0.4.0 引入 RSS、Atom 与 7∶3 混合阅读，见 [M4](docs/tasks/M4/README.md) 和 Git 提交 `10e7f99`。

- v0.3.0 引入全文检索、稍后再看与可选的智能回顾，见[性能记录](docs/performance/v0.3.0.md)和 Git 提交 `6acf044`。

- v0.2.0 引入文件夹导入与手动增量更新，见[迁移方案](docs/tasks/M2/目录迁移.md)、[性能记录](docs/performance/v0.2.0.md)和 Git 提交 `d2ce079`。

- v0.1.5 完成 M1-05，见[六项复验](docs/reviews/v0.1.5.md)和[性能对比](docs/performance/v0.1.5.md)。

- v0.1.4 增加更新预览、人工确认和归档管理，见[旧版更新实测](docs/performance/v0.1.4.md)。此前的完整交付记录保留在 Git 提交 `ac6a84d`。

- v0.1.2 启动按来源读紧凑索引、摘要按需读取，消除全量排序；v0.1.3 连续 6000 次新卡访问保持稳定并加入分级验证。历史记录见 [v0.1.2](docs/performance/v0.1.2.md)、[v0.1.3](docs/performance/v0.1.3.md) 及 Git 历史。
- 标准/精简构建、应用数据恢复、SQLite 快照与旧版手工验收证据按版本保留在 Git 历史；不带入已完成但未在新版本复测的项目。
