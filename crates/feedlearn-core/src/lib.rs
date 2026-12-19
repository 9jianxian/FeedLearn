//! Offline library for FeedLearn. No desktop or network dependencies.
mod library;
mod parse;
pub use library::{Action, Card, IndexCard, IndexDocument, IndexShelf, Library, Preview, Shelf};
pub use parse::parse;

pub type Result<T> = std::result::Result<T, Error>;

#[derive(Debug, thiserror::Error)]
pub enum Error {
    #[error("请选择文件名有效的 Markdown 或 TXT 文件")]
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
    #[error("数据库来自更新版本，请升级 FeedLearn")]
    Version,
    #[error("备份已存在，未覆盖原文件")]
    Exists,
    #[error("本地数据库错误 · {0}")]
    Storage(#[from] rusqlite::Error),
}
