//! Manual Windows integration check. No user-supplied URLs or profile data.
#[cfg(windows)]
#[path = "../src/web.rs"]
mod web;

fn main() {
    #[cfg(windows)]
    if std::env::args().nth(1).as_deref() == Some("--open-example") {
        let accepted = web::launch("https://example.org/".into()).expect("Windows URL activation");
        println!("Windows accepted web link: {accepted}");
        assert!(accepted);
    }
}
