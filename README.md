# FeedLearn

**让写过的笔记重新被读到。**

把读书笔记、技术手册或收藏的长文交给 FeedLearn。它会按内容拆成适合几分钟阅读的卡片。想起前因后果时，点回全文或原页。下次打开，接着上次的位置读。

Windows x64 和 Android ARM64 均可使用。无需注册。导入、阅读、搜索和批注都能在本地完成。

<table>
<tr>
<td width="75%" valign="top"><img src="docs/images/desktop-toc.png" alt="Windows 全文中左侧目录与代码段同步定位，下一节的表格紧随其后"><br>Windows · 在目录里找到上下文</td>
<td width="25%" valign="top"><img src="docs/images/android-home.png" alt="Android 深色首页上的《学习手记》和本节浮窗"><br>Android · 单手翻卡</td>
</tr>
</table>

[查看双端操作图解](docs/使用指南.md#从首页读到全文) · [手机手势与批注](apps/android/README.md#一只手怎么读)

## 选择安装包

当前版本为 [**1.0.0**](https://github.com/9jianxian/FeedLearn/releases/tag/v1.0.0)，构建号 **78**。

| 使用场景 | 下载 | 怎么打开 |
| --- | --- | --- |
| Windows 日常使用 | [FeedLearn-1.0.0-windows-setup.exe](https://github.com/9jianxian/FeedLearn/releases/download/v1.0.0/FeedLearn-1.0.0-windows-setup.exe) | 使用普通账户安装 |
| Windows 便携使用 | [FeedLearn-1.0.0-windows.zip](https://github.com/9jianxian/FeedLearn/releases/download/v1.0.0/FeedLearn-1.0.0-windows.zip) | 完整解压，运行文件夹里的 `FeedLearn.exe` |
| Windows 希望减小体积 | [FeedLearn-1.0.0-windows-compact.zip](https://github.com/9jianxian/FeedLearn/releases/download/v1.0.0/FeedLearn-1.0.0-windows-compact.zip) | 完整解压，保留 `nsh` 目录 |
| Android 8.0 及以上 ARM64 | [FeedLearn-1.0.0-android-arm64.apk](https://github.com/9jianxian/FeedLearn/releases/download/v1.0.0/FeedLearn-1.0.0-android-arm64.apk) | 安装使用长期签名的 FeedLearn |

Windows 安装器未做 Authenticode 签名，可能显示未知发布者。请从本仓库下载，对照 [SHA256.txt](https://github.com/9jianxian/FeedLearn/releases/download/v1.0.0/SHA256.txt) 核对摘要。Android 正式版与 FeedLearnQA 可以并存，分别保存资料。旧签名用户请先阅读[迁移说明](apps/android/README.md#从旧签名迁移)。

## 用三分钟读一篇笔记

1. **先读一张。** 打开内置的《学习手记》。电脑按左右方向键，手机左右滑动，找到想读的章节。
2. **回到原文。** 选择「查看本节」或「本节」，切换到「全文」看上下文。有关联原件时，还能打开「原页」。
3. **留下一个问题。** 选中文字做批注，或选「遮住答案」。以后打开「回顾」，先想一想再揭开。
4. **换成自己的笔记。** 导入单个文件或目录，先看分卡预览再确认。可以从[入门笔记](fixtures/入门笔记.md)或 [Markdown 排版示例](docs/Markdown排版示例.md)开始。

截图来自 1.0.0 的《学习手记》示例。手机画面由 Android 界面在桌面测试宿主中按手机尺寸渲染。

## 阅读与整理

- **原文可追溯。** 支持 Markdown、TXT 和有文字层的 PDF。可查看脚注、公式、表格、代码块、提示块和笔记间链接。
- **内容按需出现。** 在书架按笔记、目录或组合选读，按顺序读或随机翻。RSS 订阅与本地笔记可以分开看。
- **读过的内容能找回。** 搜索卡片，按标签、收藏夹或历史记录定位。再次导入时先核对变化，旧版本可以从归档查看和恢复。
- **资料留在自己手里。** 学习记录保存在知识库中，应用不改写原笔记。可选用完整备份、单篇恢复和 WebDAV 增量同步。

## 数据与隐私

本地阅读无需账户。订阅、远程图片、检查更新和已配置的 WebDAV 同步按相应操作或设置访问网络。同步与备份可能包含笔记、批注和附件，请使用可信的存储位置。

换机或卸载前，先在知识库之外保留一份能打开的完整备份。外部原件和没有缓存的附件需要另外保存。文件授权只在本机生效。详见[数据管理与恢复](docs/数据管理与恢复.md)。

## 常见问题

**为什么有些 PDF 无法分卡？** 扫描件可能没有可提取的文字层。当前版本未提供 OCR。

**为什么换设备后需要重新选择原文件？** 新设备可能没有原路径或目录授权。在 Windows 打开「知识库 → 本地来源」，在 Android 打开「知识库 → 管理 → 本地来源」检查原件，按提示重新关联。

**如何检查更新？** 在「设置 → 关于与诊断」点「检查更新」。应用会从 GitHub 获取最新正式版，下载后核对文件大小和 SHA-256。[各版本更新方式](docs/使用指南.md#更新应用)

**能否继续用原来的编辑器？** 可以。用原编辑器修改文件，更新时在 FeedLearn 里确认变化。

[使用指南](docs/使用指南.md) · [Android 使用说明](apps/android/README.md) · [变更记录](CHANGELOG.md) · [文档索引](docs/README.md)

## 从源码开始

在 Windows 上准备 PowerShell 7、Git、Rust stable、C++ 编译工具、Windows SDK、Native Shell 0.10.1 和 TypeScript。Android 构建还需要 JDK、Android SDK 和 NDK。

```powershell
.\scripts\verify.ps1 plan
.\scripts\desktop.ps1 run
```

[构建与发布](docs/10-构建与发布.md) · [测试规范](docs/09-测试规范.md) · [功能逻辑思维导图](docs/13-功能逻辑思维导图.md) · [整体架构](docs/14-整体架构.md) · [协作约定](AGENTS.md)

## 许可证

FeedLearn 自有代码使用 [GNU GPL 第 3 版](LICENSE)（`GPL-3.0-only`）。第三方组件保留各自的许可和著作权声明，详见[第三方声明](THIRD-PARTY-NOTICES.txt)。
