# FeedLearn 开发进度

**当前版本**　0.1.5 Windows 开发预览。**文档版本**　3.0。**数据库版本**　1，无迁移。

## v0.1.5 交接

- M1-05 已完成代码与交互回归。归档原文、候选交叉、恢复事务、更新耗时、按需查看和待归档清单见[六项复验](docs/reviews/v0.1.5.md)。
- 内核格式与 Clippy、桥接格式及类型检查通过。24 项 Rust、18 项无头、2 项 Windows 用例通过。专项覆盖 6000 次翻页、13 张 Windows 截图、500 次代理按键及 10,000 张合成卡更新。已人工查看两张新增预览截图。截图模拟文件读取完成后的输入，未手动重测系统文件选择器。
- [性能对比](docs/performance/v0.1.5.md)显示，5,000 张合成短卡全部修改的内核预览中位耗时由 121.11 ms 降至 14.23 ms。桌面仍同步执行导入，尚未测量低端机延迟、真正冷启动、实体触控板和高 DPI。
- 下一步为 [M2-01 文件夹来源与稳定身份](docs/tasks/M2/README.md)，先确定来源身份及升级回退方案。当前两个不同目录的同名文件仍会被识别成同一来源。

## 本地便携包

`verify.ps1 release` 已通过，构建号 6，日志在 `.tools/verify/20261220-040820-124/`。两包均单独解压、核对版本与资源、用隔离资料启动并检查 SQLite 和 6 张示例状态。隐藏窗口无可关闭句柄，脚本停止相应测试子进程，未复测手动退出。已单独验证 0.1.4 合成库经 0.1.5 继承后关闭并重新打开，旧正文仍可读取。

| release/ 下的文件 | ZIP | 解压后 | EXE | SHA256 |
| --- | ---: | ---: | ---: | --- |
| FeedLearn-0.1.5-windows.zip | 36.16 MiB | 86.83 MiB | 65.34 MiB | `F680A3A3BC294A4C59FDA7C9981B1F139A68D5FEFD82A02C24C9B3183EEBB7F2` |
| FeedLearn-0.1.5-windows-compact.zip | 9.80 MiB | 19.63 MiB | 19.57 MiB | `AB99305142B56430C9FEFE337EAD5800A2505E3AD9F767CD5FFBBD0C6E554460` |

精简包仍为实验性构建。两包均未签名和上传，当前环境未安装 Inno Setup，未生成安装器。

## 接手方式

1. `git status --short --branch`、`git log -5 --oneline`，先读本文件、[开发约定](AGENTS.md)、[任务清单](docs/tasks/README.md)。
2. 文档/脚本用 `.\scripts\verify.ps1 quick`；Rust 用 `.\scripts\verify.ps1 core`；桌面用 `.\scripts\verify.ps1 ui`（可加 `-Filter`）；交付用 `.\scripts\verify.ps1 release`（包含 full）。成功只回传计数与结论，完整日志在 `.tools/verify/<时间>/`。
3. 合成数据、原始日志和截图在 `.tools/bench*` / `.tools/verify`，不得提交；不要使用真实用户库做故障注入。`scripts/perf.ps1 -Update` 可重跑万张更新测量；`-Visual` 需要合成 visual 档位并人工查看 `shots/`。
4. 若继续 M2-01，先写稳定来源 ID/相对路径迁移、回退和旧库副本升级方案；不要改变数据库版本 1 的已发布结构或直接改旧迁移。

## 已保留的历史成果

- v0.1.4 增加更新预览、人工确认和归档管理，见[旧版更新实测](docs/performance/v0.1.4.md)。此前的完整交付记录保留在 Git 提交 `ac6a84d`。

- v0.1.2 启动按来源读紧凑索引、摘要按需读取，消除全量排序；v0.1.3 连续 6000 次新卡访问保持稳定并加入分级验证。历史记录见 [v0.1.2](docs/performance/v0.1.2.md)、[v0.1.3](docs/performance/v0.1.3.md) 及 Git 历史。
- 标准/精简构建、应用数据恢复、SQLite 快照与旧版手工验收证据按版本保留在 Git 历史；不带入已完成但未在新版本复测的项目。
