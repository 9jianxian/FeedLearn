# FeedLearn 开发进度

**当前版本**　0.5.3 Windows 开发预览，构建号 14。**文档版本**　3.0。**数据库版本**　6。

## v0.5.3 交接

- [M5-04](docs/tasks/M5/README.md) 现场模拟用同一未签名精简版交叉检查合成旧库与工作目录。普通进程可读取旧库，写入本机 Local AppData 失败，在项目盘测试目录成功。0.5.3 自签名副本也得到相同结果。具体阻止写入的系统或软件策略尚未确认。
- 启动失败时用户可选择专用目录，确认后迁移并重启，也可直接打开已有库。首次迁移优先保留 0.5.2 数据。升级时请带上 EXE 旁的 `FeedLearn-*.local`，见[恢复说明](docs/03-数据库设计.md)。
- [图标](apps/desktop/icon.svg)已嵌入两份 EXE，ICO 含 16 至 256 像素的八种规格。最小化隐藏到托盘，点击或再次启动恢复。关闭窗口或从托盘退出结束程序。真实托盘操作、隐藏期间实际到期刷新、用户自己的选目录操作仍待现场确认。
- 当前用户个人证书库已生成开发证书，私钥不可导出。另有本机开发签名副本，系统报告不受信任的根。没有调整根信任或其他防护设置，未进行公共签名或发布。

## 本地便携包

执行 `verify.ps1 release`，日志见 `.tools/verify/20261220-180706-222/`。63 项 Rust、23 项无头、4 项 Windows 测试通过。连续翻页 6000 次、26 张布局截图、500 次 Windows 代理按键、万张卡片更新通过。原型测试中注册表写入失败，最终改用便携位置文件。用隔离的模拟选择器核对迁移、重开、收藏及继续写入，用 Windows 模式的无头宿主检查失败页、确认、最小化及恢复。位置文件修改后另补测类型与阅读器启动，日志见 `.tools/verify/20261220-181553-529/`。

初次打包发现精简包缺少外置 SVG。补齐完整资源并重组压缩包后，重跑双包启动检查，见 `final-smoke.log`。两个包均单独解压并核对资源和版本，用隔离资料启动，核对数据库完整性、版本 6 和六张示例卡。另在旧目录禁止创建文件时迁移合成数据，核对笔记、收藏和原库哈希。预设位置文件后启动，验证实际使用指定目录。隐藏窗口无可关闭句柄时由脚本停止对应测试进程，未验证手动退出。

| release/ 下的文件 | ZIP | 解压后 | EXE | SHA256 |
| --- | ---: | ---: | ---: | --- |
| FeedLearn-0.5.3-windows.zip | 36.62 MiB | 87.99 MiB | 66.37 MiB | `C5A4ADD6630087F2F2C6B27C2D058B7018EEF82D5D7409C8BDADFB0B5D9D7705` |
| FeedLearn-0.5.3-windows-compact.zip | 10.80 MiB | 21.52 MiB | 21.33 MiB | `CBE03A132FB1FF4465FDF42AD110DFFA0B16EE967BD1E972825774057EBE88A8` |

精简包为实验性构建。两包均未签名和上传。当前环境未安装 Inno Setup，未生成安装器。

## 接手方式

1. `git status --short --branch`、`git log -5 --oneline`，先读本文件、[开发约定](AGENTS.md)、[任务清单](docs/tasks/README.md)。
2. 文档/脚本用 `.\scripts\verify.ps1 quick`；Rust 用 `.\scripts\verify.ps1 core`；桌面用 `.\scripts\verify.ps1 ui`（可加 `-Filter`）；交付用 `.\scripts\verify.ps1 release`（包含 full）。成功只回传计数与结论，完整日志在 `.tools/verify/<时间>/`。
3. 合成数据、原始日志和截图在 `.tools/bench*` / `.tools/verify`，不得提交；不要使用真实用户库做故障注入。`scripts/perf.ps1 -Update` 可重跑万张更新测量；`-Visual` 需要合成 visual 档位并人工查看 `shots/`。
4. 下一项为 [M6-01](docs/tasks/README.md)，先设计 WebDAV 手动备份、凭据存储和失败恢复，不自动同步或覆盖远端。

## 已保留的历史成果

- v0.5.2 将 Windows 默认库迁移到本机目录，见 [M5](docs/tasks/M5/README.md) 和 Git 提交 `2cf058f`。

- v0.5.1 增加笔记管理，统一阅读和管理入口。见 [M5](docs/tasks/M5/README.md) 和 Git 提交 `28bdb15`。

- v0.5.0 提供订阅定时刷新、退订清理及 JSON 整库迁移。见 [M4](docs/tasks/M4/README.md)、[M5](docs/tasks/M5/README.md) 和 Git 提交 `59e2ca3`。

- v0.4.1 补齐正文、摘要回退及逐源解析，见 [M4](docs/tasks/M4/README.md) 和 Git 提交 `cb1eeb6`。

- v0.4.0 引入 RSS、Atom 与 7∶3 混合阅读，见 [M4](docs/tasks/M4/README.md) 和 Git 提交 `10e7f99`。

- v0.3.0 引入全文检索、稍后再看与可选的智能回顾，见[性能记录](docs/performance/v0.3.0.md)和 Git 提交 `6acf044`。

- v0.2.0 引入文件夹导入与手动增量更新，见[迁移方案](docs/tasks/M2/目录迁移.md)、[性能记录](docs/performance/v0.2.0.md)和 Git 提交 `d2ce079`。

- v0.1.5 完成 M1-05，见[六项复验](docs/reviews/v0.1.5.md)和[性能对比](docs/performance/v0.1.5.md)。

- v0.1.4 增加更新预览、人工确认和归档管理，见[旧版更新实测](docs/performance/v0.1.4.md)。此前的完整交付记录保留在 Git 提交 `ac6a84d`。

- v0.1.2 启动按来源读紧凑索引、摘要按需读取，消除全量排序；v0.1.3 连续 6000 次新卡访问保持稳定并加入分级验证。历史记录见 [v0.1.2](docs/performance/v0.1.2.md)、[v0.1.3](docs/performance/v0.1.3.md) 及 Git 历史。
- 标准/精简构建、应用数据恢复、SQLite 快照与旧版手工验收证据按版本保留在 Git 历史；不带入已完成但未在新版本复测的项目。
