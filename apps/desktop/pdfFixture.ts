// ASCII fixture with byte-accurate xref offsets. No external files or user data.
export function samplePdf(pages: string[], titles = ["Introduction", "Practice"], parent = "") {
  const kids = pages.map((_, i) => (4 + i * 2) + " 0 R").join(" ");
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Count " + pages.length + " /Kids [" + kids + "] >>",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
  ];
  const picture = pages.some(p => p.includes("/Fig Do"));
  const resource = picture ? "/XObject << /Fig " + (4+2*pages.length) + " 0 R >> " : "";
  pages.forEach((body, i) => {
    objects.push("<< /Type /Page /Parent 2 0 R /MediaBox [0 0 600 800] " +
      "/Resources << " + resource + "/Font << /F 3 0 R /M << /Type /Font /Subtype /Type1 /BaseFont /Courier >> >> >> /Contents " + (5 + 2 * i) + " 0 R >>");
    objects.push("<< /Length " + body.length + " >>\nstream\n" + body + "\nendstream");
  });
  if (picture) objects.push("<< /Type /XObject /Subtype /Image /Width 1 /Height 1 /ColorSpace /DeviceRGB /BitsPerComponent 8 /Length 3 >>\nstream\nRGB\nendstream");
  if (pages.length > 1) {
    const root = objects.length + 1;
    objects[0] = "<< /Type /Catalog /Pages 2 0 R /Outlines " + root + " 0 R >>";
    if (parent) {
      objects.push("<< /Type /Outlines /First " + (root + 1) + " 0 R /Last " + (root + 1) + " 0 R /Count 3 >>");
    }
    const group = root + (parent ? 1 : 0);
    const head = parent ? "/Parent " + root + " 0 R /Title (" + parent + ")" : "/Type /Outlines";
    objects.push("<< " + head + " /First " + (group + 1) + " 0 R /Last " + (group + 2) + " 0 R /Count 2 >>");
    objects.push("<< /Title (" + titles[0] + ") /Parent " + group + " 0 R /Next " + (group + 2) + " 0 R /Dest [4 0 R /Fit] >>");
    objects.push("<< /Title (" + titles[1] + ") /Parent " + group + " 0 R /Prev " + (group + 1) +
      " 0 R /A << /S /GoTo /D [" + (4 + (pages.length - 1) * 2) + " 0 R /Fit] >> >>");
  }
  let pdf = "%PDF-1.4\n";
  let table = "xref\n0 " + (objects.length + 1) + "\n0000000000 65535 f \n";
  objects.forEach((value, i) => {
    table += String(pdf.length).padStart(10, "0") + " 00000 n \n";
    pdf += (i + 1) + " 0 obj\n" + value + "\nendobj\n";
  });
  return new TextEncoder().encode(pdf + table + "trailer\n<< /Size " + (objects.length + 1) +
    " /Root 1 0 R >>\nstartxref\n" + pdf.length + "\n%%EOF\n");
}
