# FeedLearn

**把散落在硬盘里的笔记，变成随手可以翻看的知识卡片。**

FeedLearn 是一款本地优先的 Windows 桌面阅读器。选择一份 Markdown 或纯文本笔记，先检查切分结果，再逐张浏览。需要时打开全文，读到有用的内容就收藏。没有账号、打卡或必须完成的复习队列。

当前为 **0.1.3 开发预览**。这是源码仓库，尚未发布正式安装包。验证情况见 [进度记录](PROGRESS.md)。

![FeedLearn Windows 预览版，左侧是学习空间和本地笔记，右侧显示一张可翻阅的卡片](docs/images/reader.png)

## 五分钟体验

1. 启动 FeedLearn。新知识库附带六张学习手记，不需要先准备笔记。
2. 选择 **导入笔记**，打开仓库自带的 [入门笔记](fixtures/入门笔记.md)。预览应当显示三个标题。点取消不会修改数据库。
3. 确认导入后，试试翻页、收藏和阅读全文。在左侧选中笔记名，只浏览该文件的卡片。
4. 在 **我的收藏** 找回收藏的内容。误点“不感兴趣”时，进入 **已隐藏** 选择“恢复显示”。
5. 关闭再打开，检查当前卡片和标记。使用 **备份知识库** 生成独立的 SQLite 快照，并把快照另存到其他位置。

| 操作 | 快捷键 |
| --- | --- |
| 下一张 / 上一张 | ↓ 或空格 / ↑ |
| 阅读全文 / 关闭弹窗 | Enter / Esc |
| 收藏或取消收藏 | F |
| 切换掌握状态 | M |
| 搜索标题、来源和摘要 | Ctrl + K |
| 导入单个文件 | Ctrl + O |

## 数据留在哪里

- 只读取你选择的文件。导入会复制正文到本机数据库，原笔记不变。修改原文后需重新导入。
- 更新正在阅读的笔记时，能匹配的当前卡片会继续显示。若原卡已归档，更新后从该笔记第一张开始。
- 支持 UTF-8 编码的 `.md`、`.markdown`、`.txt`，单文件最多 5 MiB、5,000 张卡。按标题切分 Markdown，按空行切分 TXT。
- **当前以文件名识别来源**。不同目录的同名文件也会显示更新提示。要保留两份，请先给其中一份改名。内置示例保留名称为 `学习手记.md`。
- 启动只加载卡片索引和当前卡摘要；翻到新卡时按需读取摘要，第一次打开搜索时补齐全部摘要。摘要范围仍是正文前 800 个字符。
- 正式打包运行时使用 NSH 提供的应用数据目录，主库名为 `feedlearn.db`。Windows 默认位置为 `%APPDATA%\io.github.9jianxian.feedlearn\`。以实际备份提示路径为准。
- 快照包含私人笔记正文和阅读状态，未加密。请单独保管。恢复流程见 [数据库设计与恢复](docs/03-数据库设计.md)。
- 搜索目前只检查标题、来源、章节路径和正文前 800 个字符。目录监控、RSS、PDF、WebDAV、移动端还未交付。

## 从源码运行

Windows x64 开发环境需要 Git、Rust stable、可用的原生编译工具和 [Native Shell 0.10.1](https://nsh.dev/docs/installation/)。普通安装使用 Rust MSVC、Visual Studio C++ 生成工具和 Windows SDK。本机可选的便携工具链由 [local.ps1](scripts/local.ps1) 识别。工具链和缓存不随仓库分发。

在项目根目录用 PowerShell 7 执行。

```powershell
. .\scripts\local.ps1
.\scripts\verify.ps1 core
.\scripts\desktop.ps1 run
```

首次构建会下载框架和 Rust 依赖，可能耗时较长。桌面程序通过 NSH 构建，单独运行根目录 Cargo 测试只会验证内核。

按改动范围从下面选一条命令。完整日志在 `.tools/verify/`，细节见[测试规范](docs/09-测试规范.md)。

```powershell
.\scripts\verify.ps1 quick                         # 文档或脚本静态检查
.\scripts\verify.ps1 core -Filter plain_text_and_limits
.\scripts\verify.ps1 ui -Filter 'import a local note'
.\scripts\verify.ps1 full                          # 完整回归，含 Windows 和大库专项
.\scripts\verify.ps1 release                       # 完整回归、双包构建、隔离启动
```

关闭正在运行的 FeedLearn 后再执行 `release`。标准版 `FeedLearn-0.1.3-windows.zip` 和实验性精简版 `FeedLearn-0.1.3-windows-compact.zip` 保存在 `release/`。任选一个包解压到空目录，保留 `nsh` 资源目录，再运行 `FeedLearn.exe`。两个版本默认使用同一份本地知识库。构建及排错详见 [构建与发布](docs/10-构建与发布.md)。

## 参与开发

| 想了解什么 | 从哪里开始 |
| --- | --- |
| 项目当前做到哪一步 | [PROGRESS](PROGRESS.md) · [变更记录](CHANGELOG.md) |
| 产品方向与版本安排 | [路线图](ROADMAP.md) · [产品需求](docs/01-产品需求文档.md) |
| 设计、协议、测试与任务 | [3.0 文档索引](docs/README.md) |
| 交给 AI 继续开发 | [AGENTS](AGENTS.md) · [任务清单](docs/tasks/README.md) |
| 原始构想与历史方案 | [FeedLearn 2.0](FeedLearn.md) |

应用默认离线工作。使用 AI 辅助开发项目，不需要在应用中配置 AI 服务。
