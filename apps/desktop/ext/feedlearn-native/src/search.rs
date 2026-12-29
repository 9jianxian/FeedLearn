use feedlearn_core::{Library, SearchPage};
use std::sync::mpsc::{self, Receiver, Sender, TryRecvError};

type Answer = Result<SearchPage, String>;

/// A fresh channel per query prevents stale results from replacing newer matches.
pub(super) struct Search {
    pages: Sender<usize>,
    answers: Receiver<Answer>,
    interrupt: Box<dyn Fn() + Send + Sync>,
}

impl Search {
    pub fn start(reader: Library, query: String, scope: String) -> Result<Self, String> {
        let interrupt = Box::new(reader.interrupt_handle());
        let (pages, requests) = mpsc::channel();
        let (send, answers) = mpsc::channel();
        std::thread::Builder::new()
            .name("card-search".into())
            .spawn(move || {
                let hits = match reader.search_in(&query, &scope) {
                    Ok(hits) => hits,
                    Err(error) => {
                        let _ = send.send(Err(error.to_string()));
                        return;
                    }
                };
                for page in std::iter::once(0).chain(requests) {
                    let rows = reader.search_page(&hits, page).map_err(|e| e.to_string());
                    if send.send(rows).is_err() {
                        break;
                    }
                }
            })
            .map_err(|e| e.to_string())?;
        Ok(Self {
            pages,
            answers,
            interrupt,
        })
    }

    pub fn request(&self, page: usize) -> Result<bool, String> {
        self.pages.send(page).map_err(|_| "请重新搜索".to_owned())?;
        Ok(true)
    }

    pub fn poll(&self) -> Result<Option<SearchPage>, String> {
        match self.answers.try_recv() {
            Ok(result) => result.map(Some),
            Err(TryRecvError::Empty) => Ok(None),
            Err(TryRecvError::Disconnected) => Err("搜索意外停止".into()),
        }
    }
}

impl Drop for Search {
    fn drop(&mut self) {
        (self.interrupt)();
    }
}

/// A separate read-only connection keeps literal archive search off the UI
/// thread. Dropping a search disconnects its result and interrupts SQLite.
pub(super) struct Archived {
    result: Receiver<Result<Vec<i64>, String>>,
    interrupt: Box<dyn Fn() + Send + Sync>,
}

impl Archived {
    pub fn start(reader: Library, source: String, text: String) -> Result<Self, String> {
        let interrupt = Box::new(reader.interrupt_handle());
        let (send, result) = mpsc::channel();
        std::thread::Builder::new()
            .name("archive-search".into())
            .spawn(move || {
                let _ = send.send(
                    reader
                        .archive_ids(&source, &text)
                        .map_err(|e| e.to_string()),
                );
            })
            .map_err(|e| e.to_string())?;
        Ok(Self { result, interrupt })
    }

    pub fn poll(&self) -> Result<Option<Vec<i64>>, String> {
        match self.result.try_recv() {
            Ok(v) => v.map(Some),
            Err(TryRecvError::Empty) => Ok(None),
            Err(TryRecvError::Disconnected) => Err("搜索意外停止".into()),
        }
    }
}

impl Drop for Archived {
    fn drop(&mut self) {
        (self.interrupt)();
    }
}
