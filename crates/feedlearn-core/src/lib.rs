//! Offline library for FeedLearn. No desktop or network dependencies.
mod context;
mod folds;
mod library;
mod parse;
pub use library::discovery::{Recommendation, SearchHits, SearchPage};
pub use library::folder::{
    FileChange, FolderChoice, FolderDraft, FolderItem, FolderPdf, FolderScan, PdfAdapter,
};
#[cfg(feature = "legacy-transfer-tests")]
pub use library::transfer;
pub use library::{
    Action, Candidate, CandidateGroup, Card, ChangeKind, Decision, IndexCard, IndexDocument,
    IndexShelf, Library, NoteEntry, NoteInfo, NoteOrigin, OldCardView, PendingArchive, Preview,
    ReviewCounts, ReviewDetail, ReviewItem, SectionView, Shelf,
};
pub use library::{archive, feeds, learning, media, pdf, pictures, study};
pub use parse::{DocumentFormat, MAX_TEXT_BYTES, ParsedDocument, Section, parse, parse_document};

pub type Result<T> = std::result::Result<T, Error>;

#[derive(Debug, thiserror::Error)]
pub enum Error {
    #[error("部分页面未能提取，更新可能覆盖或归档旧卡。已保留原库，请修复文件或改名后另行导入")]
    PartialPdf,
    #[error("{0}")]
    FolderPdf(String),
    #[error("所选页码只覆盖已有章节的一部分，请选全该章节的页码或导入全部页")]
    PdfChapterRange,
    #[error("请检查页码范围（如 1-5,8）和每张卡片的字数（300–4000）")]
    PdfRules,
    #[error("PDF 合计最多 20000 张卡片、32 MiB 正文，请缩小范围或分卷导入")]
    PdfLimit,
    #[error("混合阅读每 10 张应包含 1 至 9 篇订阅文章")]
    Quota,
    #[error("自动刷新仅支持关闭或 15、30、60、180 分钟")]
    Interval,
    #[error("完整备份无效、已损坏或版本不匹配")]
    Archive,
    #[error("完整备份超过 8 GiB 或 10 万个文件")]
    ArchiveSize,
    #[cfg(feature = "legacy-transfer-tests")]
    #[error("迁移包无效、已损坏或版本不兼容，请选择 FeedLearn 导出的 JSON")]
    Transfer,
    #[cfg(feature = "legacy-transfer-tests")]
    #[error("迁移包超过 64 MiB，请使用 SQLite 快照")]
    TransferSize,
    #[error("请使用不含账号密码的 HTTPS 订阅地址")]
    FeedUrl,
    #[error("字段须为单个 XML 标签名（可带前缀），截取长度为 1 至 800 的整数")]
    FeedRules,
    #[error("该订阅已存在，请在列表中刷新或恢复订阅")]
    FeedExists,
    #[error("需要有效的 UTF-8 RSS 2.0 或 Atom 订阅文件（最多 2 MiB）")]
    InvalidFeed,
    #[error("搜索词不能包含空字符或超过 512 个字符")]
    InvalidQuery,
    #[error("请选择文件名有效的 Markdown、TXT 或 PDF 文件")]
    Name,
    #[error("只支持 5 MiB 以内的 UTF-8 文本")]
    InvalidFile,
    #[error("没有可导入的正文，请在标题下添加内容")]
    Empty,
    #[error("单个文件最多 5000 张卡片，单个标题最多 2048 字节")]
    TooComplex,
    #[error("此名称已被内置示例使用，请重命名笔记")]
    Sample,
    #[error("数据已发生变化，请刷新后再试")]
    Stale,
    #[error("无法访问文件或创建升级备份 · {0}")]
    Io(#[from] std::io::Error),
    #[error("请选择有效的本地绝对路径，不支持符号链接、目录联接或网络路径")]
    Folder,
    #[error("扫描已取消")]
    Cancelled,
    #[error("知识库不完整或无法通过校验，请保留目录和日志文件并检查备份")]
    Incomplete,
    #[error("数据库来自更新版本，请升级 FeedLearn")]
    Version,
    #[error("备份已存在，未覆盖原文件")]
    Exists,
    #[error("本地数据库错误 · {0}")]
    Storage(#[from] rusqlite::Error),
    #[error("更新选择数据无效，请重新预览")]
    InvalidDecision,
    #[error("同一张旧卡不能继承给多个章节")]
    DuplicateInherit,
    #[error("仍有需要人工确认的章节")]
    Unresolved,
    #[error("当前笔记已有同名章节，不能直接恢复")]
    ArchiveConflict,
    #[error("该归档卡片已恢复或不存在")]
    NotArchived,
}
