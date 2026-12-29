//! Versioned, portable rows. Never execute SQL, open paths or fetch URLs supplied by a package.
use super::{
    Error, Library, Result,
    feeds::{ParseRules, feed_url},
};
use rusqlite::{
    Connection, OptionalExtension,
    backup::{Backup, StepResult},
    params,
};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::{io::Write, path::Path};

pub const LIMIT: usize = 64 * 1024 * 1024;
const FORMAT: &str = "FeedLearn/1";

#[derive(Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
struct Package {
    format: String,
    sha256: [u8; 32],
    data: Data,
}

#[derive(Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
struct Data {
    documents: Vec<Document>,
    cards: Vec<Card>,
    states: Vec<State>,
    roots: Vec<Root>,
    files: Vec<FileSource>,
    subscriptions: Vec<Subscription>,
    articles: Vec<Article>,
    rules: Vec<Rule>,
    current: Option<i32>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pdf: Vec<PdfRule>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    articles_per_ten: Option<u8>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    labels: Vec<Label>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    members: Vec<Member>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    annotations: Vec<Annotation>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    feedback: Vec<Rating>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    reading_days: Vec<Day>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    plans: Vec<Plan>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    reviews: Vec<ReviewDay>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    arrivals: Vec<Arrival>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    dates: Vec<FlagDate>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    layout: Vec<Layout>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    anchor: Vec<Anchor>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    progress: Vec<Progress>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    changes: Vec<ImportChange>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    contexts: Vec<ContextRow>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    snapshots: Vec<SnapshotRow>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    checks: Vec<PassageCheck>,
}

// Column names and SQL are fixed at compile time. Bind values only, never package identifiers.
macro_rules! rows {
    ($name:ident, $table:ident, $($key:ident:$typ:ty),+ $(,)?) => {
        #[derive(Serialize,Deserialize)]
        #[serde(deny_unknown_fields)]
        struct $name { $($key:$typ),+ }
        impl $name {
            fn collect(conn:&Connection) -> Result<Vec<Self>> {
                let columns=[$(stringify!($key)),+].join(",");
                let mut stmt=conn.prepare(&format!("SELECT {columns} FROM {} ORDER BY 1", stringify!($table)))?;
                Ok(stmt.query_map([], |r|Ok(Self { $($key:r.get(stringify!($key))?),+ }))?
                    .collect::<rusqlite::Result<_>>()?)
            }
            fn write(conn:&Connection,rows:&[Self]) -> Result<()> {
                let fields=[$(stringify!($key)),+];
                let mut stmt=conn.prepare(&format!("INSERT INTO {} ({}) VALUES ({})",
                    stringify!($table),fields.join(","),vec!["?";fields.len()].join(",")))?;
                for row in rows { stmt.execute(params![$(row.$key),+])?; }
                Ok(())
            }
        }
    }
}
rows!(PdfRule,pdf_rules,document_id:i32,pages:String,length:u32,sentences:bool);
rows!(Layout,shelf_layout,slot:i32,layout:String);
rows!(FlagDate,flag_dates,card_id:i32,favorite:i64,later:i64);
rows!(ImportChange,import_change,card_id:i64,added:bool);
rows!(Progress,document_progress,document_id:i64,card_id:i64,fingerprint:i32,percent:i32,page:i32,updated:i64);
rows!(Anchor,reading_anchor,slot:i32,card_id:i32,fingerprint:i32,percent:u8,updated:i64);
rows!(SnapshotRow,document_snapshot,document_id:i64,content:Vec<u8>);
rows!(ContextRow,note_context,document_id:i64,content:String,modified:Option<i64>,updated:i64);
rows!(PassageCheck,passage_check,id:i64,card_id:i64,block:String,offset:i64,quote:String,revision:i64);
rows!(Arrival,document_arrival,document_id:i32,arrived:i64);
rows!(Document,document,id:i32,name:String,sample:bool,revision:i32);
rows!(Root,folder_root,id:i32,path:String);
rows!(FileSource,folder_source,document_id:i32,root_id:i32,relative:String,digest:Vec<u8>);
rows!(Subscription,rss_source,document_id:i32,url:String,title:String,enabled:bool);
rows!(Article,rss_item,card_id:i32,source_id:i32,identity:String,link:Option<String>,published:i64,content:Option<String>);
rows!(Rule,rss_rules,source_id:i32,title_field:String,summary_field:String,content_field:String,excerpt_length:u32);
rows!(Card,card,id:i32,document_id:i32,position:i32,title:String,trail:String,body:String,archived:bool);
rows!(State,card_state,card_id:i32,favorite:bool,mastered:bool,dismissed:bool,last_read:Option<i64>,later:bool);

rows!(Label,study_label,id:i64,kind:String,name:String,color:u8);
rows!(Member,study_member,card_id:i64,label_id:i64);
rows!(Annotation,annotation,id:i64,card_id:i64,quote:String,memo:String,anchor:String,start:u32);
rows!(Rating,recall,card_id:i64,rating:u8);
rows!(Day,study_day,card_id:i64,day:String,opens:u32,seconds:u32);
rows!(Plan,review_plan,card_id:i64,due:i64,streak:u8);
rows!(ReviewDay,review_day,card_id:i64,day:String,forgot:u32,familiar:u32,learned:u32);
impl Data {
    fn read(db: &Connection) -> Result<Self> {
        Ok(Self {
            documents: Document::collect(db)?,
            pdf: PdfRule::collect(db)?,
            articles_per_ten: db
                .query_row(
                    "SELECT articles FROM reading_settings WHERE slot=1 AND articles<>3",
                    [],
                    |r| r.get(0),
                )
                .optional()?,
            cards: Card::collect(db)?,
            states: State::collect(db)?,
            labels: Label::collect(db)?,
            members: Member::collect(db)?,
            annotations: Annotation::collect(db)?,
            feedback: Rating::collect(db)?,
            reading_days: Day::collect(db)?,
            plans: Plan::collect(db)?,
            reviews: ReviewDay::collect(db)?,
            arrivals: Arrival::collect(db)?,
            layout: Layout::collect(db)?,
            dates: FlagDate::collect(db)?,
            anchor: Anchor::collect(db)?,
            progress: Progress::collect(db)?,
            changes: ImportChange::collect(db)?,
            contexts: ContextRow::collect(db)?,
            snapshots: SnapshotRow::collect(db)?,
            checks: PassageCheck::collect(db)?,
            roots: Root::collect(db)?,
            files: FileSource::collect(db)?,
            subscriptions: Subscription::collect(db)?,
            articles: Article::collect(db)?,
            rules: Rule::collect(db)?,
            current: db
                .query_row("SELECT card_id FROM resume WHERE slot=1", [], |r| r.get(0))
                .optional()?,
        })
    }

    fn checksum(&self) -> Result<[u8; 32]> {
        Ok(Sha256::digest(serde_json::to_vec(self).map_err(|_| Error::Transfer)?).into())
    }

    fn stage(&self) -> Result<Library> {
        if self.documents.is_empty()
            || self.cards.is_empty()
            || self.cards.len() != self.states.len()
            || self
                .documents
                .iter()
                .any(|d| d.id <= 0 || d.revision <= 0 || d.name.trim().is_empty())
            || self
                .cards
                .iter()
                .any(|c| c.id <= 0 || c.position == i32::MIN)
            || self
                .roots
                .iter()
                .any(|r| r.id <= 0 || !Path::new(&r.path).is_absolute())
            || self.files.iter().any(|f| {
                f.relative.contains(['\\', ':'])
                    || f.relative.split('/').any(|p| matches!(p, "" | "." | ".."))
            })
            || self.articles.iter().any(|a| {
                a.identity.trim().is_empty()
                    || a.link
                        .as_ref()
                        .is_some_and(|s| super::feeds::parse::valid_link(s.clone()).is_none())
            })
        {
            return Err(Error::Transfer);
        }
        for source in &self.subscriptions {
            if feed_url(&source.url)?.as_str() != source.url || source.title.trim().is_empty() {
                return Err(Error::Transfer);
            }
        }
        for rule in &self.rules {
            ParseRules {
                title: rule.title_field.clone(),
                summary: rule.summary_field.clone(),
                content: rule.content_field.clone(),
                length: rule.excerpt_length,
            }
            .validate()?;
        }

        let mut stage = Library::open(":memory:")?;
        let tx = stage.0.transaction()?;
        tx.execute_batch("DELETE FROM card_state; DELETE FROM card; DELETE FROM document;")?;
        Document::write(&tx, &self.documents)?;
        tx.execute("DELETE FROM document_arrival", [])?;
        Arrival::write(&tx, &self.arrivals)?;
        for p in &self.pdf {
            super::pdf::PdfRules {
                pages: p.pages.clone(),
                length: p.length as usize,
                sentences: p.sentences,
            }
            .selection(super::pdf::MAX_PAGES)?;
        }
        PdfRule::write(&tx, &self.pdf)?;
        if let Some(n) = self.articles_per_ten {
            tx.execute("UPDATE reading_settings SET articles=?1 WHERE slot=1", [n])?;
        }
        Root::write(&tx, &self.roots)?;
        FileSource::write(&tx, &self.files)?;
        Subscription::write(&tx, &self.subscriptions)?;
        tx.execute("UPDATE rss_source SET generation=randomblob(16)", [])?;
        Rule::write(&tx, &self.rules)?;
        Card::write(&tx, &self.cards)?;
        State::write(&tx, &self.states)?;
        FlagDate::write(&tx, &self.dates)?;
        Layout::write(&tx, &self.layout)?;
        Anchor::write(&tx, &self.anchor)?;
        Progress::write(&tx, &self.progress)?;
        ImportChange::write(&tx, &self.changes)?;
        if self
            .contexts
            .iter()
            .any(|row| serde_json::from_str::<crate::context::Metadata>(&row.content).is_err())
            || self.checks.iter().any(|m| {
                m.offset < 0
                    || m.offset > i32::MAX as i64
                    || m.revision <= 0
                    || m.quote.trim().is_empty()
                    || m.quote.chars().count() > 4096
                    || m.block.len() > 512
                    || m.quote.contains('\0')
                    || m.block.contains('\0')
            })
        {
            return Err(Error::Transfer);
        }
        ContextRow::write(&tx, &self.contexts)?;
        for row in &self.snapshots {
            super::context::decode_snapshot(&row.content)?;
        }
        SnapshotRow::write(&tx, &self.snapshots)?;
        PassageCheck::write(&tx, &self.checks)?;
        Label::write(&tx, &self.labels)?;
        Member::write(&tx, &self.members)?;
        Annotation::write(&tx, &self.annotations)?;
        Rating::write(&tx, &self.feedback)?;
        Day::write(&tx, &self.reading_days)?;
        Plan::write(&tx, &self.plans)?;
        ReviewDay::write(&tx, &self.reviews)?;
        Article::write(&tx, &self.articles)?;
        if let Some(id) = self.current {
            tx.execute("INSERT INTO resume VALUES(1,?1)", [id])?;
        }
        let invalid:bool=tx.query_row(
            "SELECT EXISTS (SELECT 1 FROM document d LEFT JOIN rss_source s ON d.id=s.document_id
              LEFT JOIN folder_source f ON f.document_id=d.id
              WHERE (s.document_id IS NOT NULL AND (f.document_id IS NOT NULL OR d.sample=1 OR d.name<>'RSS/'||d.id||' · '||s.title))
                 OR (d.sample=1 AND f.document_id IS NOT NULL))
             OR EXISTS (SELECT 1 FROM pdf_rules p JOIN document d ON p.document_id=d.id
                WHERE d.sample OR lower(substr(d.name,-4))<>'.pdf' OR instr(d.name,char(92))>0
                OR (instr(d.name,'/')>0) <> EXISTS(SELECT 1 FROM folder_source f WHERE f.document_id=d.id))
             OR EXISTS (SELECT 1 FROM card c LEFT JOIN rss_source s ON s.document_id=c.document_id
              LEFT JOIN rss_item i ON c.id=i.card_id
              WHERE i.source_id IS NOT s.document_id OR (i.card_id IS NOT NULL AND c.archived=1))
             OR EXISTS (SELECT 1 FROM resume r JOIN card c ON r.card_id=c.id WHERE c.archived=1)",[],|r|r.get(0))?;
        if invalid {
            return Err(Error::Transfer);
        }
        tx.execute_batch("INSERT INTO card_search(card_search,rank) VALUES('integrity-check',1);")?;
        tx.commit()?;
        Ok(stage)
    }
}

#[derive(Serialize)]
pub struct Preview {
    pub documents: usize,
    pub cards: usize,
    pub archived: usize,
    pub subscriptions: usize,
    pub favorites: usize,
    pub current_cards: i64,
}
pub struct ImportPlan {
    stage: Library,
    pub preview: Preview,
}

impl ImportPlan {
    /// Write the already-validated preview into its own, newly allocated profile.
    /// Failure drops the temporary folder. No active connection is replaced.
    pub fn save_copy(&self, parent: &Path) -> Result<std::path::PathBuf> {
        let root = tempfile::Builder::new()
            .prefix("FeedLearn-restored-")
            .tempdir_in(parent)?;
        let directory = root.path().join("library");
        std::fs::create_dir(&directory)?;
        self.stage.backup(&directory.join("feedlearn.db"))?;
        let copy = Library::open_selected(root.path())?;
        if copy.index()?.cards.len() != self.preview.cards - self.preview.archived {
            return Err(Error::Incomplete);
        }
        drop(copy);
        Ok(root.keep())
    }
}

impl Library {
    pub fn export_json(&mut self) -> Result<Vec<u8>> {
        let tx = self.0.transaction()?;
        let data = Data::read(&tx)?;
        tx.commit()?;
        let package = Package {
            format: FORMAT.into(),
            sha256: data.checksum()?,
            data,
        };
        let bytes = serde_json::to_vec(&package).map_err(|_| Error::Transfer)?;
        if bytes.len() > LIMIT {
            return Err(Error::TransferSize);
        }
        Ok(bytes)
    }

    pub fn export_file(&mut self, path: &Path) -> Result<()> {
        let bytes = self.export_json()?;
        let mut file = std::fs::File::create_new(path)?;
        file.write_all(&bytes)?;
        file.sync_all()?;
        Ok(())
    }

    pub fn preview_json(&self, bytes: &[u8]) -> Result<ImportPlan> {
        if bytes.len() > LIMIT {
            return Err(Error::TransferSize);
        }
        let package: Package = serde_json::from_slice(bytes).map_err(|_| Error::Transfer)?;
        let data = package.data;
        if package.format != FORMAT || data.checksum()? != package.sha256 {
            return Err(Error::Transfer);
        }
        let stage = data.stage().map_err(|_| Error::Transfer)?;
        let preview = Preview {
            documents: data.documents.len() - data.subscriptions.len(),
            cards: data.cards.len(),
            archived: data.cards.iter().filter(|c| c.archived).count(),
            favorites: data.states.iter().filter(|s| s.favorite).count(),
            subscriptions: data.subscriptions.len(),
            current_cards: self
                .0
                .query_row("SELECT count(*) FROM card", [], |r| r.get(0))?,
        };
        Ok(ImportPlan { stage, preview })
    }

    pub fn restore_json(&mut self, plan: ImportPlan, backup: &Path) -> Result<()> {
        if !self.assets()?.is_empty() {
            self.complete_backup(&backup.with_extension("complete"))?;
        }
        self.backup(backup)?;
        // One atomic copy from the exact database inspected in the preview.
        // An incomplete step rolls back when the backup handle is dropped.
        let result = Backup::new(&plan.stage.0, &mut self.0)?.step(-1)?;
        if !matches!(result, StepResult::Done) {
            return Err(Error::Stale);
        }
        self.discard_preview();
        Ok(())
    }
}
