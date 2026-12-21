//! Bounded, static diagrams. Only generated vector data is sent to the image view.
use serde::Serialize;

#[derive(Serialize)]
pub struct Diagram {
    svg: String,
    width: f32,
    height: f32,
}

pub fn render(code: &str) -> Option<Diagram> {
    if code.len() > 16384
        || code.lines().count() > 240
        || code.matches(';').count() > 240
        || code.matches("->").count() > 300
        || code.lines().any(|l| l.len() > 2048)
    {
        return None;
    }
    let code = code.trim();
    let kind = code
        .lines()
        .map(str::trim)
        .find(|l| !l.is_empty() && !l.starts_with("%%"))?
        .split([' ', '\t', ';'])
        .next()?;
    if !matches!(
        kind,
        "graph"
            | "flowchart"
            | "sequenceDiagram"
            | "classDiagram"
            | "classDiagram-v2"
            | "stateDiagram"
            | "stateDiagram-v2"
            | "erDiagram"
            | "pie"
            | "mindmap"
            | "timeline"
            | "journey"
            | "gitGraph"
            | "gantt"
            | "quadrantChart"
            | "xychart-beta"
            | "requirementDiagram"
            | "sankey-beta"
            | "block-beta"
    ) || code.contains("%%{")
        || code.contains("@{")
        || code.lines().any(|l| l.trim_start().starts_with("click "))
    {
        return None;
    }
    let svg = mermaid_rs_renderer::render(code).ok()?;
    validate(svg)
}

fn validate(svg: String) -> Option<Diagram> {
    if svg.len() > 1024 * 1024 {
        return None;
    }
    let doc = roxmltree::Document::parse(&svg).ok()?;
    let root = doc.root_element();
    if !root.has_tag_name("svg") {
        return None;
    }
    let mut count = 0;
    let unsafe_markup = doc.descendants().filter(|n| n.is_element()).any(|n| {
        count += 1;
        count > 12_000
            || matches!(
                n.tag_name().name(),
                "script" | "image" | "foreignObject" | "a" | "iframe" | "animate" | "set"
            )
            || n.attributes().any(|a| {
                a.name().starts_with("on")
                    || a.name() == "href" && !a.value().starts_with('#')
                    || a.name() == "style"
                        && (a.value().to_ascii_lowercase().contains("url(")
                            || a.value().to_ascii_lowercase().contains("@import"))
            })
            || n.tag_name().name() == "style"
                && n.text().is_some_and(|v| {
                    let v = v.to_ascii_lowercase();
                    v.contains("url(") || v.contains("@import")
                })
    });
    if unsafe_markup {
        return None;
    }
    let mut view = root.attribute("viewBox")?.split_whitespace().skip(2);
    let width: f32 = view.next()?.parse().ok()?;
    let height: f32 = view.next()?.parse().ok()?;
    if !(1.0..=16384.0).contains(&width) || !(1.0..=16384.0).contains(&height) {
        return None;
    }
    Some(Diagram { svg, width, height })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn common_diagrams_are_sized_vectors() {
        for source in [
            "flowchart LR\nA[阅读] --> B{理解} --> C[归档]",
            "sequenceDiagram\nAlice->>Bob: Hello",
            "classDiagram\nAnimal <|-- Dog",
            "pie title Test\n  \"A\" : 2\n  \"B\" : 5",
            "stateDiagram-v2\n[*] --> Ready",
            "erDiagram\nCUSTOMER ||--o{ ORDER : places",
            "mindmap\n root((Learn))\n   Notes\n   Review",
            "timeline\n title History\n 2020 : Start",
            "gantt\n title Plan\n dateFormat YYYY-MM-DD\n section A\n Task :a1, 2020-01-01, 3d",
            "gitGraph\n commit\n branch develop\n commit\n checkout main\n merge develop",
        ] {
            let diagram = render(source).unwrap_or_else(|| panic!("{source}"));
            assert!(diagram.width > 0. && diagram.height > 0.);
            assert!(diagram.svg.contains("<text"));
        }
    }
    #[test]
    fn rejects_external_resources_and_excessive_inputs() {
        assert!(render("flowchart TD\nclick A \"https://example.org\"").is_none());
        assert!(render(&format!("graph TD\n{}", "a-->b;".repeat(300))).is_none());
        assert!(render("unknown chart").is_none());
        assert!(
            validate(r#"<svg viewBox="0 0 40 40"><image href="outside.png"/></svg>"#.to_owned())
                .is_none()
        );
    }
}
