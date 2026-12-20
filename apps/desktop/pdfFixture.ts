// ASCII fixture with byte-accurate xref offsets. No external files or user data.
export function samplePdf(pages: string[]) {
  const kids = pages.map((_, i) => (4 + i * 2) + " 0 R").join(" ");
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Count " + pages.length + " /Kids [" + kids + "] >>",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
  ];
  pages.forEach((body, i) => {
    objects.push("<< /Type /Page /Parent 2 0 R /MediaBox [0 0 600 800] " +
      "/Resources << /Font << /F 3 0 R >> >> /Contents " + (5 + 2 * i) + " 0 R >>");
    objects.push("<< /Length " + body.length + " >>\nstream\n" + body + "\nendstream");
  });
  let pdf = "%PDF-1.4\n";
  let table = "xref\n0 " + (objects.length + 1) + "\n0000000000 65535 f \n";
  objects.forEach((value, i) => {
    table += String(pdf.length).padStart(10, "0") + " 00000 n \n";
    pdf += (i + 1) + " 0 obj\n" + value + "\nendobj\n";
  });
  return new TextEncoder().encode(pdf + table + "trailer\n<< /Size " + (objects.length + 1) +
    " /Root 1 0 R >>\nstartxref\n" + pdf.length + "\n%%EOF\n");
}
