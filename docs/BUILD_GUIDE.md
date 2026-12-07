# LendArch income verification: how it is built and why

This guide explains the whole system from zero. Every decision has a reason and a worked example from our own files. If you read it top to bottom you should be able to explain any part of the system to the sponsor, change it safely, and answer "why did you do it that way?"

Contents

1. What the system does, in one page
2. What changed in this rebuild
3. The architecture
4. One document from start to finish
5. Each part in depth
6. How we measured it, and the results
7. How it compares with what exists today
8. How to run everything
9. Limits and next steps
10. Update: rulebook rules, extended tests, lender dashboard
11. Glossary

---

## 1. What the system does, in one page

A lender hands LendArch a loan package. The package holds loan terms (loan amount, monthly payment, target investor and product) and the borrower's evidence. Some evidence arrives as structured JSON from a data vendor (Plaid, The Work Number, IRS transcripts). We call that Tier 1. The rest arrives as files the borrower uploaded: bank statements, paystubs, W-2s, tax transcripts, sometimes a phone photo. We call that Tier 2.

The system answers one question: given whatever evidence arrived, is this borrower's income verified, how much qualifying income is there, and does the loan fit the investor's rules? It returns one of three outcomes:

| Outcome | Meaning | Example |
|---|---|---|
| `QUALIFIED` | Income, debts and assets check out under the product's rules | TC01, Plaid feed, DTI 27.57% |
| `INCOMPLETE_REQUEST_DOCS` | We cannot decide yet. The worksheet lists exactly what to send | TC09, July statement missing |
| `REJECTED` | The rules fail, or a document contradicts itself | TC08, ending balance inflated by $40,000 |

Two ideas run through everything:

- **Code decides; models only read.** A program reads the pages and proposes figures. Plain code (no AI) does every calculation and every rule check. An AI model never chooses a number that ends up in the DTI.
- **Never guess.** When the reader is not sure, the file goes back with a specific request. A correct "send a clearer copy" is a success. A confident wrong income is the worst possible failure.

---

## 2. What changed in this rebuild

The repository already had a solid decision engine (`lib/engine.ts`) and the 12 official test packages. What it did not have was a reliable way to read Tier 2 pages.

**Before.** Every uploaded page was sent to a local language model (Qwen2.5-3B). The model was asked to copy every figure into JSON. Code then threw away any figure that was not printed on the page. That design was careful, but it had real problems:

- The first run downloaded a 2.1 GB model, and every page needed a model pass on the CPU.
- The text was pulled out of the PDF without positions, so the model could not see which column a number sat in (debit or credit, amount or balance).
- The statement-specific reading path only switched on when dates looked like `2026-10-05` and a page had 20 rows or fewer. Our new sample banks print `09/01` or `SEP 08` and have up to 57 rows, so they fell outside it.
- Scanned PDFs (pictures with no text layer) had no OCR path at all.

**After.** A new Python package, `docintel/`, reads every Tier 2 page with deterministic code first:

| | Before | After |
|---|---|---|
| How a page is read | LLM copies figures | Code reads words with positions; OCR for scans |
| Model download | 2.1 GB on first run | None needed (LLM kept as an opt-in fallback) |
| Statement layouts handled | One (Holloway style) | Every layout in our samples: separate debit/credit columns, signed amounts, trailing minus, multi-account, check grids, daily balance grids |
| Scanned PDFs | Not read | Read with Tesseract OCR, with safety checks |
| Word files (.docx) | Not accepted | Laid out as a PDF, then read like any text-layer PDF, with the same self-checks (section 13) |
| iPhone photos (.heic, .heif) and TIFF | Not accepted | Read like any photo, upright, through the same photo gate (section 13) |
| One PDF holding several documents | Read as one document | Each document found and read on its own; unsure pages go to a person (section 13) |
| Zip files | Not accepted | Unpacked safely; each file read for what it is (section 13) |
| Where each figure came from | Not recorded | Page number and box for every row |
| Self-checks on a statement | One ledger equation | Six (see section 5.7) |
| Official 12-case suite | 12/12 | 12/12, in about 12 seconds on a 2-core machine |
| Digital statements in our tests | Not measured | 43 of 43 read perfectly, including 32 never seen while building |
| Scanned statements | Not read | 0 silent errors in 40; the ones it cannot fully read are sent back |

The engine itself (income rules, DTI, assets, holds) is unchanged except for two improvements that use the new row labels (section 5.10).

---

## 3. The architecture

```
                 Loan package (JSON)  ─────────────────────────────┐
                                                                  │
 Tier 1 feeds (Plaid, Work Number, IRS) ──► engine reads JSON     │
                                                                  ▼
 Tier 2 files (PDF, JPG) ──► docintel (Python) ──► engine (TypeScript, Next.js)
                              │                        │
                              │ 1. load pages          │ 5. accept or refuse each reading
                              │ 2. words ► lines       │ 6. ledger and tamper checks
                              │ 3. what kind of doc?   │ 7. income rules (pay frequency, spikes, seasonal)
                              │ 4. parse + self-check  │ 8. debts, DTI, assets, cash to close
                              ▼                        ▼
                    JSON with provenance        Worksheet: outcome, reason code, full trace
```

Why two languages? The best free tools for reading documents (pdfplumber, Tesseract, OpenCV, scikit-learn) are Python. The engine, the desk and the API already lived in TypeScript and passed all 12 cases. Rewriting a working engine the day before a demo would add risk and no value. So we put the reader in its own service and connected the two with a small bridge (`lib/docintel.ts`). This is also how LendArch describes its own platform: small services behind APIs. Our reader can sit next to their existing engine instead of replacing it.

The bridge can call the reader two ways:

- As a child process: `python3 -m docintel extract file.pdf` (default, nothing extra to run).
- Over HTTP: start `python3 -m docintel serve`, then set `DOCINTEL_URL=http://127.0.0.1:8765`. This is the shape a production deployment would use.

We tested both. The 12 cases pass either way.

### The rule that holds it together: Code, then Model, then Code

The requirements say AI must be wrapped in deterministic code. Here is what that means in practice:

1. **Code first.** Code reads the page and does all the math checks.
2. **Model second, and only where code cannot decide.** The only trained model in the default path labels transaction descriptions (payroll, transfer, Zelle). Even then, a rule list runs first, and the label only proposes a treatment.
3. **Code last.** The engine applies the investor's rules to the figures. The model never touches a dollar amount.

---

## 4. One document from start to finish

Take `tier2_docs/bank_statements/holloway_checking_202610.pdf`, the October statement in TC02.

**Step 1: load the page.** The PDF has a text layer, so pdfplumber gives us every word and its box. Example: the word `+$2,890.00` sits at x 452 to 498, y 206 to 215 on page 1.

**Step 2: words into lines.** Words whose vertical centers are close become one line:
`2026-10-05 ACH DEPOSIT - APEX CLOUD PAYROLL +$2,890.00 $75,040.00`

**Step 3: what kind of document is this?** The page contains "Beginning Balance" (3 points), "Ending Balance" (3), "Statement Period" (2) and so on. It scores highest as a bank statement.

**Step 4: parse.** The header line `DATE DESCRIPTION AMOUNT BALANCE` tells the parser there is one amount column and one balance column. Each row starts with a date and ends with two amounts. `+$2,890.00` carries its own plus sign, so it is a credit. `$75,040.00` is in the balance column.

**Step 5: self-check.** Beginning $72,150.00 plus the seven rows equals $78,180.00, the printed ending balance. Printed credits $7,130.00 equal the sum of credit rows. Each running balance follows from the one before. Integrity: `consistent`.

**Step 6: label the rows.** `ACH DEPOSIT - APEX CLOUD PAYROLL` is payroll. `ZELLE TRANSFER FROM FRIEND` is a person-to-person transfer and is excluded from income. `INTERNAL TRANSFER FROM SAVINGS 8821` is the borrower moving their own money and is excluded.

**Step 7: the engine.** TC02 uses a Non-QM 6-month bank statement program. The engine confirms six contiguous months, averages the payroll deposits ($2,890 twice a month, so $5,780 a month), adds the $410 Toyota payment found in the debits, and computes DTI = ($410 + $2,458.56) / $5,780 = 49.63%. The cap is 43%, so the result is `REJECTED, FAIL_DTI_EXCEEDED`. That is the expected answer.

Each row in the JSON looks like this (trimmed):

```json
{
  "date": "2026-10-05",
  "description": "ACH DEPOSIT - APEX CLOUD PAYROLL",
  "amount": "2890.00",
  "running_balance": "7890.00",
  "provenance": { "page": 1, "box": [50.0, 206.3, 550.0, 214.8] },
  "confidence": 1.0,
  "sign_source": "printed sign",
  "classification": { "category": "payroll", "treatment": "income_candidate", "method": "rule", "reason": "matched 'ACH DEPOSIT -'" },
  "payer_key": "APEX CLOUD"
}
```

(This example row is from the tampered file, which has the same layout.) `provenance` is what lets the desk highlight the exact row on the page when an underwriter clicks it.

---

## 5. Each part in depth

### 5.1 Two ways to read a page (`docintel/pages.py`)

A PDF can be two very different things.

- **Born-digital PDF.** Downloaded from online banking. The file stores each character and its position. Reading it is exact. We use **pdfplumber** (MIT license) because it returns words with coordinates, which we need for columns.
- **Scanned PDF or photo.** Just a picture. We have to recognize the letters. We use **Tesseract** (Apache 2.0), the most widely used free OCR engine, through `pytesseract`.

How the code decides: if a page has fewer than 15 text-layer words, it is treated as a scan. The choice is per page, so a file with one scanned page and one digital page still works.

**The watermark trick.** Our samples carry a diagonal "SPECIMEN - SYNTHETIC DATA" watermark. In the text layer its letters land in the middle of transaction lines. One raw line read: `09/01 POS PURCHASE ... CARD 4649I 51.24`. The stray `I` is from the watermark. Every character in a PDF has a transform matrix `(a, b, c, d, e, f)`. When `b` and `c` are zero the character is not rotated. Real statement text is never rotated, so we keep only characters with `b = c = 0`. One line of code removed all watermark noise on every sample bank.

Every word, from either path, becomes the same `Word` object (text, box, page, confidence). OCR coordinates are converted from pixels to PDF points, so later rules like "within 3 points" mean the same thing for both paths.

### 5.2 OCR, and the experiments that shaped it

OCR settings were chosen by measurement, not by guessing. We ran the 8 provided scanned statements through each option and counted how many true rows were read correctly (row recall):

| Option | Row recall |
|---|---|
| Hard black-and-white threshold, page segmentation mode 6 | 42% |
| Light cleanup (only near-white pixels made white), mode 6 | 75% |
| No cleanup, just straighten the page, mode 6 | 84% |
| No cleanup, 400 dpi instead of 300, mode 6 | 79% |
| **No cleanup, 300 dpi, mode 4** | **96%** |

Two lessons:

1. **More image processing made OCR worse.** A hard threshold breaks thin, blurred digits apart. With it, `SEP 08` was read as `SEP C8` and `7,246.36` as `7,246. 36`. Tesseract does its own binarization internally and does it better.
2. **The page segmentation mode changed recall by 12 points.** Mode 6 tells Tesseract "this is one block of text." Mode 4 tells it "this is a single column of text of variable sizes," which fits a statement's rows better.

**Deskew (straightening).** Scans are often rotated by a degree or two. Rows then drift across lines and break the line grouping. We find the angle with a projection profile: rotate a small copy of the page from -3 to +3 degrees in 0.1 steps, sum the dark pixels in each row, and keep the angle where those sums are most "peaky" (text rows dark, gaps between rows white). Example: `D01_202610_scanned.pdf` is detected at -1.2 degrees and straightened before OCR.

### 5.3 Words into lines (`docintel/layout.py`)

Sort words top to bottom. A word joins the current line if its vertical center is within 55% of the typical word height. "Typical" is the median height on that page, so the rule adapts to 8-point print and to a 2000-pixel photo alike.

Two repairs happen here:

- **Glued tokens.** One PDF writer printed `-$1,100.00Ending Balance` with no space. We split a word when an amount is followed directly by letters.
- **Split numbers (OCR only).** Tesseract sometimes returns `7,246.` and `36` as two words. If two side-by-side words join into a valid amount, we join them.

### 5.4 Money (`docintel/money.py`)

**Decimal, never float.** In floating point, `0.1 + 0.2 = 0.30000000000000004`. A ledger check adds dozens of amounts and compares to the cent. Float error could fail an honest statement or pass a tampered one. Python's `Decimal` stores exact cents.

**Signs come in many forms.** Every one of these appears in our samples or is common in real statements:

| Printed | Value | Sign |
|---|---|---|
| `+$2,890.00` | 2890.00 | credit |
| `-$4,995.83` | 4995.83 | debit |
| `5,655.69-` | 5655.69 | debit (legacy mainframe style) |
| `(1,234.56)` | 1234.56 | debit (accounting style) |
| `$4,112.62` | 4112.62 | not stated; decided later |

**Not every number is money.** `24` (a count of deposits) and `2343` (a check number) have no cents, so they are not amounts. Requiring two decimals removes a whole class of mistakes.

**OCR letter-for-digit swaps.** Tesseract may read `58.02-` as `§8.02-`. We allow a short list of swaps (`§`→5, `O`→0, `l`→1 and a few more), but only when the result is a well-formed amount with at least three real digits. `CO` or `ID` can never become money. Any amount repaired this way gets its confidence cut to 0.5, so the self-checks must confirm it before it can be used.

### 5.5 Dates and the statement period (`docintel/dates.py`)

Rows print dates as `2026-01-03`, `09/01`, or `SEP 08`. Most leave out the year, so the year comes from the statement period. The period itself is printed in at least six formats in our samples, from `09/01/2026 - 09/30/2026` to `PERIOD SEP 08 2026 THROUGH OCT 07 2026` to `STATEMENT PERIODJan 01–31, 2026` (label glued to the date).

Year example: a statement for Dec 16, 2026 to Jan 15, 2027 has a row dated `12/28`. We try 2027, 2026 and 2028 and keep the year that puts the date inside the period: 2026-12-28.

### 5.6 The statement parser (`docintel/statement.py`)

The parser reads the page line by line, the way a person scans a statement.

**Column headers.** A line such as `Date Description Withdrawals Deposits Balance` is a header if it has no amounts, has a word like "date" or "description," and has at least one role word. Each role word is stored with its x-position:

| Header word | Role |
|---|---|
| Withdrawals, Debits, Money Out | debit |
| Deposits, Credits, Money In | credit |
| Amount | amount (sign comes from elsewhere) |
| Balance, Running Balance, Available Balance | balance |

Each amount on a row is matched to the nearest column by its right edge, since numbers are right-aligned. Example from the Northwind layout: `52.04` sits under "Withdrawals," so it is a debit even though it carries no minus sign.

**Rows.** A line that begins with a date and has at least one amount is a transaction. Text between the date and the first amount is the description.

**Wrapped descriptions.** A line with text but no date and no amount, sitting right under a row, continues that row's description. Example: `POS PURCHASE 09/05 STREAMLY *SUBSCRIPTION MILLBROOK OR CARD` followed by a line holding only `4254`.

**Sections change meaning.**

- `Checks Paid` starts a grid of number, date, amount triples, three per line, e.g. `2343 10/12 1,663.91 2347 09/21 418.80 2351 10/01 3,203.06`. Each triple is a debit.
- `Daily Ending Balance` lists date and balance pairs. They are not transactions, so they are skipped.
- `Deposits and Other Credits` or `Electronic Withdrawals and Other Debits` set the default sign for the rows below.
- `PRIMARY SHARE SAVINGS ... Acct` or `SHARE DRAFT CHECKING ... Acct` starts a new sub-account with its own opening and closing balance. The Cedar Ridge credit union statement holds a savings and a checking account in one file. We return both.

**Where each sign comes from, in order of trust:**

1. A sign printed on the number (`-`, `+`, trailing minus, parentheses).
2. The column (Withdrawals or Deposits).
3. The running balance: if the previous balance plus the amount equals this row's balance, it is a credit; if minus, a debit.
4. The section title.
5. Description words (only if nothing above decided; confidence is cut to 0.6 and a note is added).

Every row records which one was used (`sign_source`), so a reviewer can see why a number is positive or negative.

**Printed totals.** A summary block such as `Electronic Debits 18 -73,957.12` and `Checks Paid 12 -30,675.93` is added together, because the bank split debits into two lines. A section subtotal printed later (`Total electronic withdrawals and other debits -73,957.12`) is not added again. We learned that rule from a failing test: counting the subtotal made 8 clean statements look broken.

### 5.7 Self-checks: telling a misread from a fake

After parsing, each account runs these checks:

| Check | Rule |
|---|---|
| `rows_reconcile` | opening + every row = closing |
| `printed_totals_reconcile` | opening + printed credits − printed debits = closing |
| `credits_match_rows`, `debits_match_rows` | printed totals = sum of the rows |
| `running_balance_chain` | each balance = previous balance + this row |
| `last_balance_is_closing` | the last running balance = the printed closing balance |
| `all_amount_lines_parsed` | every line with amounts is a row, a total or a label |
| `row_spacing` | no unexplained gap between rows (a line OCR skipped) |

The results combine into one integrity status. The point is to separate two situations that look alike but need opposite responses:

| Status | What the checks show | What the engine does |
|---|---|---|
| `consistent` | Everything agrees | Use the figures |
| `misread` | Printed totals tie out but the rows do not, or a line was skipped | Ask for a clearer copy. The borrower did nothing wrong |
| `repaired_needs_review` | Rows tie out only after an OCR digit was replaced (5.8) | Ask for a clearer copy |
| `tamper_suspected` | Rows agree with the printed totals, but neither agrees with the closing balance | Accept the reading so the ledger check rejects the file with `ERR_LEDGER_MATH_MISMATCH` |

Worked example, TC08 (`tampered_checking_mismatch_202610.pdf`):

- Opening $5,000.00, one payroll credit of $2,890.00, debits of $1,800.00.
- 5,000 + 2,890 − 1,800 = **$6,090.00**. The printed ending balance is **$46,090.00**.
- Printed credits ($2,890) match the credit rows, and printed debits ($1,800) match the debit rows. The last running balance is $6,090.00.
- So the page is internally consistent everywhere except the closing balance, which is $40,000 too high. A bad scan would scatter errors across rows and totals. Here only one printed figure disagrees with everything else, which is what an edited balance looks like. Status: `tamper_suspected`.

We say "suspected," not "fraud." The system reports what the figures show. Calling it fraud is a human decision.

### 5.8 Ledger repair, and the bug that taught us to be careful

On a scan, the running balance can prove a digit was misread. Suppose the previous balance is $6,413.66, this row's balance is $6,296.12, and OCR read the amount as `117.84`. The balances say the amount must be $117.54. We replace it, record both values in a note, and lower the confidence.

The benchmark then caught a dangerous case. On one held-out scan, OCR dropped an entire row (`ATM WITHDRAWAL -40.00`). The next row was `-140.74`. The balance jump was $180.74, which differs from `140.74` by one character. The repair "fixed" 140.74 into 180.74, the statement balanced, and the system reported `consistent`. The amounts were wrong, and nothing flagged it. That is a **silent error**, the worst outcome in underwriting.

We made three changes:

1. A repaired statement can never be `consistent`. It becomes `repaired_needs_review`, and the engine asks for a clearer copy. The repair is still shown, so a reviewer knows exactly which figure to look at.
2. `row_spacing`: rows on a page are evenly spaced, so a gap of about one extra row means a line was skipped.
3. `all_amount_lines_parsed`: any line with amounts that is not a row, total or label is reported, never dropped.

After the fix: 0 silent errors across all 83 test statements.

### 5.9 Holder, account number, institution

- **Account holder.** Either a labeled field (`ACCOUNT HOLDER Jordan Taylor`) or the mailing address block. To find the address block, we look for a street line (`159 RENEE FOREST`) in the left half of the page and walk up to the first line of that block. The bank's own address (`17 GRANITE ROW, REDFIELD, IA 50000`) is skipped because it carries a city, state and ZIP on the same line.
- **Account number.** The first token after "Account" or "Acct" that contains a digit, searched in the top of page 1 only. Searching the whole page once picked `XXXX7730` out of a transfer description.
- **Account type.** checking, savings, money market or brokerage, from the title text. The engine uses this to keep savings and brokerage out of income and inside assets.

### 5.10 Labelling transactions (`docintel/txn_classify.py`)

Each row gets a category and a treatment:

| Category | Treatment | Example description |
|---|---|---|
| payroll | income_candidate | ACH CREDIT ALDER RIDGE MEDICAL GRP PAYROLL PPD ID:9232752368 |
| merchant_settlement | business_revenue | CARD SETTLEMENT BATCH 131677 MID 575918362361 |
| mobile_deposit, wire_in | needs_sourcing | MOBILE DEPOSIT REF 821167342 |
| transfer_in | excluded_internal_transfer | TRANSFER FROM SHARE DRAFT S70 REF #247082 |
| p2p_in | excluded_p2p | P2P TRANSFER FROM ROGER SERRANO CONF# 957551313 |
| interest | asset_income | DIVIDEND DEPOSIT |
| mortgage, auto_loan, credit_card_payment | debt_payment | NORTHSTAR AUTO FINANCE PMT |

**Two layers.**

1. **Rules.** About 30 readable patterns, checked in order. A hit gives a reason, e.g. `matched 'ZELLE'`.
2. **A small trained model** for rows no rule recognizes. TF-IDF on character fragments (2 to 5 letters) plus logistic regression, trained with scikit-learn on 2,735 labeled rows from 72 generated training statements. Character fragments are used because bank descriptions are full of abbreviations and IDs (`PYMT`, `SVCG`, `PPD`), where whole words would miss. The weights are saved as plain JSON, not pickle. Anyone can open the file, and loading it cannot run hidden code.

**A bug this caught.** The rule for utilities first matched any description containing `WATER`. `CLEARWATER SPRINGS` (a town) turned 112 card purchases into utilities. Fix: match whole words (`\bWATER\b`) and check card and ATM patterns before utilities.

**Honest note on accuracy.** Rules plus model score 100% on 1,222 held-out rows. That number is real but easy: the generator uses a limited set of merchants and phrasings. On real statements, expect lower accuracy. Rules are the safety net there, and anything unknown falls to `other_credit` with treatment `needs_review`, never to `payroll`.

**How the engine uses the labels** (`lib/engine.ts`):

- A credit labeled with an `excluded_*` treatment never counts as income, in addition to the configured phrase list. Example: `P2P TRANSFER FROM AMY BROWN` is excluded even though the phrase list only knew `ZELLE`, `VENMO` and `CASH APP`.
- Deposits are grouped by `payer_key`, the description with IDs and numbers removed. `ACH CREDIT ALDER RIDGE MEDICAL GRP PAYROLL PPD ID:9232752368` becomes `ALDER RIDGE MEDICAL GRP`. Before, deposits were grouped by the exact description, so a payroll line with a changing trace number would have split into many one-month groups and been dropped.

### 5.11 Paystubs, W-2s and IRS transcripts (`docintel/forms.py`)

Forms put a label next to or above its value. We find the label, then take the nearest amount to its right on the same line, or directly below it in the same column (W-2 boxes).

- **Paystub:** employer, employee, pay date, frequency, period, base, overtime, bonus, gross, net, EIN, and a `one_time` flag when the stub mentions a one-time, discretionary or spot bonus. Only current-period amounts are taken, never YTD.
- **W-2:** tax year, EIN, employer, employee, box 1 wages, box 14 memo.
- **Transcript:** tax year, wages, Schedule C, AGI, filing status.

All 20 PDF documents in `tier2_docs/` are read completely, and the low-resolution phone photo is correctly refused. The engine's existing income rules then apply: TC05's $7,000 month is cut back to the $4,000 base because the stub labels the extra as one-time, and TC06 counts the NorthPark seasonal W-2 because it appears in both 2024 and 2025.

### 5.12 How the engine decides to trust a reading

`takeDocintel` in `lib/engine.ts` applies one rule. **"Read faithfully" is separate from "valid."**

- A `tamper_suspected` statement is accepted. Every figure on it is printed, so the ledger check runs and rejects the file with the right reason code.
- A `misread`, `repaired_needs_review` or `incomplete` statement is refused. The engine holds the file with `INCOMPLETE_REQUEST_DOCS` and says why: "rows do not reconcile to the printed balances... Figures were not guessed. Send a clearer copy."
- A photo below the image-confidence floor (TC03) is held before any of its figures are used.

The old LLM reader is still in the code (`lib/document-model.ts`). It runs when Settings has “Read pages the reader refused” on (`llm_fallback`, on by default), and only for a page docintel could not read. Even then, the original grounding rule stays: any figure the model returns that is not printed on the page is thrown away.

### 5.13 The Document reader page and the API

- **Desk page `/reader`.** Pick any file in `tier2_docs/`, `samples/` or uploads. You see the page image, every account with its checks, and every row with its label. Click a row and its box lights up on the page. This is the evidence trail an underwriter or investor auditor would ask for.
- **HTTP API.** `python3 -m docintel serve`, then:
  - `POST /v1/extract` with a file returns the full JSON.
  - `GET /v1/classify?description=...&amount=...` labels one row.
  - `GET /health`.
  - FastAPI publishes interactive docs at `/docs`.

---

## 6. How we measured it, and the results

### The data

| Set | What it is | Used for |
|---|---|---|
| `gen_train` | 72 statements made with the provided generator (seed 123): 4 banks × 6 accounts × 3 months | Training the row classifier only |
| `heldout` | 32 statements (seed 999), never looked at while building | The honest test |
| `provided` | The 8 statements in `samples/synthetic_statements`, each as digital and scanned | Development and test |
| `pack` | The 3 statements in `samples/ocr_training_pack` | Test of an unrelated fourth layout family |
| `tier2_docs` | The 21 repo documents behind the 12 official cases | End-to-end suite |

Every statement has an answer key with every row, so scoring is automatic: `python3 bench/benchmark.py ...` (section 8).

A fair warning: we looked at the provided and pack statements while writing the parser. The held-out set is the clean test. It still uses the same four bank templates, so it shows that the reader handles new content, not new layouts.

### What we measure, in plain words

- **Row recall:** of the rows really on the page, how many we read with the right date and amount.
- **Row precision:** of the rows we returned, how many are real.
- **Money-correct statement:** every date, amount, opening and closing balance right.
- **Flagged:** we said "not sure, send a clearer copy."
- **Silent error:** wrong, and we did not flag it. **This is the number that must be zero.**

### Results (`bench/results/summary.md`)

| Set | Statements | Perfect | Row recall | Row precision | Flagged | Silent errors |
|---|---|---|---|---|---|---|
| Held-out, digital | 32 | 32 | 100% | 100% | 0 | **0** |
| Provided, digital | 8 | 8 | 100% | 100% | 0 | **0** |
| Training pack, digital | 3 | 3 | 100% | 100% | 0 | **0** |
| Held-out, scanned | 32 | 5 money-correct | 84% | 89% | 27 | **0** |
| Provided, scanned | 8 | 3 money-correct | 96% | 99% | 5 | **0** |

How to read this:

- **Digital statements, the "wow path": 43 of 43 perfect.** Every row, every balance, every holder name, no false alarms, under 0.1 seconds each.
- **Scanned statements are harder, and the system knows it.** The synthetic scans are deliberately rough: 150 to 200 dpi, skew, noise, speckle, blur, and one fax profile. The reader gets 84 to 96% of rows right, but a statement is only usable when every row is right. So most scans are sent back for a clearer copy, and none slipped through wrong. For a lender that is the correct trade. A request for a better copy costs a day; a wrong income can cost a loan buyback.
- **Official suite:** 12 of 12, about 12 seconds total.

---

## 7. How it compares with what exists today

We have not run any competitor's product, and LendArch already has its own extraction engine. So the claims below are limited to design choices we can show working in this repo.

| Question a lender asks | Our answer, with evidence |
|---|---|
| Can I see where each number came from? | Yes. Every row has page and box; the desk highlights it (5.13) |
| Will it make up a number? | No. Every figure is printed on the page. The only figures ever changed are OCR repairs, and those force a review (5.8) |
| Can it tell a bad scan from a doctored statement? | Yes, by which checks fail (5.7, TC08) |
| What does it cost to run? | Free, open-source tools only. Nothing leaves the lender's machine |
| Can it work with our existing systems? | Yes. It is a separate service with a JSON API, and the engine prefers Tier 1 JSON whenever it is present |

How this relates to the companies named in our research:

- **Ocrolus** is the closest comparison for reading bank statements. It is a paid service.
- **Plaid, Finicity, Argyle and Truv** get data straight from banks and payroll systems when the borrower agrees to link an account. That is our Tier 1. We consume their JSON; we do not compete with them.
- **ICE Encompass and Blend** are origination and borrower-experience platforms. They would sit upstream and send us the package.

Our pitch to LendArch: a free, explainable reading layer for the borrowers who will not link an account, running next to their existing engine.

---

## 8. How to run everything

```bash
# 1. System tools (one time)
#    macOS:  brew install tesseract node python
#    Ubuntu: sudo apt install tesseract-ocr nodejs npm python3-pip

# 2. Python side
pip install -r requirements.txt

# 3. Web side
npm install

# 4. Check it all works
python3 -m pytest tests -q            # 7 tests
npm run suite                          # 12 official cases

# 5. Use it
npm run dev                            # desk at http://localhost:3000, reader at /reader
python3 -m docintel extract samples/synthetic_statements/D01_202610_digital.pdf --pretty
python3 -m docintel serve              # HTTP API on :8765, docs at /docs

# 6. Measure it
python3 samples/generator/generate_statements.py --out /tmp/heldout --accounts 4 --months 2 --seed 999
python3 bench/benchmark.py --set heldout=/tmp/heldout --set provided=samples/synthetic_statements \
        --pack pack=samples/ocr_training_pack --out bench/results

# 7. Retrain the row classifier
python3 samples/generator/generate_statements.py --out /tmp/train --accounts 6 --months 3 --seed 123
python3 -m docintel train /tmp/train
```

Environment variables:

| Variable | Default | Effect |
|---|---|---|
| `LENDARCH_PYTHON` | `python3` | Which Python the engine calls |
| `DOCINTEL_URL` | unset | Call the reader over HTTP instead of a child process |
| `llm_fallback` | `true` | Settings switch “Read pages the reader refused.” Off holds a page docintel refused without asking a model. |
| `DOCINTEL_OCR_CLEAN` | `none` | OCR cleanup experiment: `none`, `soft`, `hard` |
| `DOCINTEL_PSM`, `DOCINTEL_OCR_DPI` | `4`, `300` | Tesseract settings used in the experiments |

Note: `npm run build` downloads two Google Fonts. On a machine without internet, use `npm run dev`.

---

## 9. Limits and next steps

What it does not do yet:

1. **Rough scans are mostly sent back.** Next step: try a second OCR engine (PaddleOCR or docTR, both free) on low-confidence lines only, and accept a line when the two engines agree and the ledger agrees.
2. **Four statement templates.** Real banks have thousands of layouts. The parser has no bank-specific code, which is why the separate training-pack layout worked first time. Still, each new layout should be added to the benchmark before it is trusted. The training pack lists public datasets to add (FileDone CC0 sample, Synthesized CC BY 4.0 set, Hugging Face table datasets).
3. **Self-employed income** from business statements (expense factor, 12 or 24 months) is labeled (`merchant_settlement`) but not yet calculated by the engine. The engine supports Schedule C from transcripts.
4. **Large-deposit sourcing.** Deposits labeled `needs_sourcing` (mobile deposits, wires) should be compared against Fannie Mae's large-deposit rule and listed for the underwriter.
5. **No password-protected PDFs, check images, or handwriting.**
6. **Production concerns** we have designed for but not built: a job queue, encryption at rest, retention and deletion rules, and access control around the evidence.

Team tasks this suggests:

- **Data and QA:** add 3 or 4 new public layouts to `bench/`, and keep the silent-error count at zero.
- **Domain and rules:** write the large-deposit and self-employed bank-statement rules with Selling Guide references.
- **Product and presentation:** demo the reader page next to TC02 and TC08.

---

## 10. Update (Dec 6): rulebook rules, 16 more test cases, and the lender dashboard

### 10.1 Rules taken from the team rulebook

`docs/RULEBOOK_COVERAGE.md` lists every rulebook rule with its status, the code that applies it and the test that proves it. The new rules, in short:

| Rule | What the system now does | Example |
|---|---|---|
| Overtime, bonus and commission need 12+ months of history (Fannie Mae B3-3.3-02) | Reads the paystub's year-to-date column and any W-2 box 14 breakout. Counts variable pay only with 12+ months, averaged over that history | X08: $600/period overtime with 11 months YTD is not counted. X09: 11 months YTD + 2025 W-2 box 14 ($7,800) = 23 months, so $673.91/month is counted |
| Paystub age is measured from the application date (B3-3.2-01) | New optional `package_metadata.application_date` | X10: stub dated Oct 16, application Dec 1 = 46 days, held |
| Paystub must show year-to-date earnings | Held if the latest stub has no YTD column | Unit test |
| Self-employed: two years of Schedule C | Paystub and W-2 rules are skipped for self-employed borrowers; tax years are checked instead | X13 averaged, X15 held for the missing year |
| Declining self-employment income is not averaged | New outcome: underwriter review | X14: $96,000 to $72,000 |
| Paystub and W-2 from different employers | Underwriter review | X11 |
| Missing proof is not a rejection | No provable income and missing documents gives "needs documents", not "declined" | X16 |
| Plain-language borrower messages (rulebook 7.1) | Every hold produces a sentence the lender can send | "We could not read A01_202607_scanned.pdf clearly..." |

Two things changed under the hood:

- **Only loan payments count as hidden debts.** The engine used to treat any repeated debit (a subscription, an insurance premium) as a possible undisclosed debt. It now uses the row labels: only mortgage, auto, student-loan and card payments can be debts.
- **Payer grouping ignores OCR digit noise.** On one scan, OCR read `ID:870722` as `1D:870722`. The old payer key kept the stray "D", split one employer into two, and dropped a month of payroll without any warning. The key now drops any token containing a digit, and a new continuity check sends the file to review if the main payer is missing from any month.

### 10.2 The extended test suite (16 cases)

The official 12 cases only use one bank layout and one paystub style. The extended suite tests what a lender will actually send:

- 6-month statements from three different bank layouts (separate debit/credit columns; a credit union with savings and checking in one statement; a legacy mainframe layout with trailing minus signs).
- A scan that OCR cannot verify (held) next to a scan that reads cleanly (accepted, same answer as the digital file).
- Synthetic paystubs, W-2s and IRS transcripts in a different visual style from the official ones, so form reading is not tuned to one template.

```bash
python3 samples/generator/generate_statements.py --out samples/extended/statements --accounts 1 --months 6 --seed 4242 --housing rent
python3 samples/extended/build_cases.py      # writes loan_packages_extended/ and ground_truth/extended_outcomes.json
npm run suite:extended                        # 16 cases
npm run suite:all                             # 12 official + 24 extended + 6 LendArch samples
```

The generator was extended to make up to 12 months and to give the borrower rent instead of an existing mortgage. With the old settings it still produces the same transactions and balances as the provided samples; we checked.

Result: 12 of 12 official, 24 of 24 extended and 6 of 6 LendArch-sample cases pass.

### 10.3 What a lender sees

The JSON is still there for other systems, but people now use three screens:

1. **Loan pipeline** (the home page). Counts by stage (qualified, needs documents, needs underwriter review, declined), and a table of every decided loan with borrower, program, income, DTI against the limit and open items. **Load 42 sample loans** decides the 6 LendArch-sample, 12 official and 24 extended packages so the pipeline is populated for a demo.
2. **Decision report** (click any loan). A colored banner with the decision in plain English; for a DTI decline it also says how much income, or how much lower a payment, would fit. Three key numbers with bars against their limits. "What to ask the borrower" with a copy button. "For the underwriter" with review items. Income table with Counted / Not counted / Needs review and the rule behind each line. Obligations, assets, every document reviewed with its read method and check results, and an "Open" link to see the page. The full audit trail and the raw JSON fold away at the bottom. "Print or save as PDF" gives a clean one-document copy for the loan file.
3. **Document reader.** Opened from any report, it shows the page with the clicked row highlighted.

The same report appears after running a case from **Cases** or the **Official suite** page.

### 10.4 Four decisions, and where a person comes in

The sponsor's `outcome` field keeps its three values (QUALIFIED, INCOMPLETE_REQUEST_DOCS, REJECTED) so existing systems do not break. Every worksheet now also carries `decision` with four values: APPROVE, DECLINE, NEEDS_DOCUMENTS, NEEDS_REVIEW, plus `requires_human_review`.

NEEDS_REVIEW is used only where the published rules require a person's written analysis (rulebook table 13): falling self-employment income, a paystub employer missing from the W-2s, paystub net pay that matches no deposit, and a payroll gap in the statement window. Everything else is still decided automatically, which keeps the sponsor's "zero human in the loop" requirement for every other file.

On a NEEDS_REVIEW report the underwriter records a decision (approve, approve without the flagged income, request documents, decline) with a required reason. It is saved in `data/reviews/`, beside the system's worksheet, which is never edited. The pipeline shows both: the system's flag and the person's decision.

---

## 12. Language models: Qwen on your computer

Models are helpers. They never decide a loan and never calculate a number. They do two jobs:

1. **Read a page the code could not** (only when Settings `llm_fallback` is on, which it is by default). Every figure the model returns must be printed on the page, or the reading is refused and the next model is tried.
2. **Write the plain-English summary** on each decision report, plus a message for the borrower. Code checks that every number and date in it appears in the decision, and that a file that was not approved is never called approved. If the model fails the check, a fixed template written from the same decision is used.

Order (Settings, Language models): `ollama` (Qwen3-VL on your computer), then `local` (the built-in Qwen2.5-3B, page reading only). Both run on your computer. **No cloud model is used, so borrower data never leaves the machine.**

An earlier version could fall back to Gemini's free tier in the cloud. It was removed on Dec 6, 2026 at the team's request, together with the pseudonymizing code that only existed for it (`lib/llm/redact.ts`). An older `config/runtime_settings.json` that still lists `gemini`, `gemini_model` or `allow_cloud_models` still loads; those entries are ignored.

### Qwen through Ollama (free, open source, nothing leaves your computer)

Windows:
```
winget install Ollama.Ollama
ollama pull qwen3-vl:8b        # about 6 GB; on 8 GB of RAM use qwen3-vl:4b and change Settings
```
Ollama runs in the background on http://127.0.0.1:11434. The Settings page shows "Ready" when the model is downloaded.

### Test it

`npm run test:llm` runs its checks with a fake network: the grounding check, that an invented number is thrown away and never shown, the template when Ollama is not running, that an old `gemini` setting is ignored, and that every request goes to this computer and none to Google.

| Variable | Meaning |
|---|---|
| `LENDARCH_LLM_CHAIN=ollama,local` | Override the order (unknown names are ignored) |
| `OLLAMA_HOST`, `LENDARCH_OLLAMA_MODEL` | Override the Ollama address and model name |

## 13. More ways to send documents

Borrowers send what they have: a Word file a bookkeeper typed, a photo from an iPhone, one PDF with every
document in it, or a zip. All of these are read by docintel, the same deterministic Python reader, with the
same self-checks. **No language model reads any of them.** A model is never needed to turn a file into
pages: the file formats are documented, and plain code can open them exactly. Keeping models out keeps the
rule simple to audit: every figure comes from a printed word with a page and a box.

| File | How it is read | What can be held, and the message |
|---|---|---|
| PDF with a text layer | pdfplumber words and positions | A statement that fails its self-checks: ask for a better copy |
| Scanned PDF | Tesseract OCR at 300 dpi with deskew | Same, plus OCR amounts below the confidence floor |
| JPEG, PNG, TIFF, HEIC photo | Upright (EXIF rotation kept), then OCR | Below the photo gate's floor: ask for a sharper photo |
| Word (.docx) | Converted to a PDF, then the text-layer path | Old .doc: "This is an older Word format (.doc). Please save it as .docx or PDF and upload it again." |
| One PDF with several documents | Split by page, each part read on its own | Pages that cannot be identified: "Pages 7 to 8 of packet.pdf could not be identified. Please check them or upload them separately." |
| Zip | Unpacked in Python, each file read for what it is | Unsafe, nested, password-protected, oversized or unsupported entries, by name |

Files are recognized by content as well as by name. A HEIC photo renamed `.jpg` is still read as HEIC
(bytes 4 to 8 are `ftyp` and the brand at bytes 8 to 12 is `heic`, `heix`, `heif` or `mif1`), and a Word
file is recognized by its `word/document.xml` entry before any zip handling, so a `.docx` is never unpacked
as a bundle (`docintel/formats.py`).

### 13.1 Why Word goes through a PDF

A Word file has words but no page layout docintel can use: no positions, no columns. The statement parser
finds the Withdrawals, Deposits and Balance columns from where words sit on the page, and every self-check
depends on reading those columns correctly. So `docintel/docx_to_pdf.py` lays the Word file out again as
a plain PDF and the normal text-layer path reads it. Nothing is special-cased: the six statement
self-checks, the paystub and W-2 parsers and the page-and-box provenance all apply unchanged.

The layout follows the document: paragraphs and tables in the order they appear (walking
`document.element.body`, not "all paragraphs, then all tables"), one line per paragraph, one line per
table row with each cell at a fixed x position and money right-aligned, header and footer text on every
page (account numbers and periods often live there), and each embedded picture alone on its own page so it
is OCR'd like a scan. The PDF is cached as `data/converted/<sha256>.pdf`, and the Document reader shows
those same pages, so "View on page" lands on the right line.

### 13.2 How a combined PDF is split, and why unsure pages go to a person

`docintel/split.py` classifies each page with the same keyword scores used for whole files, then groups
pages. A new document starts when the type changes; for a statement when the account or period changes or
"Page 1 of N" appears; for a paystub when the pay date changes; for a W-2 when the year, EIN or employee
changes; for a transcript when the year changes. A blank, cover, "continued" or fine-print page has no
strong type and joins the document before it. A W-2 PDF that prints copies B, C and 2 is one document and
only one copy is read ("3 copies of the same W-2; one used"), so wages are never counted twice.

Each part is read with the normal extraction (its pages are also saved as their own PDF under
`data/converted/` for the audit trail) and every page and box in its result points at the page in the
original file. The engine uses each part like a separate upload (`DOC-03.1`, `DOC-03.2`), the evidence
rows say "pages 3 to 5 of packet.pdf, paystub", and the run log says "packet.pdf holds 6 documents: 1
paystub, 2 W-2s, 3 bank statements." On a scanned packet the confidence floor applies per page, so a
blurry page holds only the document it belongs to.

When a page's type is a close call (the winning type leads by less than the `TYPE_CONF_FLOOR` margin),
the code does not guess. Those pages are held for a person and nothing on them is read into income. A
wrong guess would be worse than a question: a paystub page read as a statement could add a deposit that
is not there. We checked the splitter on all 120 files the 42 test packages use: every one stays a single
document, so no existing decision changes.

### 13.3 Zip safety limits

Zips are unpacked in Python with the built-in `zipfile` (`docintel/bundle.py`), never with a Node
library. The limits:

- **Zip slip:** an entry with `..`, an absolute path or a drive letter is refused, and folders are
  flattened into safe names, so nothing is written outside the upload folder.
- **Size:** at most 50 files and 200 MB unpacked (Settings, Bounds: `zip_max_files`,
  `zip_max_uncompressed_mb`).
- **Zip bombs:** an entry that expands more than 100 times is refused, and no entry may write more bytes
  than its header says.
- **Nested zips** are held: "A zip inside the zip was not opened. Please upload the files directly."
- **Passwords:** "This zip is password protected. Please send the files without a password."
- **Junk** (`__MACOSX/`, `.DS_Store`, `Thumbs.db`, `desktop.ini`, hidden files) is skipped silently.
- **Other types** are held by name: "budget.xlsx is not a supported document type."

Each file keeps where it came from: evidence rows show "statement_sept.pdf (from documents.zip)", and the
original zip is kept next to the unpacked files. The label someone picked for the zip is shown but never
used for reading; each file's type comes from its own words.

### 13.4 Photos: HEIC and TIFF

iPhone photos open through `pillow-heif` (registered once in `docintel/pages.py`; without the package a
HEIC file is held with "HEIC photos need the pillow-heif package: pip install pillow-heif"). The EXIF
rotation is kept, because phones often store photos sideways. The photo gate in `lib/image-confidence.ts`
measures JPEG and PNG, so a HEIC or TIFF photo is first turned into an upright JPEG (quality 92) by
`python -m docintel to-jpeg` and that JPEG is scored. A blurry HEIC photo is held exactly like a blurry
JPEG. Note that the gate's bytes-per-pixel floor applies to that converted JPEG: a very clean, flat image
compresses well and can score low on detail, which holds it for a person rather than guessing.

New commands: `python -m docintel split FILE` (only the page groups), `python -m docintel unzip ZIP OUTDIR`,
`python -m docintel to-jpeg FILE`, and `extract FILE --pages 3-5` (one kept document of a combined PDF).

## 14. Seasonal, hourly and check-paid income

These three used to be treated like a steady salary. The published cases do not print hours, a current seasonal year-to-date, or a check cadence, so their answers stay the same. The new paths run when that evidence is actually on the page.

Sam, seasonal. A warehouse job is the base. A water park paid $6,000 in 2024 and $8,000 in 2025. The two-year average is $7,000 a year, $583.33 a month, and that is what is counted. A 2026 year-to-date of $2,000 by October is the lower of $583.33 and ($6,000 + $8,000 + $2,000) / (24 + months elapsed), so $470.59. No 2025 W-2 means the job is not counted. Bank statements that only cover May to October, on a product whose seasonal window is 12 months, ask for the rest of the year. The shipped bank-statement product keeps a 6-month window, because requiring 12 would turn a finished 6-month decision into a document request. A landscaper paid April to October who sends only May to October cannot be seen as seasonal from those months alone. Marking the application SEASONAL, and setting the seasonal window to 12, is what catches that file.

Maria, hourly. $20 an hour, 55 to 80 hours, latest stub 80 hours. The old formula uses that one stub: $3,466.67 a month. With year-to-date $30,333 over 10 months and a 2025 box 5 of $35,000, the average is $2,969.68. Last year was $2,916.67 a month and this year is $3,033.30, so the trend is up and the average is used. One stub with no hours still uses the old formula.

The same Maria paid by check. Four mobile deposits of about $1,400 every 14 days confirm the paystub on a standard loan. On a bank-statement loan those deposits are listed and sent to an underwriter. They are not added unless Guidelines turns on "Count recurring check deposits." Cash deposits are never income.

## 11. Glossary

- **Tier 1 / Tier 2:** data pulled straight from a provider (JSON) vs files the borrower uploaded.
- **Text layer:** the real characters stored inside a born-digital PDF.
- **OCR:** optical character recognition. Turning a picture of text into text.
- **dpi:** dots per inch. Image resolution. OCR works best around 300.
- **Deskew:** rotating a scanned page so its lines are level.
- **Provenance:** where a figure came from (file, page, box).
- **Reconcile:** show that the numbers add up (opening + rows = closing).
- **Running balance:** the balance printed after each row.
- **DTI:** debt-to-income ratio: (monthly debts + new housing payment) ÷ gross monthly income.
- **PITI:** principal, interest, taxes, insurance. The full monthly housing payment.
- **Non-QM:** loans outside the standard qualified-mortgage rules, such as bank-statement programs.
- **TF-IDF:** a way to turn text into numbers that weights rare, telling fragments above common ones.
- **Logistic regression:** a simple, explainable classifier that learns one weight per text fragment per category.
- **Silent error:** a wrong answer that was not flagged. The metric that must stay at zero.
