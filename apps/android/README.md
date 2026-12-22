# FeedLearn Android 0.15.0

安卓本地开发预览。面向 Android 8.0 及以上的 ARM64 设备。使用 NSH 0.10.1、Rust 和 SQLite。配置 ID 为 `io.github.9jianxian.feedlearn`，打包时 NSH 会为数字开头的名称段加前缀，实际安装包名为 `io.github.a9jianxian.feedlearn`。APK 使用本机调试密钥，未上架。

NSH 安卓运行时默认声明联网和网络状态权限。此版本未接入网络同步、订阅请求或远程图片加载。文件导入通过系统选择器完成，不请求全部文件访问权限。

## 试用

1. 首次进入阅读页会看到内置的《学习手记》。点右上角导入按钮，从系统文件选择器选择单个 UTF-8 的 `.md`、`.markdown` 或 `.txt` 文件，最多 5 MiB。
2. 预览分卡数量和章节标题。确认后导入全部，取消不会写入。更新可能归档旧卡或存在匹配冲突时，当前版本拒绝提交，可改名后另行导入。
3. 点文件名查看来源，点「查看本篇目录」跳转章节。阅读页可按收藏、稍后阅读筛选。点「全部」退出本篇顺读。
4. 点「阅读全文」查看文字，点 Aa 改字号。返回后保留卡片。全文位置按本机和正文指纹记忆，正文变化会从头开始。设置页可调整默认字号，颜色跟随系统。
5. 回顾页先回想，点「显示内容」后按记忆程度评分。排序和三档评分直接调用桌面使用的内核。

此版本只导入文字，未接入 PDF、外部图片、订阅管理、批注和网络同步。安卓与桌面各有独立知识库。笔记原件不被改写。私有目录的 `library/feedlearn.db` 和桌面共用版本 10，手机不需要访问桌面配置。禁用系统自动备份。清除应用数据或卸载会丢失手机上的笔记副本、收藏和进度，试用时请保留原件。

## 在 Windows 上构建

在仓库根目录用 PowerShell 7 运行。需项目使用的 Rust 工具链、NSH 0.10.1、TypeScript 和 Windows 编译环境。打包另需 JDK、Android SDK Platform 36、Build Tools 36.0.0、NDK。此次使用 JDK 19 和 NDK 30.0.16248370。设置 `JAVA_HOME` 和 `ANDROID_HOME`，非默认 NDK 可设 `ANDROID_NDK_HOME`。脚本优先使用仓库忽略目录 `.tools/android` 下的 SDK。

~~~powershell
. ./scripts/local.ps1
rustup target add aarch64-linux-android
nsh component add android
./scripts/android.ps1 verify
~~~

- `test` 只运行桥接检查、类型检查和隔离测试，不需要连接设备。
- `package` 编译 APK，检查签名和 ZIP 对齐。构建产物在 `release/android`，本地调试密钥在 `.tools/android/.android`，不得提交。如果需要覆盖安装，保留同一密钥。
- `verify` 依次运行以上两项。改动共享模块后，另执行 `./scripts/verify.ps1 full` 核对桌面回归。

## 交付边界

[桥接测试](ext/feedlearn-mobile/src/tests.rs)在宿主临时目录检验桌面快照到移动适配层、移动适配层再到桌面的完整 ZIP 往返。当前客户端无备份恢复界面。自动化不能代替真机验收。真机应另测系统文件选择器、中文文件名、手势返回、系统深色、杀进程后续读、低存储和同签名升级。

[交互目标](../../docs/12-安卓版交互设计.md) · [当前架构](../../docs/02-技术架构设计.md)
