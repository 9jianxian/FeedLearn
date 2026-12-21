import { pdfRuns } from "./pdfFlow";
import { Text, View } from "nsh";
import { palette } from "../../Ui";
import type { createReader } from "../../reader";

export function PdfText(p: { r: ReturnType<typeof createReader>; compact: () => boolean; text: () => string }) {
  const type = (code = false) => p.r.appearance.type(p.compact(), code);
  return (
    <View style={{ gap: 12 }}>
      {pdfRuns(p.text(), p.r.readingTitle(), p.r.current()?.trail.includes(" 页 · 章节")).map((run, index) => run.kind === "code" ? (
        <View testID={"pdf-code-" + index} style={{ padding: 14, borderRadius: 8, backgroundColor: palette().control }}>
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
