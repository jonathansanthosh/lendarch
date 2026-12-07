"""Synthetic paystubs, W-2s and IRS transcripts for the extended test suite.

The layout is deliberately different from the official tier2_docs (other
fonts, other label wording, a sidebar box) so the extended suite also tests
that docintel reads forms by their labels, not by one fixed template.

Every page carries a diagonal "SAMPLE - SYNTHETIC DATA" watermark. These are
fictional test documents and must never be used as real records.
"""

from __future__ import annotations

from reportlab.lib import colors
from reportlab.lib.pagesizes import letter
from reportlab.pdfgen import canvas

W, H = letter


def _money(v: float) -> str:
    return f"${v:,.2f}"


def _watermark(c: canvas.Canvas) -> None:
    c.saveState()
    c.setFillColor(colors.Color(0.82, 0.82, 0.82))
    c.setFont("Helvetica-Bold", 46)
    c.translate(W / 2, H / 2)
    c.rotate(35)
    c.drawCentredString(0, 0, "SAMPLE - SYNTHETIC DATA")
    c.restoreState()


def _footer(c: canvas.Canvas) -> None:
    c.setFont("Helvetica-Oblique", 7)
    c.setFillColor(colors.grey)
    c.drawString(40, 30, "Synthetic test document generated for the LendArch student project. Fictional people and companies. Not a real record.")
    c.setFillColor(colors.black)


def paystub(path: str, *, employer: str, ein: str, employee: str, ssn4: str, pay_date: str, period: tuple[str, str],
            frequency: str, base: float, base_ytd: float, overtime: float = 0.0, overtime_ytd: float = 0.0,
            bonus: float = 0.0, bonus_ytd: float = 0.0, net: float | None = None) -> dict:
    gross = round(base + overtime + bonus, 2)
    fed, state, fica = round(gross * 0.12, 2), round(gross * 0.04, 2), round(gross * 0.0765, 2)
    if net is None:
        net = round(gross - fed - state - fica, 2)
    else:  # balance the deductions so gross - deductions = the deposited net
        fed = round(gross - net - state - fica, 2)
    c = canvas.Canvas(path, pagesize=letter)
    _watermark(c)
    c.setFillColor(colors.HexColor("#1f3a5f"))
    c.rect(0, H - 70, W, 70, fill=1, stroke=0)
    c.setFillColor(colors.white)
    c.setFont("Times-Bold", 18)
    c.drawString(40, H - 42, employer)
    c.setFont("Times-Roman", 10)
    c.drawString(40, H - 58, "Payroll Department  |  Pay Statement")
    c.setFillColor(colors.black)
    c.setFont("Times-Roman", 10)
    y = H - 100
    c.drawString(40, y, f"Employee Name: {employee}")
    c.drawString(330, y, f"Employee SSN: XXX-XX-{ssn4}")
    y -= 16
    c.drawString(40, y, f"Pay Date: {pay_date}")
    c.drawString(330, y, f"Employer EIN: {ein}")
    y -= 16
    c.drawString(40, y, f"Pay Period: {period[0]} to {period[1]}")
    c.drawString(330, y, f"Pay Frequency: {frequency}")
    y -= 34
    c.setFont("Times-Bold", 10)
    c.drawString(40, y, "Earnings Type")
    c.drawRightString(330, y, "This Period")
    c.drawRightString(470, y, "Year to Date")
    c.line(40, y - 4, 480, y - 4)
    c.setFont("Times-Roman", 10)
    rows = [("Regular Salary", base, base_ytd), ("Overtime", overtime, overtime_ytd), ("Bonus", bonus, bonus_ytd)]
    for label, cur, ytd in rows:
        y -= 18
        c.drawString(40, y, label)
        c.drawRightString(330, y, _money(cur))
        c.drawRightString(470, y, _money(ytd))
    y -= 22
    c.setFont("Times-Bold", 10)
    c.drawString(40, y, "Gross Earnings")
    c.drawRightString(330, y, _money(gross))
    c.drawRightString(470, y, _money(base_ytd + overtime_ytd + bonus_ytd))
    y -= 34
    c.drawString(40, y, "Taxes and Deductions")
    c.setFont("Times-Roman", 10)
    for label, v in (("Federal Withholding", fed), ("State Withholding", state), ("Social Security and Medicare", fica)):
        y -= 18
        c.drawString(40, y, label)
        c.drawRightString(330, y, "-" + _money(v))
    y -= 30
    c.setFont("Times-Bold", 12)
    c.drawString(40, y, "Net Pay - Direct Deposit")
    c.drawRightString(470, y, _money(net))
    _footer(c)
    c.save()
    return {"gross": gross, "net": net}


def w2(path: str, *, year: int, ein: str, employer: str, employee: str, ssn4: str, wages: float, box14: str = "") -> None:
    c = canvas.Canvas(path, pagesize=letter)
    _watermark(c)
    c.setFont("Helvetica-Bold", 14)
    c.drawString(40, H - 50, f"Form W-2 Wage and Tax Statement {year}")
    c.setFont("Helvetica", 8)
    c.drawString(40, H - 64, f"Copy B - To Be Filed With Employee's Federal Tax Return. Tax Year {year}")
    boxes = [
        ("b Employer identification number (EIN)", ein, "1 Wages, tips, other compensation", _money(wages)),
        ("c Employer's name, address, and ZIP code", employer, "2 Federal income tax withheld", _money(wages * 0.13)),
        ("a Employee's social security number", f"XXX-XX-{ssn4}", "3 Social security wages", _money(wages)),
        ("e Employee's full name", employee, "5 Medicare wages and tips", _money(wages)),
    ]
    y = H - 100
    for l_label, l_val, r_label, r_val in boxes:
        c.rect(38, y - 30, 262, 42, stroke=1, fill=0)
        c.rect(304, y - 30, 262, 42, stroke=1, fill=0)
        c.setFont("Helvetica", 7)
        c.drawString(42, y + 2, l_label)
        c.drawString(308, y + 2, r_label)
        c.setFont("Helvetica", 10)
        c.drawString(42, y - 16, l_val)
        c.drawString(308, y - 16, r_val)
        y -= 52
    if box14:
        c.setFont("Helvetica", 9)
        c.drawString(42, y - 6, f"Box 14 Other: {box14}")
    _footer(c)
    c.save()


def transcript(path: str, *, year: int, taxpayer: str, ssn4: str, wages: float, schedule_c: float) -> None:
    c = canvas.Canvas(path, pagesize=letter)
    _watermark(c)
    c.setFont("Courier-Bold", 11)
    c.drawString(40, H - 50, "Internal Revenue Service - Tax Return Transcript - Form 1040")
    c.setFont("Courier", 9)
    c.drawString(40, H - 66, f"Request Date: 2026-12-01   Tax Period Ending: Dec. 31, {year}")
    c.drawString(40, H - 92, f"Taxpayer Name: {taxpayer.upper()}")
    c.drawString(40, H - 106, f"SSN: XXX-XX-{ssn4}   Filing Status: Single")
    total = wages + schedule_c
    rows = [("Wages, salaries, tips, etc. (Line 1):", wages),
            ("Business income or loss (Schedule C net):", schedule_c),
            ("Total income:", total),
            ("Adjusted gross income (AGI):", total),
            ("Taxable income:", max(total - 14600, 0))]
    y = H - 140
    for label, v in rows:
        c.drawString(50, y, label)
        c.drawRightString(540, y, _money(v))
        y -= 20
    _footer(c)
    c.save()
