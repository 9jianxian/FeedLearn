//! Read-only folder discovery. Only the preview held in Rust can authorize a batch.
use super::{
    Decision, Error, Library, Result, ReviewCounts, insert_sections, old_cards, plan_import,
    set_resume, write_sections,
};
use rusqlite::{Connection, OptionalExtension, params};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::{
    collections::{HashMap, HashSet},
    fs,
    io::Read,
    path::Path,
    sync::atomic::{AtomicBool, Ordering},
};

use super::{Section, pdf::PdfRules};
use std::sync::Arc;

// Extraction lives in the PDF adapter. FolderScan retains text and figure
// anchors, never the complete source bytes or a path provided by the view.
#[derive(Debug, Clone, Copy)]
pub struct PdfAdapter {
    pub read: fn(&Path) -> Result<Vec<u8>>,
    pub extract: fn(&[u8], &PdfRules, &AtomicBool) -> Result<FolderPdf>,
}

#[derive(Debug)]
pub struct FolderPdf {
    pub sections: Vec<Section>,
    pub figures: HashMap<usize, Vec<crate::media::Figure>>,
    pub partial: bool,
    pub empty: Vec<usize>,
    pub failed: Vec<usize>,
    pub pages: usize,
}

fn pdf_bytes(path: &Path, adapter: PdfAdapter) -> Result<(Vec<u8>, Hash)> {
    check_path(path)?;
    if !fs::symlink_metadata(path)?.is_file() {
        return Err(Error::InvalidFile);
    }
    let bytes = (adapter.read)(path)?;
    if bytes.len() > crate::media::PDF_LIMIT {
        return Err(Error::PdfLimit);
    }
    let hash = Sha256::digest(&bytes).into();
    Ok((bytes, hash))
}

type Hash = [u8; 32];
const MAX: u64 = crate::MAX_TEXT_BYTES as u64;

#[derive(Serialize, Debug, Clone, Copy, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub enum FileChange {
    Added,
    Changed,
    Moved,
    Unchanged,
    Skipped,
    Missing,
}

#[derive(Serialize, Debug, Clone)]
pub struct FolderScan {
    #[serde(skip)]
    level: u8,
    pub root: String,
    pub items: Vec<FolderItem>,
    #[serde(skip)]
    root_id: Option<i64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    repairing: Option<String>,
}

#[derive(Debug, Clone)]
struct Source {
    id: i64,
    revision: i64,
    name: String,
    relative: String,
    digest: Vec<u8>,
    saving: bool,
}

#[derive(Serialize, Debug, Clone)]
pub struct FolderItem {
    pub relative: String,
    pub change: FileChange,
    pub reason: String,
    #[serde(skip)]
    adapter: Option<PdfAdapter>,
    #[serde(skip)]
    pdf: Option<Arc<FolderPdf>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub rules: Option<PdfRules>,
    pub pages: usize,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub empty: Vec<usize>,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub failed: Vec<usize>,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub samples: Vec<String>,
    pub legacy: bool,
    pub images: bool,
    pub saving: bool,
    pub counts: ReviewCounts,
    #[serde(skip)]
    previous: Option<Source>,
    #[serde(skip)]
    allow_whole: bool,
    #[serde(skip)]
    digest: Option<Hash>,
}

#[derive(Deserialize, Debug)]
pub struct FolderChoice {
    pub index: usize,
    #[serde(default)]
    pub link: bool,
    #[serde(default)]
    pub decisions: Vec<Decision>,
    #[serde(default)]
    pub retained: Vec<i64>,
}

#[derive(Serialize)]
pub struct FolderDraft {
    pub name: String,
    pub text: String,
    pub preview: super::Preview,
}

fn link(meta: &fs::Metadata) -> bool {
    #[cfg(windows)]
    {
        use std::os::windows::fs::MetadataExt;
        if meta.file_attributes() & 0x400 != 0 {
            return true;
        }
    }
    meta.is_symlink()
}

pub(super) fn check_path(path: &Path) -> Result<()> {
    if !path.is_absolute()
        || path
            .components()
            .any(|c| matches!(c, std::path::Component::ParentDir))
    {
        return Err(Error::Folder);
    }
    #[cfg(windows)]
    if !matches!(path.components().next(),Some(std::path::Component::Prefix(p)) if matches!(p.kind(),std::path::Prefix::Disk(_)|std::path::Prefix::VerbatimDisk(_)))
    {
        return Err(Error::Folder);
    }
    for part in path
        .ancestors()
        .filter(|p| p.is_absolute())
        .collect::<Vec<_>>()
        .into_iter()
        .rev()
    {
        if link(&fs::symlink_metadata(part)?) {
            return Err(Error::Folder);
        }
    }
    Ok(())
}

fn file_text(path: &Path, level: u8) -> Result<(String, Hash)> {
    check_path(path)?;
    let meta = fs::symlink_metadata(path)?;
    if !meta.is_file() || meta.len() > MAX {
        return Err(Error::InvalidFile);
    }
    let mut bytes = Vec::new();
    fs::File::open(path)?
        .take(MAX + 1)
        .read_to_end(&mut bytes)?;
    if bytes.len() as u64 > MAX {
        return Err(Error::InvalidFile);
    }
    let text = String::from_utf8(bytes).map_err(|_| Error::InvalidFile)?;
    let mut hasher = Sha256::new();
    if level != 1
        && path
            .extension()
            .and_then(|s| s.to_str())
            .and_then(crate::DocumentFormat::from_extension)
            == Some(crate::DocumentFormat::Markdown)
    {
        hasher.update([0, level]);
    }
    hasher.update(text.as_bytes());
    let digest = hasher.finalize().into();
    Ok((text, digest))
}

fn filename(relative: &str) -> &str {
    relative.rsplit('/').next().unwrap_or(relative)
}
fn format(relative: &str) -> Option<crate::DocumentFormat> {
    crate::DocumentFormat::from_extension(relative.rsplit_once('.')?.1)
}

impl FolderScan {
    /// Revalidate the scanned note before resolving any relative image paths.
    pub fn image_sources(&self, index: usize) -> Result<Vec<String>> {
        let item = self.items.get(index).ok_or(Error::InvalidDecision)?;
        if !item.images || matches!(item.change, FileChange::Skipped | FileChange::Missing) {
            return Err(Error::InvalidDecision);
        }
        let root = Path::new(&self.root);
        check_path(root)?;
        let text = item.checked_text(root, self.level)?;
        let sections = item.parts(&text, self.level)?;
        let mut seen = HashSet::new();
        Ok(sections
            .iter()
            .flat_map(|s| crate::media::sources(&s.body))
            .filter(|s| seen.insert(s.clone()))
            .collect())
    }
}

impl FolderItem {
    fn skipped(relative: String, reason: String) -> Self {
        Self {
            relative,
            reason,
            change: FileChange::Skipped,
            previous: None,
            allow_whole: true,
            digest: None,
            adapter: None,
            pdf: None,
            rules: None,
            pages: 0,
            empty: vec![],
            failed: vec![],
            samples: vec![],
            legacy: false,
            images: false,
            saving: false,
            counts: ReviewCounts::default(),
        }
    }

    fn parts(&self, text: &str, level: u8) -> Result<Vec<Section>> {
        if let Some(pdf) = &self.pdf {
            return Ok(pdf.sections.clone());
        }
        crate::parse::import_sections(filename(&self.relative), text, level, self.allow_whole)
    }
    fn checked_text(&self, root: &Path, level: u8) -> Result<String> {
        if let Some(adapter) = self.adapter {
            let (_, digest) = pdf_bytes(&root.join(&self.relative), adapter)?;
            if self.digest != Some(digest) {
                return Err(Error::Stale);
            }
            return Ok(String::new());
        }
        let (text, digest) = file_text(&root.join(&self.relative), level)?;
        if self.digest != Some(digest) {
            return Err(Error::Stale);
        }
        Ok(text)
    }
}

fn root_id(db: &Connection, root: &str) -> Result<Option<i64>> {
    Ok(db
        .query_row("SELECT id FROM folder_root WHERE path=?1", [root], |r| {
            r.get(0)
        })
        .optional()?)
}

// Read the image preference with the source identity. A scan of an
// unchanged folder must not prepare a separate SQL query per document.
fn folder_sources(db: &Connection, root: Option<i64>) -> Result<Vec<Source>> {
    let Some(id) = root else {
        return Ok(Vec::new());
    };
    let mut stmt = db.prepare(
        "SELECT d.id,d.revision,d.name,f.relative,f.digest,p.document_id IS NOT NULL
         FROM folder_source f JOIN document d ON d.id=f.document_id
         LEFT JOIN picture_mode p ON p.document_id=d.id
         WHERE f.root_id=?1 ORDER BY f.relative",
    )?;
    Ok(stmt
        .query_map([id], |row| {
            Ok(Source {
                id: row.get(0)?,
                revision: row.get(1)?,
                name: row.get(2)?,
                relative: row.get(3)?,
                digest: row.get(4)?,
                saving: row.get(5)?,
            })
        })?
        .collect::<rusqlite::Result<_>>()?)
}

fn cancelled(cancel: &AtomicBool) -> Result<()> {
    if cancel.load(Ordering::Relaxed) {
        Err(Error::Cancelled)
    } else {
        Ok(())
    }
}

fn enumerate(
    root: &Path,
    cancel: &AtomicBool,
    adapter: Option<PdfAdapter>,
) -> Result<Vec<FolderItem>> {
    let mut items = Vec::new();
    let mut todo = vec![root.to_owned()];
    while let Some(dir) = todo.pop() {
        cancelled(cancel)?;
        let entries = match check_path(&dir).and_then(|_| Ok(fs::read_dir(&dir)?)) {
            Ok(entries) => entries,
            Err(e) if dir != root => {
                items.push(FolderItem::skipped(
                    dir.strip_prefix(root).unwrap().display().to_string(),
                    e.to_string(),
                ));
                continue;
            }
            Err(e) => return Err(e),
        };
        for entry in entries {
            cancelled(cancel)?;
            let path = match entry {
                Ok(e) => e.path(),
                Err(e) => {
                    items.push(FolderItem::skipped(
                        dir.display().to_string(),
                        e.to_string(),
                    ));
                    continue;
                }
            };
            let rel = path.strip_prefix(root).map_err(|_| Error::Folder)?;
            let Some(relative) = rel.to_str() else {
                items.push(FolderItem::skipped(
                    rel.to_string_lossy().into_owned(),
                    "文件名编码无效".into(),
                ));
                continue;
            };
            let relative = relative.replace(std::path::MAIN_SEPARATOR, "/");
            let reason = match fs::symlink_metadata(&path) {
                Err(e) => e.to_string(),
                Ok(m) if link(&m) => "链接或目录联接，已跳过".into(),
                Ok(m) if m.is_dir() => {
                    todo.push(path);
                    continue;
                }
                Ok(m) if !m.is_file() => "非常规文件".into(),
                Ok(_) if adapter.is_some() && relative.to_ascii_lowercase().ends_with(".pdf") => {
                    String::new()
                }
                Ok(_)
                    if path
                        .extension()
                        .and_then(|s| s.to_str())
                        .and_then(crate::DocumentFormat::from_extension)
                        .is_none() =>
                {
                    if adapter.is_some() {
                        "不支持的文件格式".into()
                    } else {
                        "仅支持 Markdown 和 TXT".into()
                    }
                }
                Ok(_) => String::new(),
            };
            items.push(FolderItem::skipped(relative, reason));
        }
    }
    items.sort_by(|a, b| a.relative.cmp(&b.relative));
    Ok(items)
}

fn missing(path: &Path) -> bool {
    matches!(check_path(path),Err(Error::Io(e)) if e.kind()==std::io::ErrorKind::NotFound)
}

impl Library {
    /// A dedicated read-only connection for background work. Tests can also use an in-memory copy.
    pub fn scan_reader(&self) -> Result<Self> {
        let db = match self.0.path().filter(|p| !p.is_empty()) {
            Some(p) => Connection::open_with_flags(p, rusqlite::OpenFlags::SQLITE_OPEN_READ_ONLY)?,
            None => {
                let mut copy = Connection::open_in_memory()?;
                rusqlite::backup::Backup::new(&self.0, &mut copy)?.run_to_completion(
                    128,
                    std::time::Duration::from_millis(5),
                    None,
                )?;
                copy
            }
        };
        db.pragma_update(None, "query_only", true)?;
        Ok(Self(db, Default::default(), Default::default(), self.3))
    }

    pub fn folders(&self) -> Result<Vec<String>> {
        let mut stmt = self
            .0
            .prepare("SELECT path FROM folder_root ORDER BY id DESC")?;
        Ok(stmt
            .query_map([], |row| row.get(0))?
            .collect::<rusqlite::Result<_>>()?)
    }

    pub fn scan_folder(&self, root: &Path, cancel: &AtomicBool) -> Result<FolderScan> {
        self.scan_folder_with_progress(root, cancel, |_, _| {})
    }

    /// Report the number of inspected entries after discovery, including skips.
    pub fn scan_folder_with_progress(
        &self,
        root: &Path,
        cancel: &AtomicBool,
        report: impl FnMut(usize, usize),
    ) -> Result<FolderScan> {
        self.scan_documents(root, cancel, None, report)
    }

    pub fn scan_documents(
        &self,
        root: &Path,
        cancel: &AtomicBool,
        adapter: Option<PdfAdapter>,
        mut report: impl FnMut(usize, usize),
    ) -> Result<FolderScan> {
        cancelled(cancel)?;
        check_path(root)?;
        let canonical = fs::canonicalize(root)?;
        #[cfg(windows)]
        let canonical = canonical
            .to_str()
            .and_then(|s| s.strip_prefix(r"\\?\"))
            .map(std::path::PathBuf::from)
            .unwrap_or(canonical);
        let root = canonical.to_str().ok_or(Error::Folder)?.to_owned();
        let mut items = enumerate(&canonical, cancel, adapter)?;
        let root_id = root_id(&self.0, &root)?;
        let known = folder_sources(&self.0, root_id)?;
        let by_path: HashMap<_, _> = known
            .iter()
            .map(|s| (s.relative.to_ascii_lowercase(), s))
            .collect();
        let mut by_hash = HashMap::<Vec<u8>, Vec<&Source>>::new();
        for source in &known {
            by_hash
                .entry(source.digest.clone())
                .or_default()
                .push(source);
        }
        let mut seen = HashSet::new();
        let mut frequencies = HashMap::<Hash, usize>::new();
        let total = items.len();
        for (completed, item) in items.iter_mut().enumerate() {
            report(completed, total);
            cancelled(cancel)?;
            let key = item.relative.to_ascii_lowercase();
            seen.insert(key.clone());
            if !item.reason.is_empty() {
                continue;
            }
            let prior = by_path.get(&key).copied();
            if item.relative.to_ascii_lowercase().ends_with(".pdf") {
                item.adapter = adapter;
            }
            match self.classify_file(&canonical, item, prior, cancel, None) {
                Ok(hash) => {
                    item.digest = Some(hash);
                    *frequencies.entry(hash).or_default() += 1;
                }
                Err(e) => {
                    item.change = FileChange::Skipped;
                    item.reason = e.to_string();
                }
            }
        }
        report(total, total);
        cancelled(cancel)?;
        let mut moved = HashSet::new();
        for item in &mut items {
            cancelled(cancel)?;
            if item.change != FileChange::Added {
                continue;
            }
            let Some(hash) = item.digest else { continue };
            if frequencies[&hash] == 1
                && let Some([prior]) = by_hash.get(hash.as_slice()).map(Vec::as_slice)
                && !seen.contains(&prior.relative.to_ascii_lowercase())
                && format(&prior.relative) == format(&item.relative)
                && missing(&canonical.join(&prior.relative))
            {
                item.change = FileChange::Moved;
                item.reason = format!("原位置 · {}", prior.relative);
                item.legacy = false;
                item.saving = prior.saving;
                item.previous = Some((*prior).clone());
                moved.insert(prior.id);
            }
        }
        for s in &known {
            if !seen.contains(&s.relative.to_ascii_lowercase()) && !moved.contains(&s.id) {
                let mut item =
                    FolderItem::skipped(s.relative.clone(), "未找到或目录不可读，保留原卡".into());
                item.change = FileChange::Missing;
                items.push(item);
            }
        }
        Ok(FolderScan {
            level: self.3,
            root,
            root_id,
            repairing: None,
            items,
        })
    }

    /// Only a user-selected destination is inspected. A repair never imports,
    /// splits, archives or rewrites a card, even when other files are present.
    pub fn preview_relocation(
        &self,
        old_root: &str,
        mut scan: FolderScan,
        cancel: &AtomicBool,
    ) -> Result<FolderScan> {
        if old_root == scan.root || scan.repairing.is_some() {
            return Err(Error::InvalidDecision);
        }
        let old_id = root_id(&self.0, old_root)?.ok_or(Error::Stale)?;
        let sources = folder_sources(&self.0, Some(old_id))?;
        let mut counts = HashMap::new();
        for src in &sources {
            *counts.entry(src.digest.clone()).or_insert(0usize) += 1;
        }
        let mut by_digest = HashMap::<Hash, Vec<usize>>::new();
        let mut paths = HashMap::new();
        for (i, item) in scan.items.iter().enumerate() {
            cancelled(cancel)?;
            paths.insert(item.relative.to_ascii_lowercase(), i);
            if let Some(hash) = item.digest {
                by_digest.entry(hash).or_default().push(i);
            }
        }
        let mut repaired = Vec::new();
        for src in sources {
            cancelled(cancel)?;
            let same = paths.get(&src.relative.to_ascii_lowercase()).copied();
            let hits = by_digest
                .get(src.digest.as_slice())
                .map_or(&[][..], Vec::as_slice);
            let exact = same.filter(|i| {
                scan.items[*i]
                    .digest
                    .as_ref()
                    .is_some_and(|h| h.as_slice() == src.digest)
            });
            let moved = match hits {
                [i] if counts[&src.digest] == 1
                    && format(&src.relative) == format(&scan.items[*i].relative) =>
                {
                    Some(*i)
                }
                _ => None,
            };
            let candidate = exact.or(moved).map(|i| &scan.items[i]);
            let mut item = FolderItem::skipped(src.relative.clone(), String::new());
            if let Some(file) = candidate.filter(|f| f.change == FileChange::Added) {
                item.relative = file.relative.clone();
                item.digest = file.digest;
                item.adapter = file.adapter;
                item.change = FileChange::Moved;
                item.reason = if exact.is_some() {
                    "路径与内容一致".into()
                } else {
                    format!("原位置 · {}", src.relative)
                };
                item.previous = Some(src);
            } else {
                item.reason = if candidate.is_some() {
                    "目标文件已关联"
                } else if !hits.is_empty() {
                    "内容重复，无法唯一匹配"
                } else if same.is_some() {
                    "内容、分卡设置或读取权限不同"
                } else {
                    "未匹配，保留原位置"
                }
                .into();
            }
            repaired.push(item);
        }
        scan.items = repaired;
        scan.repairing = Some(old_root.to_owned());
        Ok(scan)
    }

    fn classify_file(
        &self,
        root: &Path,
        item: &mut FolderItem,
        prior: Option<&Source>,
        cancel: &AtomicBool,
        override_rules: Option<PdfRules>,
    ) -> Result<Hash> {
        let path = root.join(&item.relative);
        let mut bytes = Vec::new();
        let (text, hash) = if let Some(adapter) = item.adapter {
            let (raw, digest) = pdf_bytes(&path, adapter)?;
            bytes = raw;
            let name = prior.map_or_else(|| filename(&item.relative), |s| s.name.as_str());
            item.rules = Some(self.pdf_rules(name)?);
            (String::new(), digest)
        } else {
            file_text(&path, self.3)?
        };
        let lower = item.relative.to_ascii_lowercase();
        item.images = (lower.ends_with(".md") || lower.ends_with(".markdown"))
            && (text.contains("![")
                || (text.contains('<') && !super::media::sources(&text).is_empty()));
        if let Some(source) = prior {
            item.saving = source.saving;
        }
        if let Some(source) = prior
            && override_rules.is_none()
            && source.digest == hash
        {
            item.change = if item.relative == source.relative {
                FileChange::Unchanged
            } else {
                FileChange::Moved
            };
            item.previous = Some(source.clone());
            item.reason = if item.change == FileChange::Moved {
                format!("原位置 · {}", source.relative)
            } else {
                "内容未变化".into()
            };
            if item.saving && item.images && item.change == FileChange::Unchanged {
                let parent = Path::new(&item.relative).parent().ok_or(Error::Folder)?;
                let mut stmt=self.0.prepare("SELECT DISTINCT src,digest FROM picture_copy p JOIN card c ON p.card_id=c.id WHERE c.document_id=? AND c.archived=0")?;
                let mut rows = stmt.query([source.id])?;
                while let Some(row) = rows.next()? {
                    let src: String = row.get(0)?;
                    let digest: String = row.get(1)?;
                    if let Ok(data) = super::pictures::local_bytes(root, parent, &src)
                        && crate::media::digest(&data) != digest
                    {
                        item.reason = "插图更新".into();
                        item.change = FileChange::Changed;
                        break;
                    }
                }
            }
            if item.change == FileChange::Changed && self.3 == 0 {
                item.allow_whole = self.whole_note_layout(source.id)?;
            }
            return Ok(hash);
        }
        let name = filename(&item.relative);
        if let Some(adapter) = item.adapter {
            let rules = override_rules
                .or_else(|| item.rules.clone())
                .ok_or(Error::PdfRules)?;
            let mut pdf = (adapter.extract)(&bytes, &rules, cancel)?;
            item.empty = pdf.empty.clone();
            item.failed = pdf.failed.clone();
            item.pages = pdf.pages;
            if pdf.sections.is_empty() {
                return Err(Error::Empty);
            }
            if let Some(source) = prior {
                if pdf.partial {
                    return Err(Error::PartialPdf);
                }
                if !rules.pages.trim().is_empty() {
                    let selected = rules.selection(super::pdf::MAX_PAGES)?;
                    for old in old_cards(&self.0, source.id)?
                        .into_iter()
                        .filter(|c| !c.archived)
                    {
                        if !super::pdf::selected_span(&old.trail, &selected)? {
                            pdf.sections.push(Section {
                                title: old.title,
                                trail: old.trail,
                                body: old.body,
                            });
                        }
                    }
                    pdf.sections
                        .sort_by_key(|s| super::pdf::page_number(&s.trail));
                }
            }
            if pdf.sections.len() > super::pdf::MAX_CARDS {
                return Err(Error::PdfLimit);
            }
            item.samples = pdf
                .sections
                .iter()
                .take(3)
                .map(|s| s.title.chars().take(80).collect())
                .collect();
            item.rules = Some(rules);
            item.pdf = Some(Arc::new(pdf));
        }
        if let Some(source) = prior
            && self.3 == 0
            && format(&item.relative) == Some(crate::DocumentFormat::Markdown)
        {
            item.allow_whole = self.whole_note_layout(source.id)?;
        }
        let parts = item.parts(&text, self.3)?;
        if let Some(source) = prior {
            let old = old_cards(&self.0, source.id)?;
            item.counts = plan_import(&old, &parts, &[], item.pdf.is_some())?.counts;
            item.change = FileChange::Changed;
            item.previous = Some(source.clone());
        } else {
            item.counts.added = parts.len();
            item.change = FileChange::Added;
            if let Some((id, revision)) = self
                .0
                .query_row(
                    "SELECT id,revision FROM document WHERE name=?1 AND sample=0",
                    [name],
                    |r| Ok((r.get(0)?, r.get(1)?)),
                )
                .optional()?
            {
                let old = old_cards(&self.0, id)?;
                // A folder may take over an older single-file import. Compare
                // using that file's original layout, even when a fresh copy
                // would now be read as one note.
                let legacy;
                let parts = if self.3 == 0
                    && parts.len() == 1
                    && format(&item.relative) == Some(crate::DocumentFormat::Markdown)
                    && !self.whole_note_layout(id)?
                {
                    legacy = crate::parse::import_sections(name, &text, 0, false)?;
                    &legacy
                } else {
                    &parts
                };
                let mut active = old.iter().filter(|c| !c.archived);
                if parts.iter().all(|s| {
                    active.next().is_some_and(|c| {
                        c.title == s.title && c.trail == s.trail && c.body == s.body
                    })
                }) && active.next().is_none()
                {
                    item.legacy = true;
                    item.previous = Some(Source {
                        id,
                        revision,
                        name: name.into(),
                        relative: String::new(),
                        digest: Vec::new(),
                        saving: false,
                    });
                    item.reason = "与同名单文件完全一致，可选择关联".into();
                }
            }
        }
        Ok(hash)
    }

    pub fn configure_folder_pdf(
        &self,
        scan: &mut FolderScan,
        index: usize,
        rules: PdfRules,
        cancel: &AtomicBool,
    ) -> Result<()> {
        let item = scan.items.get(index).ok_or(Error::InvalidDecision)?;
        if item.adapter.is_none()
            || !matches!(
                item.change,
                FileChange::Added | FileChange::Changed | FileChange::Unchanged
            )
            || scan.repairing.is_some()
        {
            return Err(Error::InvalidDecision);
        }
        let mut next = FolderItem::skipped(item.relative.clone(), String::new());
        next.adapter = item.adapter;
        let prior = if item.change == FileChange::Added {
            None
        } else {
            item.previous.as_ref()
        };
        let hash =
            self.classify_file(Path::new(&scan.root), &mut next, prior, cancel, Some(rules))?;
        if item.digest != Some(hash) {
            return Err(Error::Stale);
        }
        next.digest = Some(hash);
        scan.items[index] = next;
        Ok(())
    }

    pub fn folder_draft(&self, scan: &FolderScan, index: usize) -> Result<FolderDraft> {
        let item = scan.items.get(index).ok_or(Error::InvalidDecision)?;
        if item.change != FileChange::Changed {
            return Err(Error::InvalidDecision);
        }
        let source = item.previous.as_ref().ok_or(Error::Stale)?;
        let text = item.checked_text(Path::new(&scan.root), scan.level)?;
        let name = source.name.clone();
        let sections = item.parts(&text, scan.level)?;
        *self.1.borrow_mut() = Some(super::Draft {
            partial_pdf: false,
            pdf_rules: item.rules.clone(),
            name: name.clone(),
            text: text.clone(),
            sections: sections.into(),
        });
        let preview = self.review(&name, &text, &[])?;
        if source.revision != preview.revision {
            return Err(Error::Stale);
        }
        Ok(FolderDraft {
            name,
            text,
            preview,
        })
    }

    pub fn apply_folder(&mut self, scan: &FolderScan, choices: &[FolderChoice]) -> Result<i64> {
        self.apply_folder_images(scan, choices, &HashSet::new(), |_| false)
    }

    pub fn apply_folder_images(
        &mut self,
        scan: &FolderScan,
        choices: &[FolderChoice],
        save: &HashSet<usize>,
        valid: impl Fn(&[u8]) -> bool,
    ) -> Result<i64> {
        self.apply_folder_with(scan, choices, save, valid, None)
    }

    pub fn apply_prepared_folder(
        &mut self,
        scan: &FolderScan,
        choices: &[FolderChoice],
        save: &HashSet<usize>,
        prepared: &HashMap<usize, HashMap<String, String>>,
    ) -> Result<i64> {
        if save.len() != prepared.len() || !save.iter().all(|key| prepared.contains_key(key)) {
            return Err(Error::Stale);
        }
        self.apply_folder_with(scan, choices, save, |_| false, Some(prepared))
    }

    fn apply_folder_with(
        &mut self,
        scan: &FolderScan,
        choices: &[FolderChoice],
        save: &HashSet<usize>,
        valid: impl Fn(&[u8]) -> bool,
        prepared: Option<&HashMap<usize, HashMap<String, String>>>,
    ) -> Result<i64> {
        let store = self.store().ok();
        if choices.is_empty() {
            return Err(Error::InvalidDecision);
        }
        self.discard_preview();
        let root = Path::new(&scan.root);
        check_path(root)?;
        let tx = self
            .0
            .transaction_with_behavior(rusqlite::TransactionBehavior::Immediate)?;
        if root_id(&tx, &scan.root)? != scan.root_id {
            return Err(Error::Stale);
        }
        let root_id = match scan.root_id {
            Some(id) => id,
            None => {
                tx.execute("INSERT INTO folder_root(path) VALUES(?1)", [&scan.root])?;
                tx.last_insert_rowid()
            }
        };
        if let Some(old) = &scan.repairing {
            let old_id = self::root_id(&tx, old)?.ok_or(Error::Stale)?;
            let mut first = None;
            let mut seen = HashSet::new();
            for choice in choices {
                let item = scan.items.get(choice.index).ok_or(Error::InvalidDecision)?;
                if item.change != FileChange::Moved
                    || choice.link
                    || !choice.retained.is_empty()
                    || !choice.decisions.is_empty()
                    || !seen.insert(choice.index)
                    || !save.is_empty()
                {
                    return Err(Error::InvalidDecision);
                }
                let prev = item.previous.as_ref().ok_or(Error::Stale)?;
                item.checked_text(root, scan.level)?;
                if item.digest.as_ref().map(|h|h.as_slice())!=Some(prev.digest.as_slice()) ||
                    tx.execute("UPDATE folder_source SET root_id=?,relative=? WHERE document_id=? AND root_id=? AND relative=? AND digest=?",
                    params![root_id,item.relative,prev.id,old_id,prev.relative,prev.digest])?!=1 {return Err(Error::Stale);}
                let label = root.file_name().and_then(|n| n.to_str()).unwrap_or("目录");
                let name = format!("{label} [{root_id}]/{}", item.relative);
                if tx.execute("UPDATE document SET name=?,revision=revision+1 WHERE id=? AND revision=? AND name=?",params![name,prev.id,prev.revision,prev.name])?!=1{return Err(Error::Stale);}
                if first.is_none() {
                    first=tx.query_row("SELECT id FROM card WHERE document_id=? AND archived=0 ORDER BY position LIMIT 1",[prev.id],|r| r.get::<_,i64>(0)).optional()?;
                }
            }
            tx.execute("DELETE FROM folder_root WHERE id=?1 AND NOT EXISTS(SELECT 1 FROM folder_source WHERE root_id=?1)",[old_id])?;
            let id=tx.query_row("SELECT c.id FROM resume r JOIN card c ON c.id=r.card_id WHERE r.slot=1 AND c.archived=0",[],|r|r.get(0)).optional()?.or(first).ok_or(Error::Empty)?;
            tx.commit()?;
            return Ok(id);
        }
        let label = root.file_name().and_then(|n| n.to_str()).unwrap_or("目录");
        let mut seen = HashSet::new();
        tx.execute("DELETE FROM import_change", [])?;
        let mut first = None;
        for choice in choices {
            let item = scan.items.get(choice.index).ok_or(Error::InvalidDecision)?;
            if !seen.insert(choice.index)
                || (choice.link && !item.legacy)
                || ((!choice.decisions.is_empty() || !choice.retained.is_empty())
                    && item.change != FileChange::Changed)
            {
                return Err(Error::InvalidDecision);
            }
            let text = item.checked_text(root, scan.level)?;
            let rel = &item.relative;
            let display = format!("{label} [{root_id}]/{rel}");
            let parts = || item.parts(&text, scan.level);
            let (doc, first_card) = match item.change {
                FileChange::Added if !choice.link => {
                    if super::document(&tx, &display)?.is_some() {
                        return Err(Error::Stale);
                    }
                    tx.execute("INSERT INTO document(name) VALUES(?1)", [&display])?;
                    let id = tx.last_insert_rowid();
                    let start = insert_sections(&tx, id, &parts()?)?;
                    tx.execute(
                        "INSERT INTO import_change SELECT id,1 FROM card WHERE document_id=?1",
                        [id],
                    )?;
                    (id, start)
                }
                FileChange::Unchanged
                    if item.images && save.contains(&choice.index) != item.saving =>
                {
                    let prev = item.previous.as_ref().ok_or(Error::Stale)?;
                    if tx.execute(
                        "UPDATE document SET revision=revision+1 WHERE id=? AND revision=?",
                        params![prev.id, prev.revision],
                    )? != 1
                    {
                        return Err(Error::Stale);
                    }
                    let first=tx.query_row("SELECT id FROM card WHERE document_id=? AND archived=0 ORDER BY position LIMIT 1",[prev.id],|r|r.get(0))?;
                    (prev.id, first)
                }
                FileChange::Moved | FileChange::Changed | FileChange::Added => {
                    let prev = item.previous.as_ref().ok_or(Error::Stale)?;
                    if super::document(&tx, &prev.name)? != Some((prev.id, prev.revision)) {
                        return Err(Error::Stale);
                    }
                    if item.change == FileChange::Moved
                        && !prev.relative.eq_ignore_ascii_case(rel)
                        && !missing(&root.join(&prev.relative))
                    {
                        return Err(Error::Stale);
                    }
                    let first = if item.change == FileChange::Changed {
                        write_sections(
                            &tx,
                            prev.id,
                            true,
                            &parts()?,
                            &choice.decisions,
                            item.pdf.as_ref().map(|v| v.partial),
                            &choice.retained,
                        )?
                    } else {
                        tx.execute(
                            "UPDATE document SET revision=revision+1 WHERE id=?1",
                            [prev.id],
                        )?;
                        tx.query_row("SELECT id FROM card WHERE document_id=?1 AND archived=0 ORDER BY position LIMIT 1",[prev.id],|r|r.get(0))?
                    };
                    tx.execute(
                        "UPDATE document SET name=?1 WHERE id=?2",
                        params![display, prev.id],
                    )?;
                    (prev.id, first)
                }
                _ => return Err(Error::InvalidDecision),
            };
            let modified = std::fs::metadata(root.join(rel))
                .ok()
                .and_then(|m| m.modified().ok())
                .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
                .map(|d| d.as_secs() as i64)
                .filter(|n| *n > 0);
            super::context::save(&tx, doc, rel, &text, modified)?;
            tx.execute("INSERT INTO folder_source(document_id,root_id,relative,digest) VALUES(?1,?2,?3,?4)
                ON CONFLICT(document_id) DO UPDATE SET relative=excluded.relative,digest=excluded.digest",
                params![doc,root_id,rel,item.digest.ok_or(Error::Stale)?.as_slice()])?;
            if item.adapter.is_some() {
                if let (Some(pdf), Some(rules)) = (&item.pdf, &item.rules)
                    && !matches!(item.change, FileChange::Moved)
                    && !choice.link
                {
                    let mut plan = crate::media::Plan {
                        configured: true,
                        figures: pdf.figures.clone(),
                        ..Default::default()
                    };
                    if item.saving {
                        let (bytes, hash) =
                            pdf_bytes(&root.join(rel), item.adapter.ok_or(Error::Folder)?)?;
                        if Some(hash) != item.digest {
                            return Err(Error::Stale);
                        }
                        plan.save = true;
                        plan.copies.insert(
                            crate::media::PDF_ORIGINAL.into(),
                            store.as_ref().ok_or(Error::Folder)?.save(&bytes)?,
                        );
                    }
                    plan.apply(&tx, doc, &pdf.sections, Some(rules))?;
                    rules.write(&tx, doc)?;
                }
            } else if item.images || item.saving {
                let parts = parts()?;
                let mut plan = crate::media::Plan {
                    configured: true,
                    save: save.contains(&choice.index),
                    ..Default::default()
                };
                if let Some(copies) = prepared.and_then(|p| p.get(&choice.index)) {
                    plan.copies.clone_from(copies);
                } else if plan.save {
                    let store = store.as_ref().ok_or(Error::Folder)?;
                    let parent = Path::new(rel).parent().ok_or(Error::Folder)?;
                    for src in parts.iter().flat_map(|s| crate::media::sources(&s.body)) {
                        if plan.copies.contains_key(&src) {
                            continue;
                        }
                        let data = if super::feeds::feed_url(&src).is_ok() {
                            store.cached(&src)
                        } else {
                            super::pictures::local_bytes(root, parent, &src).ok()
                        };
                        if let Some(data) = data.filter(|b| valid(b)) {
                            plan.copies.insert(src, store.save(&data)?);
                        }
                    }
                }
                plan.apply(&tx, doc, &parts, None)?;
            }
            first.get_or_insert(first_card);
        }
        let current=tx.query_row("SELECT c.id FROM resume r JOIN card c ON c.id=r.card_id WHERE r.slot=1 AND c.archived=0",[],|r|r.get::<_,i64>(0)).optional()?.or(first).ok_or(Error::Empty)?;
        set_resume(&tx, current)?;
        tx.commit()?;
        Ok(current)
    }
}
