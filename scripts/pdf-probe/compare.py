"""Generate local fixtures and run isolated probes. No user file inputs."""
import json
from pathlib import Path
import statistics
import subprocess
import sys
import tempfile

root = Path(__file__).resolve().parents[2] / ".tools" / "pdf062"
sys.path.insert(0, str(root / "packages"))
from PIL import Image, ImageDraw
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.cidfonts import UnicodeCIDFont
from reportlab.pdfgen.canvas import Canvas

dll = root / "packages/pypdfium2_raw/pdfium.dll"
pdfmetrics.registerFont(UnicodeCIDFont("STSong-Light"))
cases = {}
samples = tempfile.TemporaryDirectory(dir=root, prefix="samples-")
sample_dir = Path(samples.name)


def generate(name, pages, *, locked=False):
    path = sample_dir / (name + ".pdf")
    doc = Canvas(str(path), invariant=1, encrypt="fixture" if locked else None)
    expected, bookmarks = [], []
    for i, lines in enumerate(pages, 1):
        if not lines:
            img = Image.new("RGB", (300, 100), "white")
            ImageDraw.Draw(img).text((50, 50), "Raster only", fill="black")
            doc.drawInlineImage(img, 30, 700)
        if name == "chinese":
            label = f"章节{i}"
            doc.bookmarkPage(str(i))
            doc.addOutlineEntry(label, str(i))
            bookmarks.append(f"{i} {label}")
        for x, y, content in lines:
            doc.setFont("Helvetica" if content.isascii() else "STSong-Light", 12)
            doc.drawString(x, y, content)
        # Ground truth for the two-column sample reads down the left column first.
        reading = sorted(lines, key=lambda row: (row[0], -row[1]))
        expected.append("".join("".join(line.split()) for _, _, line in reading))
        doc.showPage()
    doc.save()
    cases[name] = None if locked else (expected, bookmarks)


generate("chinese", [[(40, 740, "网络协议与知识管理"), (40, 710, "本地阅读保留学习记录")],
                     [(40, 740, "按章节定位原文"), (40, 710, "备份前检查来源")]])
generate("columns", [[(40, 740, "Left1"), (320, 740, "Right1"),
                      (40, 710, "Left2"), (320, 710, "Right2")]])
generate("image", [[]])
generate("mixed", [[(40, 740, "First")], [], [(40, 740, "Last")]])
generate("locked", [[(40, 740, "Protected")]], locked=True)
generate("volume", [[(40, 770 - 18*j, f"Page {i} line {j} reading sample")
                     for j in range(30)] for i in range(100)])
(sample_dir / "damaged.pdf").write_bytes((sample_dir / "chinese.pdf").read_bytes()[:48])
cases["damaged"] = None


def run(engine, name):
    process = subprocess.run([root / (engine + ".exe"), sample_dir / (name + ".pdf"), dll],
                             capture_output=True, timeout=30, check=True)
    rows = process.stdout.decode("utf8").splitlines()
    duration, peak = [int(row.split()[1]) for row in rows[:2]]
    pages = [row[5:] for row in rows if row.startswith("page ")]
    bookmarks = [row[9:] for row in rows if row.startswith("bookmark ")]
    result = None if "rejected" in rows else (pages, bookmarks)
    return duration, peak, result


for engine in ("rust", "pdfium"):
    extra = (root / (engine + ".exe")).stat().st_size - (root / "base.exe").stat().st_size
    if engine == "pdfium":
        extra += dll.stat().st_size
    print(engine, "extra_bytes", extra)
    for name, reference in cases.items():
        runs = [run(engine, name) for _ in range(5)]
        observed = runs[0][2]
        assert all(item[2] == observed for item in runs)
        status = "match" if observed == reference else "mismatch"
        info = {"ms": statistics.median(row[0] for row in runs)/1000,
                "peak_bytes": max(row[1] for row in runs)}
        if observed is not None:
            info.update(pages=len(observed[0]), bookmarks=observed[1][:4])
            if name in ("columns", "chinese", "mixed"):
                info["text"] = [text[:100] for text in observed[0][:3]]
        else:
            info["rejected"] = True
        print(engine, name, status, json.dumps(info))

samples.cleanup()
