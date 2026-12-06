# LendArch — what was built

LendArch is a Next.js (React) underwriting desk. It reads a loan package, applies the investor guideline stored for `target_investor:product_code`, and returns one worksheet. The same engine serves the official suite and `POST /api/webhook/pos`. Cases is where a package is loaded or composed. The form edits the loan id, submission time, terms, PITI lines, every applicant, the credit report, every tradeline, and the feeds. Tier 1 feeds and Tier 2 documents sit on the Feeds tab. Saving needs at least one primary borrower. A credit report can list no tradelines. Running, and the run log, stay on the official suite. The webhook screen posts one selected package at a time, either an official case or a saved one.

Run it from this directory:

```bash
npm install
npm run dev
```

Open the desk at `http://localhost:3000`. The official suite page lists the 12 cases and waits. Press Run on one case, or Run all 12. The run log fills while the case is still going: the package first, then each engine step, then the model’s thinking as the page is being read. A finished row shows the expected decision beside the actual decision, whether they match, and the time of that run. JSON opens those two worksheets side by side, and each side scrolls on its own. `npm run suite` runs the 12 official packages without the browser and exits non-zero if a worksheet disagrees with `ground_truth/expected_outcomes.json`.

## Decision order

1. The package must match `schemas/loan_package.schema.json`. The guideline key must exist.
2. Every Tier 2 page is read by the pinned local document model (`document_model_uri`, default Qwen2.5-3B-Instruct Q4). The weights download into `models/` on whatever machine runs this directory. Decoding is greedy (temperature 0), so the same page text produces the same reading on that machine. The model copies printed figures into the statement, paystub, W-2, or transcript fields and writes a short explanation. A figure that is not printed on the page is discarded. A photo below the critical-field confidence floor is still shown to the model, and its explanation is kept in the trace, but its figures are not used and DTI is not calculated.
3. A statement whose beginning balance plus credits minus debits misses the ending balance by more than the ledger tolerance is rejected. A paystub net that matches no payroll deposit in the same package, within the paystub tolerance, is a second flag.
4. A product with no paystub requirement and no W-2 requirement (the Non-QM 6-month program) must have that many contiguous months on the deposit account. A hole in the middle is a gap hold. A short but unbroken suffix is an insufficient-history hold. Income is not guessed from the months that did arrive.
5. Income comes from a Tier 1 payroll or Work Number feed when one is present, otherwise from paystubs, otherwise from clustered payroll deposits. One-time or unstable bonus and overtime are removed. A second employer is added only when that employer appears in at least `seasonal_income_min_years` distinct tax years. Joint-return wages that are not on a borrowing applicant's W-2 are not added.
6. Monthly debts are the tradelines of `PRIMARY_BORROWER` and `CO_BORROWER`. A `NON_BORROWING_SPOUSE` tradeline is listed and excluded. A bank debit with the same payee and amount in at least `recurring_debt_min_months` distinct months, and not already on that borrower's report, is added.
7. DTI is `(those debts + proposed PITI) / qualifying income`, rounded with half-up to the configured decimal places, then compared with `max_dti_percent`. A DTI failure is returned before a document-condition hold, so a loan that cannot qualify is rejected rather than paused.
8. Cash to close is purchase price minus loan amount, plus estimated closing costs when that setting is on. Liquid balances are the latest ending balance, or the Tier 1 current balance, for account subtypes on the liquid list and not on the excluded list, owned by a borrowing applicant. A shortfall rejects the package after DTI has passed.

## Output worksheet

Every run returns the object defined by `schemas/underwriting_worksheet.schema.json`. The outcome is `QUALIFIED`, `INCOMPLETE_REQUEST_DOCS`, or `REJECTED`. The reason code, income components, asset lines, excluded tradelines, discovered debts, missing-document list, and calculation trace are always present. Dollar amounts use `currency_decimal_places`. The DTI comparison uses the rounded percentage.

## Settings and guidelines

`config/runtime_settings.json` holds the desk-wide rules (OCR floor, the Tier 2 document model, tolerances, pay-frequency factors, deposit exclusions, debt recurrence, Tier 1 document relief, liquid account types, rounding, file bounds, webhook secret). `config/investor_guidelines.json` holds one record per product. Both are validated on read and on save. The settings screen and the guideline screen edit those files. Reset on the settings screen restores `lib/defaults.ts`.

Changing a threshold changes the next decision. Examples that the official suite depends on: the OCR floor fails the Des Moines credit-union photo; two seasonal years include NorthPark on TC06 and exclude the single-year Galleria W-2 on TC10; a Tier 1 payroll feed satisfies the two-year W-2 gate, which is why TC01 qualifies with one digital W-2; two months of the same Toyota debit, missing from the credit report, are added on TC12.

## Official-suite correction

TC01 qualifying income is **$11,200.00** a month from Claire Bennett's monthly Plaid payroll. Checking $34,500 plus brokerage $98,000 is $132,500. DTI is 27.57%. The earlier $12,400.01 figure belonged to an illustrative payroll example, and it does not produce 27.57% on this loan.

TC02 is **rejected**. The six checking statements show twelve $2,890 payroll deposits. After the internal transfer and the Zelle credit are removed, qualifying income is **$5,780.00** a month. Assets are $145,395 and cover $88,500 cash to close. Debts of $410 plus PITI of $2,458.56 produce **49.63%** DTI, over the Non-QM cap of 43%. The earlier qualified result and the $6,261.67 figure treated a net deposit as gross biweekly pay (`2890 × 26 / 12`) and still would not have cleared 43%. `ground_truth/expected_outcomes.json`, the traceability matrix, and `README.txt` now match the statements.

## Image confidence

A JPEG or PNG is scored from its shorter side divided by `minimum_image_short_side_px` (default 1,000) and from its bytes per pixel divided by `ocr_min_bytes_per_pixel` (default 0.08). When Tesseract.js returns a non-zero mean confidence, that score can only lower the result. The critical-field floor (default 0.90) is compared with the combined score. The Des Moines photo is 360×476 pixels and about 0.03 bytes per pixel, so it is sent back for a clearer copy and DTI is not calculated. The document model still reads the recovered text, and that reading is in the run log, but the figures are not passed to income or DTI. A PDF with a text layer keeps that text. A PDF with none is rendered to a JPEG and scored the same way. A `.docx` is read as document text, and a HEIC or TIFF is converted to JPEG before the photo gate.

## Tier 2 document model

Uploaded statements, paystubs, W-2s, and tax transcripts are not matched against a fixed label list. `lib/document-model.ts` sends the page text to Qwen2.5-3B-Instruct (Q4_K_M), pinned as `hf:Qwen/Qwen2.5-3B-Instruct-GGUF:Q4_K_M`. llama.cpp runs it on the GPU when this machine has one, and on the CPU otherwise. The first run downloads about 2.1 GB into `models/`, which is not committed. Output is constrained to the extraction JSON. `thinking` is copied into the calculation trace as “Model thinking” lines, followed by “Model decision” with the fields that were kept or the reason the page was refused. The engine then does the ledger check, the paystub-to-deposit check, deposit clustering, seasonal history, and DTI. A tampered total is copied as printed, so the ledger check still rejects it.

## Where files live

| Path | Role |
|---|---|
| `app/` | React desk: suite, cases, guidelines, settings, webhook |
| `app/api/webhook/pos` | POS/LOS intake |
| `lib/engine.ts` | Decision pipeline |
| `lib/document-model.ts` | Local model that reads Tier 2 pages |
| `models/` | Downloaded model weights (created on first read, not in git) |
| `schemas/` | JSON Schema for every stored or accepted document |
| `docs/schemas/` | Plain-language field notes for those schemas |
| `config/runtime_settings.json` | Desk-wide settings |
| `config/investor_guidelines.json` | Product rules |
| `data/custom_cases/` | Cases saved from the desk |
| `data/uploads/` | Files uploaded onto a case |
| `data/runs/` | Worksheets |
| `data/webhook_receipts/` | Webhook receipts |
