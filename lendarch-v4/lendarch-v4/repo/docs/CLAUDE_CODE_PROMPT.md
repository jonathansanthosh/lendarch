> **Update, Dec 6, 2026:** the Gemini free tier has been removed and must not be used. Every model runs on this computer (Ollama Qwen, then the built-in Qwen2.5-3B), and `lib/llm/redact.ts` was deleted with it. Ignore the Gemini references below.

# Claude Code prompt: LendArch desk UX and language models

Paste everything below the line into Claude Code, opened in the repository root.

---

You are working on LendArch, a mortgage income verification desk for a UTD class project (sponsor: LendArch; demo on Dec 7, 2026). Read these first, in this order, before changing anything:

1. `README.txt` and `docs/BUILD_GUIDE.md` (sections 1 to 12)
2. `docs/RULEBOOK_COVERAGE.md` and `config/rule_register.json`
3. `lib/engine.ts` (the decision engine), `lib/llm/` (language models), `components/DecisionReport.tsx`, `components/Shell.tsx`, `app/page.tsx`, `app/globals.css`

Then run the checks below and confirm they all pass before your first edit, so you know the starting point is green.

```
npm install
npx tsc --noEmit -p .
python -m pytest tests -q
npm run suite:all        # 12 official + 24 extended + 6 LendArch-sample cases
npm run test:llm         # 22 language model checks, fake network
```

## Ground rules (do not break these)

- **The engine decides; models never do.** Do not change `lib/engine.ts` outcomes, reason codes or numbers. If a UX change seems to need an engine change, stop and ask me.
- **Free and open source only.** No paid services or paid APIs. The one exception is Gemini's free tier, which is already wired in and is off by default.
- **Borrower data does not leave the computer unless the user turned on "Allow Gemini".** Anything sent to Gemini goes through `pseudonymize()` in `lib/llm/redact.ts`. Never send images or whole documents to Gemini.
- **Every model output is checked by code before it is shown**: figures must be printed on the page (reading) or present in the decision (summaries). Keep `groundingProblem()` and the reading check in `lib/document-model.ts` in the path of anything new.
- **Plain language.** All UI text is for loan officers and borrowers, not engineers. No reason codes, no jargon in the main view, no em dashes, sentence case headings.
- **Keep it working on Windows** (the team runs Windows; Python is found by `resolvePython()` in `lib/docintel.ts`).
- After each phase, run all five checks above. All must pass. Then show me screenshots of the pages you changed (use Playwright: `npx playwright screenshot` or a small script) and wait for my OK before the next phase.

## Phase 1: Navigation and the loan pipeline (home page)

Goal: a loan officer opens the desk and knows in 5 seconds what needs them.

1. Split the sidebar in `components/Shell.tsx` into two groups: **Lending** (Loan pipeline, New loan, Document reader) and **Admin and testing** (Integration demo, Official suite, Cases, Guidelines, Settings, Webhook). Collapse the second group by default. Show the current page clearly.
2. Pipeline (`app/page.tsx`):
   - The four stage counts (Qualified, Needs documents, Needs underwriter review, Declined) become clickable filter tabs, with "Needs underwriter review" first when it is not zero.
   - Add a search box (borrower name or loan ID) and sort by newest, DTI or open items.
   - Clicking anywhere on a row opens the loan. Rows are keyboard reachable (Tab, Enter).
   - Show "decided 5 minutes ago" style times, with the exact time on hover.
   - Loading state: skeleton rows, not a blank table. Empty state: one sentence and the "Load 42 sample loans" button.
   - The demo loader shows a progress bar with "Deciding loan 12 of 42".
3. Acceptance: with 42 demo loans loaded, I can filter to the 3+ review loans, search "Garrison", and open L06 using only the keyboard.

## Phase 2: The decision report (`components/DecisionReport.tsx`)

Goal: the report reads top to bottom as "what happened, what is needed, why".

1. Order: banner, then "What's needed" (borrower requests and underwriter items merged into one checklist with who owns each item), then the three metric cards, then the plain-English summary, then the details.
2. Make the long sections collapsible with sensible defaults: income calculation open; obligations, assets, evidence, audit trail and raw JSON closed. Remember open or closed state per section in `localStorage` (wrap in try/catch).
3. A sticky slim header appears when scrolling: borrower, decision badge, DTI, and the Print button.
4. Each evidence item and each income line gets a "View on page" link that opens `/reader?file=...` at the right page with the box highlighted (the reader already supports `?file=`; add `&page=` and `&box=` if needed).
5. On review loans, the underwriter panel shows "Item 1 of 2" style navigation through the review items, and a short reminder that their decision is recorded beside the system's result and never changes the calculation.
6. Print view: one clean document, no buttons, no collapsed sections hidden (expand everything when printing).
7. Acceptance: open X17 (declining overtime), L06 (pay does not match deposits) and TC12 (hidden debt). Each one answers "what happened, what is needed, why" above the fold on a 1366x768 laptop screen.

## Phase 3: New loan and upload flow

Goal: someone who has never seen the desk can upload a borrower's documents and get a decision.

1. Add **New loan** (a guided page, not the developer Cases page): step 1 borrower and loan basics (name, loan amount, price, purpose, program); step 2 drag-and-drop documents (PDF, JPG, PNG) with a type picker that guesses from the file name; step 3 "Decide" with live progress.
2. While deciding, show each document with a status chip: reading, accepted, held (with the plain reason), and which reader was used (text layer, OCR, Qwen, Gemini). Use the existing live run endpoints (`app/api/live`, `lib/follow-run.ts`). Announce progress with `aria-live="polite"`.
3. Reuse the existing APIs (`/api/uploads`, `/api/underwrite`). Do not add a new engine path.
4. Acceptance: upload the five files for X07 (paystub, two W-2s, two statements) from `samples/extended/` through the new page and get the same decision as `npm run suite:extended` gives for X07.

## Phase 4: Language models, second half

Already built and tested (do not rebuild): `lib/llm/providers.ts` (order: Ollama Qwen, then Gemini free tier, then built-in Qwen2.5-3B), `lib/llm/redact.ts`, `lib/llm/explain.ts`, `/api/loans/explain`, `/api/llm/status`, the summary panel, and the Settings status card. Read `docs/BUILD_GUIDE.md` section 12.

Build on it:

1. **Scans and photos with Qwen3-VL (Ollama only, never Gemini).** When docintel refuses a scan or photo and `LENDARCH_LLM_FALLBACK=1`, render the page (`python -m docintel render FILE --page N --dpi 150`) and send the image to Ollama's `/api/chat` with `images: [base64]`, using the same JSON schemas as `pagePlan()` in `lib/document-model.ts`.
   - Grounding: a scan has no text layer, so check each figure against docintel's OCR words for that page (add an endpoint or CLI flag that returns the OCR text even when the statement failed its self-checks).
   - A figure not found in the OCR text is refused.
   - Even when every figure is found, a vision reading may never produce an automatic approval: the file goes to underwriter review with a new reason code `REVIEW_MODEL_READ_SCAN`, added to `lib/reasons.ts` with plain-English text and a borrower message.
   - Add a test case X25 with a fake Ollama response.
2. **"Ask about this decision".** On the report, a small question box: "Why was the overtime not counted?" The model gets only `decisionFacts()` plus the calculation trace. Its answer must pass `groundingProblem()` and must name the trace step it relied on; otherwise show "I can only answer from this decision" and the closest trace step. Same provider order and same Gemini rules. Keep history in component state only.
3. **Model badges everywhere a model touched something**: evidence rows read by a model, the summary panel, and the audit trail. A person must always see when text came from a model and which one.
4. **Settings**: add a "Test now" button per provider that sends one tiny prompt with no borrower data and shows the time taken or the error in plain words.
5. Extend `scripts/test-llm.ts`. Cover vision grounding refusal, the Q&A refusal and the "Test now" endpoint. Use a fake network only; the tests must pass with no Ollama and no key.

## Phase 5: Polish and accessibility

- One set of design tokens in `app/globals.css` (colors, spacing, radius, font sizes). Badges and buttons use them everywhere.
- WCAG AA contrast, visible focus rings, labels on every input, `prefers-reduced-motion` respected.
- Pages usable at 1366x768 and on a tablet (1024 wide). The sidebar collapses to a menu below 900 px.
- Numbers: money always `$1,234.56`, DTI always one style (`35.88%`), dates in one format.
- No console errors or React warnings on any page (check with Playwright's console listener).

## When you finish

- Update `README.txt`, `docs/BUILD_GUIDE.md` (new section 13: UX changes, with before and after screenshots saved in `docs/screenshots/`) and `docs/DEMO_SCRIPT.md` (the demo now starts on the pipeline's review tab and shows the summary panel and "Ask about this decision").
- Run all five checks one last time and paste the summary lines.
- List anything you could not do and why, in plain words.
