# Synthetic bank statements for OCR training

Everything in this pack is synthetic: the banks, account holders, merchants, employers, loan servicers and account numbers are all invented. Every page carries a "SPECIMEN - SYNTHETIC DATA" watermark and a disclaimer in the footer. Phone numbers use the 555 range and web addresses use the reserved `.example` domain.

## What's included

There are 8 statements: 4 fictional institutions, each with 2 consecutive months on the same account. The closing balance of the first month carries over as the opening balance of the second.

| ID | Institution | Layout challenge |
|---|---|---|
| A01_* | Northwind Federal Savings | Personal checking. Separate Withdrawals and Deposits columns, a running balance, descriptions that wrap onto two lines, shaded summary box, zebra-striped rows, overdraft fee edge case |
| B01_* | Cedar Ridge Community Credit Union | Two sub-accounts (savings and checking), each with its own running balance. Single signed (+/-) amount column, year-to-date box, monospaced address block |
| C01_* | Harborline Bank | Business checking split into sections. Checks Paid grid three columns across, with asterisks marking breaks in the check-number sequence. Daily Ending Balance grid, no per-row balance, statement cycle doesn't follow the calendar month |
| D01_* | Pinecrest Trust Company | Legacy mainframe style: all monospaced, no ruling lines, "SEP 08" dates, trailing-minus negatives (`162.01-`), dotted-leader summary |

## Files for each statement

- `*_digital.pdf`: vector PDF with a text layer, like a statement downloaded from online banking.
- `*_scanned.pdf`: image-only PDF with no text layer. It's rendered at 150 or 200 dpi with a random skew of up to ±1.4°, Gaussian noise, speckle, a shadow along the left edge, blur and JPEG compression. One A statement uses a binarised "fax" profile.
- `*_truth.json`: structured labels. These cover the header, account holder, masked account number, period, opening and closing balance, credit and debit totals, and every transaction (date, description, amount, direction, category, section, running balance, check number).
- `*_words_digital.json`: word-level boxes in PDF points, with the origin at top-left. Each word has its font and size, and a `watermark` flag so you can drop watermark tokens.
- `*_words_scanned.json`: the same words mapped onto the scanned page image, in pixels. Each word has an axis-aligned `bbox` and a rotated `quad`. Each page records its `dpi`, `skew_degrees` and `profile`.
- `manifest.json`: an index of all statements.

## Making more

```
pip install reportlab faker pymupdf pillow numpy img2pdf
python3 generate_statements.py --out OUTDIR --accounts 25 --months 3 --seed 123
python3 validate.py OUTDIR
```

`validate.py` checks four things for every statement:
- Opening balance plus transactions equals the closing balance.
- Every running balance is correct.
- Each month's opening balance matches the previous month's closing balance.
- Every labelled description and amount appears in the PDF text layer, and the word counts in the digital and scanned box files match.

## Known limits

- There are four templates. A model trained only on these will overfit, so mix them with public datasets and, before production, with real statements that have been redacted under your data-governance rules.
- There are no check images, logos as raster images, handwriting, stamps, multi-column page splits, or password-protected PDFs.
- Transactions follow simple rules. The data is meant for learning layouts and extracting fields, not for modelling cash-flow behaviour or detecting fraud.
