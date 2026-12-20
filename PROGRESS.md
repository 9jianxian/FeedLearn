# FeedLearn 开发进度

**当前版本**　0.4.0 Windows 开发预览，构建号 9。**文档版本**　3.0。**数据库版本**　4。

## v0.4.0 交接

- [M4-01 / M4-02](docs/tasks/M4/README.md) 支持 RSS 2.0 和 Atom、条件请求、手动刷新、停订与恢复、缓存阅读和 7∶3 混合流。使用方法见[项目入口](README.md)。内核保持离线，网络在独立的 feedlearn-http 中实现。
- 只访问用户手动刷新的 HTTPS 订阅文件。默认不加载文章页面、图片或内嵌内容。来源地址包含的查询参数也会进入未加密的本地库和备份。仅支持 UTF-8，最大 2 MiB，每次每源取前 200 个有效唯一条目。停订不会删除缓存，取消后正在进行的单次下载可能持续到超时。未实现定时刷新、OPML 或永久删除。
- 数据库版本 1～3 首次打开时自动保存 `feedlearn.db.pre-v4-<时间>.db`。已用 0.3.0 合成库副本完成升级、重开、十张表逐行对比及旧便携包恢复，并验证迁移失败回滚。[回退](docs/03-数据库设计.md)须使用升级前快照。
- 42 项 Rust、21 项无头、4 项 Windows 用例通过。初次显式配置打开网页权限时发现 NSH 主窗口和文件选择器也需要授权，已在 nsh.json 限定单个普通窗口、文件选择和 HTTP(S) 链接，修复后重跑桌面类型及测试。实际公开源测试使用空白内存库，另用独立无头宿主从面板添加并刷新公开源，核验原文按钮发出的 URL，未启动系统浏览器。未接入个人资料。
- [混合配额](docs/06-信息流算法.md)验证了连续 100 张卡片的顺序、缺项补位、无重复和续读 ID。万张合成库连续翻页 6000 次，首尾各 500 次处理均值 0.630 ms、0.677 ms，搜索约 149.50 ms，内存采样 14/14。20 张 Windows 截图验证通过，人工查看了订阅管理、混合阅读、摘要与出处及最小窗口 150% 软件缩放。设备真实高 DPI、实体触控板和干净机待测。

## 本地便携包

本轮按 `release` 的项目分段完成。静态检查与 Rust 日志在 `.tools/verify/20261220-153014-752/`。补齐 NSH 权限后，类型、无头、Windows、连续翻页复测在 `.tools/verify/040-followup-153534/`。截图脚本改用按钮 ID 等待并断言 URL 原文，避免把 https: 识别成选择器。截图、500 次代理按键、万张卡片更新、双包构建与启动检查在 `.tools/verify/040-followup-153908/`。每份 5000 张卡修改 500 张，提交分别为 386.98 ms 和 370.18 ms。

两个包均单独解压、核对资源与版本、用隔离资料启动并检查 SQLite 完整性、版本 4 和六张示例卡。隐藏窗口无可关闭句柄，脚本停止对应进程，未验证手动退出。

| release/ 下的文件 | ZIP | 解压后 | EXE | SHA256 |
| --- | ---: | ---: | ---: | --- |
| FeedLearn-0.4.0-windows.zip | 36.38 MiB | 87.38 MiB | 65.86 MiB | `E32F4B87A1C1648EC132DA3A2929ADE8499D1CFE1DC33E03D1717508EA0DB779` |
| FeedLearn-0.4.0-windows-compact.zip | 10.63 MiB | 21.16 MiB | 21.08 MiB | `EA3BCD62CD970D6992FA2D7E25E3B74D21AC374942FE220B97814FDB5E201D68` |

精简包为实验性构建。两包均未签名和上传。当前环境未安装 Inno Setup，未生成安装器。

## 接手方式

1. `git status --short --branch`、`git log -5 --oneline`，先读本文件、[开发约定](AGENTS.md)、[任务清单](docs/tasks/README.md)。
2. 文档/脚本用 `.\scripts\verify.ps1 quick`；Rust 用 `.\scripts\verify.ps1 core`；桌面用 `.\scripts\verify.ps1 ui`（可加 `-Filter`）；交付用 `.\scripts\verify.ps1 release`（包含 full）。成功只回传计数与结论，完整日志在 `.tools/verify/<时间>/`。
3. 合成数据、原始日志和截图在 `.tools/bench*` / `.tools/verify`，不得提交；不要使用真实用户库做故障注入。`scripts/perf.ps1 -Update` 可重跑万张更新测量；`-Visual` 需要合成 visual 档位并人工查看 `shots/`。
4. 下一项是 [M5-01](docs/tasks/README.md)，先确定可迁移数据、订阅地址隐私、来源冲突和回退方案。JSON 导出和导入在同一版本验收。

## 已保留的历史成果

- v0.3.0 引入全文检索、稍后再看与可选的智能回顾，见[性能记录](docs/performance/v0.3.0.md)和 Git 提交 `6acf044`。

- v0.2.0 引入文件夹导入与手动增量更新，见[迁移方案](docs/tasks/M2/目录迁移.md)、[性能记录](docs/performance/v0.2.0.md)和 Git 提交 `d2ce079`。

- v0.1.5 完成 M1-05，见[六项复验](docs/reviews/v0.1.5.md)和[性能对比](docs/performance/v0.1.5.md)。

- v0.1.4 增加更新预览、人工确认和归档管理，见[旧版更新实测](docs/performance/v0.1.4.md)。此前的完整交付记录保留在 Git 提交 `ac6a84d`。

- v0.1.2 启动按来源读紧凑索引、摘要按需读取，消除全量排序；v0.1.3 连续 6000 次新卡访问保持稳定并加入分级验证。历史记录见 [v0.1.2](docs/performance/v0.1.2.md)、[v0.1.3](docs/performance/v0.1.3.md) 及 Git 历史。
- 标准/精简构建、应用数据恢复、SQLite 快照与旧版手工验收证据按版本保留在 Git 历史；不带入已完成但未在新版本复测的项目。
