# FeedLearn 开发约定

本文件适用于整个仓库。面向接手本项目的 AI 编程助手和协作者。使用简体中文汇报进展与编写项目文档，代码标识符使用英文。

## 接手时

1. 先读 [进度记录](PROGRESS.md) 和 [当前任务](docs/tasks/README.md)，再读相关设计与源码。用户新指令优先，发现文档与代码不一致时说明差异并修正。
2. 检查 `git status --short --branch`、`git remote -v`、`git log -3 --oneline`。保留他人的未提交改动。项目远端为 `https://github.com/9jianxian/FeedLearn.git`，默认分支为 `main`。
3. 选择一个可独立验收的任务，明确本轮范围、依赖和失败场景。可以连续完成多个任务，每个任务都应有独立验证结果。
4. [原始 2.0 提案](FeedLearn.md) 保留作历史资料和解析测试输入。3.0 规格集中在 [docs](docs/README.md)，版本号与应用版本分别维护。

## 改动边界

- Rust 内核位于 `crates/feedlearn-core`。禁止引入 UI、网络和操作系统窗口依赖。解析规则、数据一致性、迁移及备份测试在这里完成。
- 桥接位于 `apps/desktop/ext/feedlearn-native`，只负责类型转换、目录初始化和调用内核。TSX 通过 `reader.ts` 访问接口。检查真实的 NSH 类型声明，避免套用浏览器 DOM 或 React 的写法。
- 保留 `Cargo.lock` 和 `nsh.lock`。不同框架或存储方案的变更应在 [决策记录](docs/decisions/README.md) 中写明证据、影响和回退方式。
- 数据库变更添加新迁移。已发布迁移保持不变。用旧库副本验证升级、失败回退和重新打开。不要直接复制在线 WAL 主文件充当备份。
- 禁止回写用户原笔记、自动上报内容或把私人样本放进测试。外部图片、链接、HTML 的处理遵守 [导入规范](docs/07-文档解析规范.md)。
- 测试使用临时目录、内存数据库或框架隔离的测试目录。禁用真实用户资料进行故障注入。不提交 `.tools`、`.nsh`、`target`、数据库、凭据、编译包及包含个人信息的截图。

## 每轮验收

在仓库根目录运行适用的命令。干净环境安装方式见 [构建指南](docs/10-构建与发布.md)。

```powershell
. .\scripts\local.ps1
cargo fmt --all -- --check
cargo clippy --workspace --all-targets --locked -- -D warnings
cargo test --workspace --locked
git diff --check
```

- 桌面变更另跑 `.\scripts\desktop.ps1 check`、`.\scripts\desktop.ps1 test` 和 `.\scripts\desktop.ps1 windows`。根工作区不会编译 NSH 独立扩展，不能用内核通过替代桌面测试。
- 修改交互时查看真实窗口或截图。覆盖空态、中文长标题、窗口缩放和键盘操作。性能数字必须附带测量条件。
- 修复缺陷先添加可复现的用例。不得通过删测试、弱化断言或硬编码样本让检查通过。
- 更新 [进度](PROGRESS.md)、[任务](docs/tasks/README.md) 和用户可见的 [变更](CHANGELOG.md)。写清已运行、未运行、失败项和下个可执行动作。

## Git 交付

项目负责人已要求同步代码仓库。完成可验收的小批改动后，按路径暂存，检查 `git diff --cached --stat` 和 `git diff --cached --check`，提交并正常推送当前工作分支。核对本地提交与远端分支 SHA。推送失败时保留本地提交并报告具体原因。避免强推、重置、改写既有历史或覆盖远端改动。公开发布、签名、上传安装包是独立的发布动作。

## 接续任务示例

> 读取 AGENTS.md 和 PROGRESS.md，选择最靠前的未完成任务。先确认现状，完成实现和适用测试，更新对应文档，再按项目 Git 约定提交同步。报告本轮可试用的变化和剩余限制。
