import { Text, View } from "nsh";
import { palette } from "../../Ui";
import type { createReader } from "../../reader";

type Run = { kind: "title" | "heading" | "code" | "body"; text: string };

// Treat PDF contents as inert text, including literal links and HTML.
function lines(text: string) {
  const runs: Run[] = [];
  for (const line of text.split("\n")) {
    const heading = /^(#{1,2}) (.+) \1$/.exec(line);
    const kind = line.startsWith("    ") ? "code" : heading ? heading[1] === "#" ? "title" : "heading" : "body";
    const content = heading ? heading[2] : kind === "code" ? line.slice(4) : line;
    const last = runs[runs.length - 1];
    if (last && last.kind === kind && (kind === "body" || kind === "code")) last.text += "\n" + content;
    else runs.push({ kind, text: content });
  }
  return runs;
}

export function PdfText(p: { r: ReturnType<typeof createReader>; compact: () => boolean }) {
  const type = (code = false) => p.r.appearance.type(p.compact(), code);
  return (
    <View style={{ gap: 12 }}>
      {lines(p.r.body()).map(run => run.kind === "code" ? (
        <View style={{ padding: 14, borderRadius: 8, backgroundColor: palette().control }}>
          <Text style={{ ...type(true), userSelect: "text", color: palette().accent, fontFamily: "Consolas" }}>{run.text}</Text>
        </View>
      ) : run.kind === "body" ? (
        <Text style={{ ...type(), userSelect: "text", color: palette().ink }}>{run.text}</Text>
      ) : (
        <Text style={{ fontSize: type().fontSize + (run.kind === "title" ? 9 : 4),
          fontWeight: "700", userSelect: "text", marginTop: 6, color: palette().ink }}>{run.text}</Text>
      ))}
    </View>
  );
}
