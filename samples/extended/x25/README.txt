X25: a scanned paystub read by a vision model goes to an underwriter

Not part of npm run suite:all. It runs in npm run test:llm with a fake Ollama answer, so no model
is needed.

X25_scanned_paystub_model_read_review.json  X07's loan with the paystub replaced by the scan below.
X25_paystub_2026-11-27_scanned.pdf          X07's paystub as a 150 dpi scan, with the "Net Pay -
                                            Direct Deposit" label covered by a note. The amount is
                                            still visible. Rebuild with make_x25.py.

What the test proves:
  - without LENDARCH_LLM_FALLBACK=1 the scan is held: docintel cannot find net pay;
  - with it, a vision model's reading is used only when every figure is in the scanned (OCR) words,
    and the loan goes to underwriter review with REVIEW_MODEL_READ_SCAN, never straight to approval;
  - a reading with a figure that is not in the scanned words is refused, and the file stays held.
