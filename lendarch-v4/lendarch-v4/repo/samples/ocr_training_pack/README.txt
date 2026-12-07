BANK STATEMENT OCR TRAINING PACK
=================================

CONTENTS
- PDFs/: three original synthetic bank statement PDFs created specifically for this pack.
- Ground_Truth/: field-level JSON for each PDF and a consolidated transaction CSV.
- References/: public datasets and sample-document sources for further acquisition.

IMPORTANT
The included PDFs are synthetic examples generated for this pack. All institutions, people,
account identifiers, addresses and transactions are fictional. They are for OCR/Document AI
testing only and must never be represented as actual bank records.

PUBLIC RESOURCES REFERENCED
1. FileDone sample bank statement (CC0 public-domain dedication; 2 pages, 32 transactions):
   https://filedone.ai/sample-files/sample-bank-statement-pdf
2. Synthesized sample bank statement (CC BY 4.0; clean/scanned/fax PDF variants and JSON ground truth):
   https://www.synthesized.io/sample-bank-statement
3. RasterLift sample output (synthetic PDF, CSV and XLSX with deliberate OCR review flags):
   https://www.rasterlift.com/sample-output
4. GitHub synthetic statement samples and parser output:
   https://github.com/AyonPal/bank-statement-pdf-parser
5. Hugging Face synthetic bank statement table-detection dataset (MIT; 15,187 image samples;
   table bounding-box annotations; 3.53 GB dataset):
   https://huggingface.co/datasets/Panhapich/bank-statement-detection
6. Hugging Face synthetic bank statement table-structure dataset (MIT; 8,475 images;
   header/body cell annotations):
   https://huggingface.co/datasets/Panhapich/bank-statement-structure-recognition
7. Hugging Face Indian bank statement dataset:
   https://huggingface.co/datasets/dikshak29/Indian-Bank-Statements

LICENSE / COMMERCIAL USE NOTES
- The included synthetic examples were generated for this pack and may be used for testing.
- FileDone states CC0 1.0 for its sample.
- Synthesized states CC BY 4.0; attribution is required.
- Hugging Face detection and structure datasets state MIT licenses on their dataset cards.
- Check each repository's current license and terms before commercial training or redistribution.
- This ZIP does not contain the large Hugging Face datasets or third-party files; it includes
  source links so you can retrieve those directly. Third-party binaries were not bundled here.

SUGGESTED OCR VALIDATION
- Compare extracted header fields with each JSON file.
- Compare every transaction date, description, debit, credit and running balance.
- Validate opening balance + credits - debits = closing balance.
- Test native-text PDF extraction separately from scanned-image OCR.
- Create scan/rotation/low-resolution augmentations from these originals for robustness tests.
