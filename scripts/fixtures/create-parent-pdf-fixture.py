"""Create a disposable PDF for the loopback-only parent preview check."""
import sys
from pathlib import Path
from reportlab.pdfgen import canvas
from reportlab.lib.colors import HexColor
from pypdf import PdfReader

destination = Path(sys.argv[1]).resolve()
if destination.name != "fake-parent-feedback.pdf":
    raise SystemExit("Use the named fake PDF fixture only")
destination.parent.mkdir(parents=True, exist_ok=True)
pdf = canvas.Canvas(str(destination), pagesize=(595, 842), invariant=1)
pdf.setTitle("FAKE ONLY - Parent PDF preview check")
pdf.setAuthor("Local verification fixture")
pdf.setFillColor(HexColor("#eff6ff"))
pdf.rect(0, 670, 595, 172, fill=1, stroke=0)
pdf.setFillColor(HexColor("#1d4ed8"))
pdf.setFont("Helvetica-Bold", 14)
pdf.drawString(48, 778, "CODINGSSOK / LOCAL PDF CHECK")
pdf.setFillColor(HexColor("#0f172a"))
pdf.setFont("Helvetica-Bold", 25)
pdf.drawString(48, 730, "Fake feedback document")
pdf.setFont("Helvetica", 13)
for y, line in zip([618, 585, 552, 519], [
    "FAKE DATA ONLY - no real student information.",
    "Lesson: print a greeting and calculate 3 + 2.",
    "Practice: write the program independently.",
    "Next goal: explain the output in your own words.",
]):
    pdf.drawString(48, y, line)
pdf.setStrokeColor(HexColor("#cbd5e1"))
pdf.line(48, 100, 547, 100)
pdf.setFont("Helvetica", 10)
pdf.drawString(48, 76, "Offline fixture. Not a real report. Not uploaded to Notion.")
pdf.drawRightString(547, 76, "1 / 1")
pdf.save()
reader = PdfReader(str(destination))
assert len(reader.pages) == 1
assert "FAKE DATA ONLY" in reader.pages[0].extract_text()
print("PASS: one-page fake PDF generated and text checked")
