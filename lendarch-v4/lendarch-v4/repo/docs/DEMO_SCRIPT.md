# Demo script (about 12 minutes)

## Before the presentation (10 minutes, on the demo laptop)

```bash
npm run suite:all          # 12 official + 24 extended + 6 LendArch-sample cases must all pass
npm run dev                # open http://localhost:3000
```

1. On **Loan pipeline**, press **Load 42 sample loans** and wait until the counter finishes.
2. Open **Integration demo** once, so the page is warm.
3. Keep a second browser tab on **Document reader**.
4. Backup: record the whole flow once with OBS. If the laptop or network fails, play the video.

## The flow

### 1. The problem (1 minute, slides)
Half of borrowers will not link their bank or payroll account. LendArch still receives their PDFs and photos and has to decide. Our system reads those files, checks them, applies the investor rules, and tells the lender what to do next.

### 2. Integration: a lender system sends a real loan (3 minutes)
Open **Integration demo**. Choose **L02 Amber Garrison** (LendArch's credit-union sample statements).

- Left: "This is what Encompass sends us: loan terms, the borrower, and 5 uploaded files. It is the same JSON the webhook takes."
- Press **Send to LendArch**. Middle: "Every line is a real step from the audit trail: it read the paystub from the text layer, accepted the W-2s, checked both statements 6 of 6 and 7 of 7, and set aside the transfer from savings because it is not income."
- Right: "This JSON goes back to the lender's system in under 2 seconds. Qualified, income $7,800, DTI 33% against a 40% limit."
- Press **Open the decision report**.

### 3. The report a person reads (2 minutes)
- Banner: decision in plain English.
- Three numbers with bars: income (stated $7,800, verified $7,800), DTI, cash to close.
- Income table: each line, its status and the Fannie Mae section behind it.
- Evidence: every file, how it was read, how many checks passed. Click **Open** on a statement and click a row: the line lights up on the page.

### 4. The cases that matter (3 minutes, from the pipeline)
- **L04 Chris Curtis, scanned copies.** "Same borrower, but he uploaded scans. OCR missed rows on September. We did not guess. The borrower gets a sentence asking for a clearer copy."
- **L01 Chris Curtis, digital copies.** "Now everything reads. Income $5,980 against a stated $7,500. The refinance replaces his current $2,262.85 mortgage, so DTI is 34%. But his checking ends at $2,631.94, short of $4,500 closing costs, so the answer is no, and the report says by how much."
- **TC08.** "A statement whose ending balance was edited by $40,000. The rows add to $6,090, the page says $46,090. Rejected."
- **X09** (optional). "Overtime counts only with 12+ months of history. Here it has 23, so it is averaged and counted."

### 4b. Human review, only where the rules require it (1 minute)
Click the **Needs underwriter review** count on the pipeline. Open **L06 Amber Garrison**: the paystub says $3,120.40 net, but no deposit matches.
"The system decided everything it could on its own. This one needs a person because Fannie Mae's rules call for reconciling it. The underwriter records a decision and a reason; the system's calculation is kept unchanged next to it, so the audit shows both."
Type a name and reason, choose **Approve**, press **Record decision**. Back on the pipeline the loan shows "Approved by underwriter".

### 5. How it calculates (1 minute)
"No model decides anything. Reading is pdfplumber for digital PDFs and Tesseract for scans. All 332 transaction rows in LendArch's samples were labeled by written rules. Every dollar is arithmetic in code, and every rule cites its Fannie Mae or Freddie Mac section."

### 6. Results and limits (1 minute, slides)
- 42 of 42 loan cases pass. 35 of 35 digital statements read perfectly against their answer keys. 0 silent errors across all 67 digital and scanned statements.
- Limits: rough scans are usually sent back; self-employed exceptions and AIM integration are roadmap.

## Proving it is a real API (if asked)

With `npm run dev` running, in a second terminal:

```bash
curl -X POST http://localhost:3000/api/webhook/pos -H "content-type: application/json" --data @loan_packages_lendarch/L02_amber_garrison_credit_union_qualifies.json
```

The loan then appears at the top of the pipeline. The reader is also its own service: `python -m docintel serve`, then open `http://127.0.0.1:8765/docs`.
