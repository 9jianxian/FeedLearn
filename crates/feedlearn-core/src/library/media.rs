//! Card-relative image anchors. A source is never a filesystem destination.
mod catalog;
use super::{
    Connection, Error, Library, Result, Section,
    folder::check_path,
    pdf,
    pictures::{self, Block},
};
pub use catalog::CacheTarget;
use rusqlite::{OptionalExtension, params};
use sha2::{Digest, Sha256};
/// Reserved source for a full PDF. Each selected card references the same
/// content-addressed asset, including cards without any figures.
pub const PDF_ORIGINAL: &str = "pdf:original";
pub const PDF_LIMIT: usize = 128 * 1024 * 1024;
use std::{
    collections::{HashMap, HashSet},
    fs,
    io::{Read, Write},
    path::{Path, PathBuf},
};

#[derive(Debug, Clone)]
pub struct Figure {
    pub anchor: usize,
    pub src: String,
    pub alt: String,
}

#[derive(Debug, PartialEq)]
pub struct NoteImages {
    doc: i64,
    revision: i64,
    pub name: String,
    pub entries: Vec<(i64, Vec<String>)>,
    pub saved: HashMap<String, String>,
    pub originals: HashMap<i64, String>,
}

impl NoteImages {
    pub fn matches_document(&self, id: i64, revision: i64) -> bool {
        self.doc == id && self.revision == revision
    }
}

#[derive(Default)]
pub struct Plan {
    pub figures: HashMap<usize, Vec<Figure>>,
    pub copies: HashMap<String, String>,
    pub save: bool,
    pub configured: bool,
}

pub fn digest(bytes: &[u8]) -> String {
    use std::fmt::Write;
    let mut out = String::with_capacity(64);
    for b in Sha256::digest(bytes) {
        write!(out, "{b:02x}").unwrap();
    }
    out
}

pub fn sources(body: &str) -> Vec<String> {
    if !body.contains("![") && !body.contains('<') {
        return vec![];
    }
    pictures::blocks(body)
        .into_iter()
        .filter_map(|b| match b {
            Block::Picture {
                src, local, host, ..
            } if local || host.is_some() => Some(src),
            _ => None,
        })
        .collect()
}

pub fn replace_figures(tx: &Connection, id: i64, figures: &[Figure]) -> Result<()> {
    tx.execute("DELETE FROM figure WHERE card_id=?", [id])?;
    let mut stmt = tx.prepare_cached("INSERT INTO figure VALUES(?,?,?,?,?)")?;
    for (i, pic) in figures.iter().enumerate() {
        stmt.execute(params![id, i as i64, pic.anchor as i64, pic.src, pic.alt])?;
    }
    Ok(())
}

impl Plan {
    pub(super) fn apply(
        &self,
        tx: &Connection,
        doc: i64,
        parts: &[Section],
        rules: Option<&pdf::PdfRules>,
    ) -> Result<()> {
        if !self.configured {
            return Ok(());
        }
        let selected = rules.map(|r| r.selection(pdf::MAX_PAGES)).transpose()?;
        let mut idx = 0;
        let mut rows =
            tx.prepare("SELECT id FROM card WHERE document_id=? AND archived=0 ORDER BY position")?;
        let ids = rows.query_map([doc], |r| r.get::<_, i64>(0))?;
        if self.save {
            tx.execute("INSERT OR IGNORE INTO picture_mode VALUES(?)", [doc])?;
        } else {
            tx.execute("DELETE FROM picture_mode WHERE document_id=?", [doc])?;
        }
        for (id, part) in ids.zip(parts) {
            let id = id?;
            if let Some(pages) = &selected
                && pages
                    .binary_search(&pdf::page_number(&part.trail).ok_or(Error::PdfRules)?)
                    .is_err()
            {
                continue;
            }
            let figures = self
                .figures
                .get(&idx)
                .map(Vec::as_slice)
                .unwrap_or_default();
            idx += 1;
            let keys = if rules.is_some() {
                replace_figures(tx, id, figures)?;
                if self.save && self.copies.contains_key(PDF_ORIGINAL) {
                    vec![PDF_ORIGINAL.to_owned()]
                } else {
                    figures.iter().map(|v| v.src.clone()).collect()
                }
            } else {
                sources(&part.body)
            };
            update_copies(tx, id, &keys, self.save, &self.copies)?;
        }
        Ok(())
    }
}

pub fn update_copies(
    tx: &Connection,
    id: i64,
    keys: &[String],
    save: bool,
    copies: &HashMap<String, String>,
) -> Result<()> {
    let mut old = tx.prepare_cached("SELECT src FROM picture_copy WHERE card_id=?")?;
    for src in old
        .query_map([id], |r| r.get::<_, String>(0))?
        .collect::<rusqlite::Result<Vec<_>>>()?
    {
        if !save || !keys.contains(&src) {
            tx.execute(
                "DELETE FROM picture_copy WHERE card_id=? AND src=?",
                params![id, src],
            )?;
        }
    }
    if save {
        for src in keys {
            if let Some(hash) = copies.get(src) {
                tx.execute(
                    "INSERT OR REPLACE INTO picture_copy VALUES(?,?,?)",
                    params![id, src, hash],
                )?;
            }
        }
    }
    Ok(())
}

impl Library {
    pub fn note_images(&self, doc: i64) -> Result<NoteImages> {
        let (name,revision):(String,i64)=self.0.query_row("SELECT name,revision FROM document WHERE id=? AND sample=0 AND NOT EXISTS(SELECT 1 FROM rss_source WHERE document_id=document.id)",[doc],|r| Ok((r.get(0)?,r.get(1)?)))?;
        let lower = name.to_ascii_lowercase();
        let pdf = lower.ends_with(".pdf");
        let markdown = lower.ends_with(".md") || lower.ends_with(".markdown");
        // Read each relation once for this document. Do not resolve the same
        // document, re-prepare statements or parse plain text for every card.
        let mut copies = HashMap::<i64, HashMap<String, String>>::new();
        let mut originals = HashMap::new();
        let mut saved = HashMap::new();
        let mut entries = Vec::new();
        let mut links = self.0.prepare_cached(
            "SELECT p.card_id,p.src,p.digest FROM card c JOIN picture_copy p ON p.card_id=c.id
             WHERE c.document_id=?1 AND c.archived=0",
        )?;
        let mut rows = links.query([doc])?;
        while let Some(r) = rows.next()? {
            let id = r.get::<_, i64>(0)?;
            let src = r.get::<_, String>(1)?;
            let hash = r.get::<_, String>(2)?;
            if pdf && src == PDF_ORIGINAL {
                originals.insert(id, hash);
            } else {
                copies.entry(id).or_default().insert(src, hash);
            }
        }
        let mut figures = HashMap::<i64, Vec<(usize, String)>>::new();
        let mut images = self.0.prepare_cached(
            "SELECT f.card_id,f.anchor,f.src FROM card c JOIN figure f ON f.card_id=c.id
             WHERE c.document_id=?1 AND c.archived=0 ORDER BY f.card_id,f.ordinal",
        )?;
        let mut rows = images.query([doc])?;
        while let Some(r) = rows.next()? {
            figures
                .entry(r.get(0)?)
                .or_default()
                .push((r.get::<_, u32>(1)? as usize, r.get(2)?));
        }
        let mut stmt = self.0.prepare_cached(
            "SELECT id,body FROM card WHERE document_id=?1 AND archived=0 ORDER BY position",
        )?;
        let mut rows = stmt.query([doc])?;
        while let Some(r) = rows.next()? {
            let id = r.get::<_, i64>(0)?;
            let mut keys = Vec::new();
            if let Some(items) = figures.remove(&id) {
                let body = r.get::<_, String>(1)?;
                let mut from = 0;
                for (at, src) in items {
                    if !body.is_char_boundary(at) || at < from {
                        return Err(Error::Incomplete);
                    }
                    from = at;
                    if src.starts_with("pdf:") || super::feeds::feed_url(&src).is_ok() {
                        keys.push(src);
                    }
                }
            } else if markdown {
                keys = sources(&r.get::<_, String>(1)?);
            }
            for src in &keys {
                if let Some(hash) = originals.get(&id).or_else(|| copies.get(&id)?.get(src)) {
                    saved.insert(src.clone(), hash.clone());
                }
            }
            if pdf || !keys.is_empty() {
                entries.push((id, keys));
            }
        }
        Ok(NoteImages {
            doc,
            revision,
            name,
            entries,
            saved,
            originals,
        })
    }

    pub fn switch_note_images(
        &mut self,
        before: &NoteImages,
        save: bool,
        copies: &HashMap<String, String>,
    ) -> Result<()> {
        if before.entries.is_empty() {
            return Err(Error::InvalidDecision);
        }
        let tx = self.0.unchecked_transaction()?;
        if self.note_images(before.doc)? != *before {
            return Err(Error::Stale);
        }
        let pdf = before.name.to_ascii_lowercase().ends_with(".pdf");
        let marker = [PDF_ORIGINAL.to_owned()];
        if save {
            let store = self.store()?;
            let mut verified = HashSet::new();
            if pdf {
                let key = copies.get(PDF_ORIGINAL).ok_or(Error::Incomplete)?;
                if !store.read(key)?.starts_with(b"%PDF-") {
                    return Err(Error::Incomplete);
                }
            } else {
                for src in before.entries.iter().flat_map(|(_, keys)| keys) {
                    let key = copies.get(src).ok_or(Error::Incomplete)?;
                    if verified.insert(key) {
                        store.read(key)?;
                    }
                }
            }
            tx.execute("INSERT OR IGNORE INTO picture_mode VALUES(?)", [before.doc])?;
        } else {
            tx.execute("DELETE FROM picture_mode WHERE document_id=?", [before.doc])?;
        }
        for (id, keys) in &before.entries {
            update_copies(&tx, *id, if pdf { &marker } else { keys }, save, copies)?;
        }
        tx.commit()?;
        Ok(())
    }

    pub fn has_figures(&self, id: i64) -> Result<bool> {
        Ok(self
            .0
            .prepare_cached("SELECT 1 FROM figure WHERE card_id=?")?
            .exists([id])?)
    }
    pub fn draft_images(&self) -> Vec<String> {
        self.1
            .borrow()
            .as_ref()
            .map(|d| d.sections.iter().flat_map(|s| sources(&s.body)).collect())
            .unwrap_or_default()
    }
    pub fn fingerprint(&self, id: i64) -> Result<Option<String>> {
        // A text-only page has no figure from which to recover a file digest.
        let folder=self.0.query_row("SELECT lower(hex(f.digest)) FROM folder_source f JOIN card c ON c.document_id=f.document_id WHERE c.id=? AND length(f.digest)=32 AND lower(f.relative) LIKE '%.pdf'",[id],|row|row.get::<_,String>(0)).optional()?;
        if folder.is_some() {
            return Ok(folder);
        }
        if let Some(hash) = self.copied(id, PDF_ORIGINAL)? {
            return Ok(Some(hash));
        }
        Ok(self
            .0
            .query_row(
                "SELECT src FROM figure WHERE card_id=? AND src LIKE 'pdf:%' LIMIT 1",
                [id],
                |r| r.get::<_, String>(0),
            )
            .optional()?
            .and_then(|v| v.split(':').nth(1).map(str::to_owned)))
    }
    pub fn saves_images(&self, name: &str) -> Result<bool> {
        Ok(self
            .0
            .prepare(
                "SELECT 1 FROM picture_mode p JOIN document d ON d.id=p.document_id WHERE d.name=?",
            )?
            .exists([name])?)
    }
    pub fn media_blocks(&self, id: i64) -> Result<Vec<Block>> {
        let body = self.detail(id)?;
        let mut stmt = self
            .0
            .prepare("SELECT anchor,src,alt FROM figure WHERE card_id=? ORDER BY ordinal")?;
        let mut rows = stmt.query([id])?;
        let mut out = vec![];
        let mut from = 0;
        while let Some(r) = rows.next()? {
            let at = r.get::<_, u32>(0)? as usize;
            let src: String = r.get(1)?;
            if !body.is_char_boundary(at) || at < from {
                return Err(Error::Incomplete);
            }
            if at > from {
                out.push(Block::Text {
                    text: body[from..at].to_owned(),
                });
            }
            let host = super::feeds::feed_url(&src)
                .ok()
                .and_then(|u| u.host_str().map(String::from));
            out.push(Block::Picture {
                alt: r.get(2)?,
                link: None,
                width: None,
                percent: None,
                zoom: None,
                src,
                host,
                local: false,
            });
            from = at;
        }
        if out.is_empty() && self.picture_document(id).is_ok() {
            return Ok(pictures::blocks(&body));
        }
        if from < body.len() {
            out.push(Block::Text {
                text: body[from..].to_owned(),
            });
        }
        Ok(out)
    }
    pub fn copied(&self, id: i64, src: &str) -> Result<Option<String>> {
        Ok(self
            .0
            .query_row(
                "SELECT digest FROM picture_copy WHERE card_id=? AND src=?",
                params![id, src],
                |r| r.get(0),
            )
            .optional()?)
    }
    pub fn pin(&self, id: i64, src: &str, bytes: &[u8]) -> Result<()> {
        if !self
            .media_blocks(id)?
            .iter()
            .any(|b| matches!(b,Block::Picture{src:s,..} if s==src))
        {
            return Err(Error::Stale);
        }
        let key = self.store()?.save(bytes)?;
        self.0.execute(
            "INSERT OR REPLACE INTO picture_copy VALUES(?,?,?)",
            params![id, src, key],
        )?;
        Ok(())
    }
    pub fn store(&self) -> Result<Store> {
        // In-memory libraries (including headless tests) never share a media root.
        if self.0.path().is_none_or(str::is_empty) {
            if self.2.get().is_none() {
                self.2
                    .set(tempfile::tempdir()?)
                    .map_err(|_| Error::Incomplete)?;
            }
            return Ok(Store(
                self.2.get().ok_or(Error::Incomplete)?.path().to_owned(),
            ));
        }
        Ok(Store(
            Path::new(self.0.path().ok_or(Error::Incomplete)?)
                .parent()
                .ok_or(Error::Incomplete)?
                .canonicalize()?,
        ))
    }
    pub fn assets(&self) -> Result<HashSet<String>> {
        Ok(self
            .0
            .prepare("SELECT DISTINCT digest FROM picture_copy")?
            .query_map([], |r| r.get(0))?
            .collect::<rusqlite::Result<_>>()?)
    }
    // Cache entries can be shared between feeds and Markdown files. Only
    // discard unreferenced entries when a source is explicitly removed.
    pub fn collect_cache(&self) -> Result<()> {
        let store = self.store()?;
        let files = store.files("cache")?;
        if files.is_empty() {
            return Ok(());
        }
        let mut keep = HashSet::new();
        let mut stmt = self
            .0
            .prepare("SELECT DISTINCT src FROM figure WHERE src LIKE 'https://%'")?;
        for src in stmt.query_map([], |r| r.get::<_, String>(0))? {
            keep.insert(digest(src?.as_bytes()));
        }
        let mut stmt=self.0.prepare("SELECT body FROM card c JOIN document d ON d.id=c.document_id WHERE (lower(d.name) LIKE '%.md' OR lower(d.name) LIKE '%.markdown') AND (instr(c.body,'![')>0 OR instr(c.body,'<')>0)")?;
        for body in stmt.query_map([], |r| r.get::<_, String>(0))? {
            for src in sources(&body?) {
                keep.insert(digest(src.as_bytes()));
            }
        }
        for (path, _) in files {
            if path
                .file_name()
                .and_then(|s| s.to_str())
                .is_some_and(|s| !keep.contains(s))
            {
                fs::remove_file(path)?;
            }
        }
        Ok(())
    }
    pub fn collect_assets(&self) -> Result<()> {
        let keep = self.assets()?;
        for (file, _) in self.store()?.files("assets")? {
            if !keep.contains(file.file_name().unwrap().to_str().unwrap()) {
                fs::remove_file(file)?;
            }
        }
        Ok(())
    }
    pub(super) fn copy_assets(&self, source: &Path) -> Result<()> {
        let target = self.store()?;
        let source = Store(source.to_owned());
        for key in self.assets()? {
            let data = source.read(&key)?;
            if target.save(&data)? != key || target.read(&key)? != data {
                return Err(Error::Incomplete);
            }
        }
        Ok(())
    }
    pub fn verify_assets(&self) -> Result<()> {
        let store = self.store()?;
        for key in self.assets()? {
            store.read(&key)?;
        }
        Ok(())
    }
    /// A complete backup is an independent, directly openable library folder.
    pub fn complete_backup(&self, root: &Path) -> Result<()> {
        let parent = root.parent().ok_or(Error::Folder)?;
        check_path(parent)?;
        if root.try_exists()? {
            return Err(Error::Exists);
        }
        let tmp = tempfile::Builder::new()
            .prefix(".backup-")
            .tempdir_in(parent)?;
        let library = tmp.path().join("library");
        fs::create_dir(&library)?;
        self.backup(&library.join("feedlearn.db"))?;
        let copy = Self::open_selected(tmp.path())?;
        copy.copy_assets(&self.store()?.0)?;
        copy.verify_profile()?;
        drop(copy);
        fs::rename(tmp.path(), root)?;
        let _ = tmp.keep();
        Ok(())
    }
}

#[derive(Clone)]
pub struct Store(pub PathBuf);
fn valid(key: &str) -> bool {
    key.len() == 64 && key.bytes().all(|b| b.is_ascii_hexdigit())
}
impl Store {
    fn path(&self, folder: &str, key: &str, create: bool) -> Result<PathBuf> {
        if !valid(key) {
            return Err(Error::Incomplete);
        }
        check_path(&self.0)?;
        let dir = self.0.join(folder);
        if create && !dir.try_exists()? {
            fs::create_dir(&dir)?;
        }
        check_path(&dir)?;
        let path = dir.join(key);
        if path.try_exists()? {
            check_path(&path)?;
        }
        Ok(path)
    }
    fn write(&self, folder: &str, key: &str, bytes: &[u8]) -> Result<()> {
        let limit = if folder == "assets" && bytes.starts_with(b"%PDF-") {
            PDF_LIMIT
        } else {
            pictures::MAX_BYTES
        };
        if bytes.is_empty() || bytes.len() > limit {
            return Err(Error::InvalidFile);
        }
        let file = self.path(folder, key, true)?;
        let mut temp = tempfile::NamedTempFile::new_in(file.parent().unwrap())?;
        temp.write_all(bytes)?;
        temp.as_file().sync_all()?;
        temp.persist(file).map_err(|e| e.error)?;
        Ok(())
    }
    pub fn publish(&self, temp: &Self, key: &str) -> Result<()> {
        if self.read(key).is_ok() {
            return Ok(());
        }
        temp.read(key)?;
        let source = temp.path("assets", key, false)?;
        let path = self.path("assets", key, true)?;
        fs::rename(source, path)?;
        Ok(())
    }
    pub fn save(&self, bytes: &[u8]) -> Result<String> {
        let key = digest(bytes);
        if self.read(&key).is_err() {
            self.write("assets", &key, bytes)?;
        }
        Ok(key)
    }
    pub fn read(&self, key: &str) -> Result<Vec<u8>> {
        let bytes = read_file(&self.path("assets", key, false)?, PDF_LIMIT)?;
        if (bytes.len() > pictures::MAX_BYTES && !bytes.starts_with(b"%PDF-"))
            || digest(&bytes) != key
        {
            return Err(Error::Incomplete);
        }
        Ok(bytes)
    }
    pub fn cache(&self, src: &str, bytes: &[u8], limit: u64) -> Result<()> {
        if bytes.len() as u64 > limit {
            return Ok(());
        }
        self.write("cache", &digest(src.as_bytes()), bytes)?;
        self.trim(limit)
    }
    pub fn cached(&self, src: &str) -> Option<Vec<u8>> {
        let path = self.path("cache", &digest(src.as_bytes()), false).ok()?;
        let data = read_file(&path, pictures::MAX_BYTES).ok()?;
        if let Ok(f) = fs::File::options().write(true).open(&path) {
            let _ = f.set_modified(std::time::SystemTime::now());
        }
        Some(data)
    }
    /// Inspect without renewing the eviction time. Only temporary files are reachable here.
    pub fn inspect_cache(&self, src: &str) -> Option<Vec<u8>> {
        let path = self.path("cache", &digest(src.as_bytes()), false).ok()?;
        read_file(&path, pictures::MAX_BYTES).ok()
    }
    pub fn forget_cache(&self, src: &str) -> Result<()> {
        let path = self.path("cache", &digest(src.as_bytes()), false)?;
        fs::remove_file(path)?;
        Ok(())
    }
    pub fn has_cache(&self, src: &str) -> bool {
        self.path("cache", &digest(src.as_bytes()), false)
            .is_ok_and(|p| p.is_file())
    }
    fn files(&self, folder: &str) -> Result<Vec<(PathBuf, fs::Metadata)>> {
        let dir = self.0.join(folder);
        let mut files = vec![];
        if dir.try_exists()? {
            check_path(&dir)?;
            for file in fs::read_dir(dir)? {
                let file = file?;
                if file.file_type()?.is_file() && file.file_name().to_str().is_some_and(valid) {
                    check_path(&file.path())?;
                    files.push((file.path(), file.metadata()?));
                }
            }
        }
        Ok(files)
    }
    pub fn usage(&self) -> Result<[u64; 2]> {
        let size = |d| -> Result<u64> { Ok(self.files(d)?.iter().map(|(_, m)| m.len()).sum()) };
        Ok([size("assets")?, size("cache")?])
    }
    pub fn trim(&self, limit: u64) -> Result<()> {
        if limit == u64::MAX {
            return Ok(());
        }
        let mut files = self.files("cache")?;
        let mut used: u64 = files.iter().map(|(_, m)| m.len()).sum();
        if used > limit {
            files.sort_by_key(|(_, m)| m.modified().ok());
            for (path, meta) in files {
                if used <= limit {
                    break;
                }
                fs::remove_file(path)?;
                used -= meta.len();
            }
        }
        Ok(())
    }
}
fn read_file(path: &Path, limit: usize) -> Result<Vec<u8>> {
    let mut bytes = Vec::new();
    fs::File::open(path)?
        .take(limit as u64 + 1)
        .read_to_end(&mut bytes)?;
    if bytes.is_empty() || bytes.len() > limit {
        return Err(Error::Incomplete);
    }
    Ok(bytes)
}
