//! Explicit diagnostic for a public sample. Never print the URL or image data.
fn main() -> Result<(), String> {
    let src = std::env::args().nth(1).ok_or("请指定公开的 HTTPS 图片")?;
    let bytes = feedlearn_http::picture(&src)?;
    println!(
        "{} bytes, JPEG={}",
        bytes.len(),
        bytes.starts_with(&[255, 216, 255])
    );
    Ok(())
}
