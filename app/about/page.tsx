"use client";

import Link from "next/link";
import { useState } from "react";
import { AboutSchemas } from "@/components/AboutSchemas";

const TABS = [
  { id: "overview", label: "Overview" },
  { id: "start", label: "What starts a run" },
  { id: "path", label: "Decision path" },
  { id: "income", label: "Income" },
  { id: "dti", label: "DTI and cash" },
  { id: "documents", label: "Documents" },
  { id: "technology", label: "Technology" },
  { id: "gaps", label: "Gaps" },
  { id: "schemas", label: "Schemas" },
] as const;

type TabId = (typeof TABS)[number]["id"];

export default function AboutPage() {
  const [tab, setTab] = useState<TabId>("overview");
  return (
    <div className="about">
      <div className="page-head">
        <div>
          <h1>About</h1>
          <p className="lede">
            What this desk is for, how a loan file becomes a worksheet, where a model is allowed to help, what is still open, and the JSON each file has to match.
          </p>
        </div>
      </div>
      <div className="card">
        <div className="subtabs" role="tablist" aria-label="About this desk">
          {TABS.map((item) => (
            <button key={item.id} type="button" role="tab" aria-selected={tab === item.id} className={tab === item.id ? "on" : ""} onClick={() => setTab(item.id)}>
              {item.label}
            </button>
          ))}
        </div>
        {tab === "overview" && <Overview />}
        {tab === "start" && <Start />}
        {tab === "path" && <Path />}
        {tab === "income" && <Income />}
        {tab === "dti" && <Dti onSchemas={() => setTab("schemas")} />}
        {tab === "documents" && <Documents />}
        {tab === "technology" && <Technology />}
        {tab === "gaps" && <Gaps />}
        {tab === "schemas" && <AboutSchemas />}
      </div>
    </div>
  );
}

function Overview() {
  return (
    <>
      <h2>What this desk is for</h2>
      <p>
        LendArch is a mortgage income desk. A lender already has a loan package: the loan terms, the people, a credit report, and the evidence. This desk reads that package and writes one worksheet. The worksheet says the file is qualified, it needs a clearer document or a person, or it is declined, and it shows the income, the debts, and the cash behind that result.
      </p>
      <p>
        The desk is a prototype for checking those rules on known files. The same package, the same guideline, and the same settings produce the same worksheet. It is built so a person can see every step. It is a working underwriting calculator for the rules in this project. A live agency policy still needs a signed review before anyone treats a worksheet as a credit decision.
      </p>
      <div className="grid cols-3">
        <div className="subcard">
          <h3>Qualified</h3>
          <p>The income is supported, the debt-to-income ratio is inside the product’s cap, and the verified cash covers cash to close.</p>
        </div>
        <div className="subcard">
          <h3>Send back or review</h3>
          <p>A page could not be read, a required month or year is missing, or two documents disagree. The file is paused. The reason code names the conflict and which desk owns it.</p>
        </div>
        <div className="subcard">
          <h3>Declined</h3>
          <p>The product is unknown, a statement’s printed total does not match its own math, the ratio is over the cap, or the cash is short.</p>
        </div>
      </div>
      <h3>What a package contains</h3>
      <ul>
        <li>The loan: investor, product, purpose, amount, price, closing costs, and the proposed monthly housing payment (principal, interest, taxes, and insurance).</li>
        <li>The people: a primary borrower, and sometimes a co-borrower or a non-borrowing spouse. Each person can carry a stated income and stated assets from the application. Those typed amounts stay on the file and are left out of the math.</li>
        <li>The credit report the origination system already pulled: bureau, pull date, a representative score, and tradelines. A tradeline is one account, with the creditor, whose debt it is, and the monthly payment.</li>
        <li>The evidence. Tier 1 is a digital feed (payroll, assets, or a tax transcript) already in JSON. Tier 2 is an uploaded page: a statement, paystub, W-2, or tax transcript, including a zip of those files.</li>
      </ul>
      <h3>Three scores beside the decision</h3>
      <p>
        Confidence describes the reading and the facts. It is kept apart from the yes-or-no. A score changes the outcome only when a review threshold in Settings is turned on. Those thresholds are off by default, so a low score is written on the worksheet and the rules still decide.
      </p>
      <ul>
        <li>Field confidence is how sure the reader is of one printed figure. A digital PDF or Word file scores 100, because the words were already in the file. A scan uses the OCR word score. A figure a model copied is capped at 60.</li>
        <li>Document confidence starts at 100 and comes down for a scan, a weak document-type match, a soft photo, a failed self-check, or an uncertain figure. High is 85 or more. Medium is 60 to 84. Low is under 60.</li>
        <li>Decision confidence starts at 70 and only uses facts already on the worksheet: how the income documents were read, whether the cross-checks passed, how far DTI sits from the cap, how much cash is left after closing, and whether a model had to read a page.</li>
      </ul>
    </>
  );
}

function Start() {
  return (
    <>
      <h2>What starts a run</h2>
      <p>A run starts when someone asks this desk to underwrite a package that is already here, or when a lender system posts one. Opening a page does not start a run.</p>
      <div className="subcard">
        <h3><Link href="/suite">Test cases</Link></h3>
        <p>Forty-three packages are listed in three groups. Press Run on one row, or Run all. The log fills while that case is still running. When it finishes, the row shows the published answer beside the worksheet this desk wrote.</p>
        <ul>
          <li>Official, TC01–TC13, is the sponsor’s set. Those thirteen answers are exact: the outcome, the reason, the income, and the DTI.</li>
          <li>Extended, X01–X24, uses new statement layouts and synthetic paystubs, W-2s, and transcripts. The expected answers were computed from the written rules and the generator’s keys.</li>
          <li>Sample loans, L01–L06, sit on the demo statements and show the same worksheet in a lender-shaped file.</li>
        </ul>
      </div>
      <div className="subcard">
        <h3><Link href="/cases">Cases</Link></h3>
        <p>Cases is where a package is composed or loaded. The form has the loan terms, the applicants, the credit report, the digital feeds, and the documents. Load fills that form from an official, extended, sample, or saved case. Saving needs a primary borrower. Tradelines may be empty. Running the file, and the live log, stay on Test cases.</p>
      </div>
      <div className="subcard">
        <h3><Link href="/">Loan pipeline</Link> and <Link href="/new">New loan</Link></h3>
        <p>A lender opens a loan from the pipeline or walks through the new-loan steps. Uploaded pages are read when that loan is calculated. The report is the same worksheet, written in plain language, and it can be printed. A person can leave a review on an open queue.</p>
      </div>
      <div className="subcard">
        <h3><Link href="/webhook">Webhook</Link></h3>
        <p>
          A point-of-sale or loan-origination system posts one package to <code>/api/webhook/pos</code>. The body is the loan package. If a shared secret is set in Settings, the post has to carry it. One case runs at a time. The reply is the worksheet.
        </p>
      </div>
      <h3>What has to be true before a worksheet is written</h3>
      <ul>
        <li>The JSON has to match the loan-package schema. A package that does not match is refused, and no worksheet is stored.</li>
        <li>The investor and product have to be in the guideline book. An unknown pair stops the file with <code>ERR_UNSUPPORTED_GUIDELINE</code>.</li>
        <li>Every file path has to stay inside this project. A path that tries to leave the folder is refused.</li>
        <li>Guidelines and Settings are separate. Guidelines hold the product windows and the DTI cap. Settings hold the reading floor, the model fallback, the tolerances, which deposits are ignored, and which account types count as cash.</li>
      </ul>
    </>
  );
}

function Path() {
  return (
    <>
      <h2>How a decision is reached</h2>
      <p>
        The path is code, then a reader, then code again. The engine checks the package and the product. The document reader copies what is printed and checks its own copy against the page. The engine then does the ledger, the income, the debts, the ratio, and cash to close. A language model on this computer may describe a page the reader refused, and only when that fallback is turned on. The model’s reply has no field for an outcome, a DTI, or a reason code. The engine is what qualifies or declines the loan.
      </p>
      <ol className="about-steps">
        <li>The package is checked against the loan-package schema. A package that does not match is refused before a worksheet is written.</li>
        <li>The investor and product are looked up in the guideline book. An unknown product stops the file. The product’s version and effective date are copied onto the worksheet.</li>
        <li>Tier 1 feeds are read as JSON. Plaid payroll, Plaid assets, Equifax The Work Number, and Halcyon tax transcripts skip the page reader. The numbers in the feed are already structured.</li>
        <li>Each uploaded file is read by docintel. A zip is unpacked first, and each file inside is read for what it is. A photo under the confidence floor is sent back. A statement whose rows do not tie is kept as printed so the ledger can decline it. A figure the reader cannot find is left blank.</li>
        <li>A broken ledger declines immediately and is queued to Fraud and QC. A short or gapped statement window on a bank-statement product pauses the file before that income is used.</li>
        <li>Qualifying income is the sum of the lines marked included. Monthly debts plus the proposed housing payment are divided by that income. Over the cap, the loan is declined. The reason says whether a removed one-time spike, or a seasonal year that could not count, is what pushed it over.</li>
        <li>If the loan would otherwise be approved and a required paystub, W-2, or statement is missing or stale, the file is paused and the missing items are listed. A Tier 1 payroll feed can stand in for the paystub-day and W-2-year gates when that setting is on.</li>
        <li>Cash to close is checked only after DTI has passed. Short cash declines the file. The reason is <code>FAIL_INSUFFICIENT_ASSETS_CASH_TO_CLOSE</code>.</li>
        <li>Review holds are applied on top. A conflict such as two employers, a name that is not a borrower, or a falling business pauses the file with a <code>REVIEW_</code> code. The worksheet names the conflict. It leaves the resolution to a person.</li>
        <li>The three confidence scores are written last. With the review thresholds off, they describe the file and leave the outcome as the rules produced it.</li>
      </ol>
      <h3>Code, then the reader, then code</h3>
      <p>This split is what keeps a model from deciding the loan. Each handoff has a job, and the next step checks the previous one.</p>
      <ul>
        <li>Code first. The engine accepts the package, picks the product, and reads digital feeds itself. It decides which pages to open and which rules apply. It never asks a model which product to use.</li>
        <li>The reader next. docintel is ordinary software: it pulls words from a PDF, a Word file, or a scan, proposes a document type, and copies figures with the page and the box they came from. It runs its own checks, such as whether a statement’s rows add up. Those checks are code. A failed check is reported. The printed total is left as printed.</li>
        <li>The model, only in the gap. Settings has a switch, “Read pages the reader refused,” and it is on by default. While it is on, Qwen on this computer may read a page docintel refused, including handwriting when a vision model is configured. Temperature is 0. The reply has to be JSON in a fixed shape. Any dollar amount has to appear in the words already recovered from the page. A figure that is not printed is dropped. Turn the switch off and those pages are held for a clearer copy without asking a model. A photo under the confidence floor is held either way.</li>
        <li>Code again. The engine accepts a reading only when it is usable, then calculates income, debts, DTI, and cash. A model-read page is capped in confidence and, when that path was used, the file can be held for a person under <code>REVIEW_MODEL_READ_SCAN</code>. The same local models may later write a plain-English summary or answer a question about a finished worksheet. Those sentences are checked against the worksheet. They do not change it. The model’s thinking is written in the log and is left out of the decision.</li>
      </ul>
      <h3>When a page has been altered</h3>
      <p>
        On a bank statement, beginning balance plus credits minus debits has to equal the printed ending balance, within a penny. In the official tampered case, the rows add to $6,090 and the statement prints $46,090. That mismatch declines the file with <code>ERR_LEDGER_MATH_MISMATCH</code>. The reader is told to copy the printed ending balance. It is not asked to “repair” a total that does not tie. A paystub net that matches no payroll deposit is recorded beside the ledger result. On its own, that deposit mismatch is a review hold, <code>REVIEW_PAYSTUB_DEPOSIT_MISMATCH</code>, and the ledger failure is what declines the file.
      </p>
      <h3>Who looks when a person has to look</h3>
      <p>An open item is stamped with a queue. A file stays open until every queue that holds an item has a recorded decision.</p>
      <ul>
        <li>Processor: a page that needs a rescan, a file that is too large, a missing month, handwriting, a low document-confidence hold, or a scan a model read.</li>
        <li>Underwriter: falling overtime or business income, year-to-date pay that does not fit the rate, employers that disagree, pay dates that do not fit the printed schedule, a payroll gap, income sources that disagree, DTI close to the cap, or a low decision-confidence hold.</li>
        <li>Fraud and QC: a statement whose math does not tie, two copies of the same document that disagree, a name that is not a borrower, or a W-2 that disagrees with the IRS transcript.</li>
        <li>Closing: a large deposit that still needs a source, and other conditions collected before closing.</li>
      </ul>
      <h3>What the desk compares across documents</h3>
      <ul>
        <li>The paystub employer and the W-2 employer. A disagreement is <code>REVIEW_PAYSTUB_W2_CONFLICT</code>.</li>
        <li>The name on a W-2 or paystub and the borrowers on the loan. A name that is not a borrower is <code>REVIEW_BORROWER_IDENTITY_MISMATCH</code>. The account holder on a statement is matched the same way for assets.</li>
        <li>W-2 wages and the IRS transcript for that year, within a dollar. Wages above the transcript are <code>REVIEW_W2_TRANSCRIPT_MISMATCH</code>. On a joint return the spouse’s wages are included, so a joint transcript that covers both people is left alone.</li>
        <li>Two paystubs from one employer. The dates have to be a whole number of pay cycles apart, with a few days of room for a holiday. A miss is <code>REVIEW_PAY_FREQUENCY_CONFLICT</code>.</li>
        <li>Year-to-date base pay against the printed rate and the time worked. A year-to-date figure more than the tolerance below that product is <code>REVIEW_YTD_BASE_INCONSISTENT</code>. A higher year-to-date is treated as a pay cut already reflected in the current rate.</li>
        <li>Two uploads whose contents are identical are one file. The copy is ignored and not read, and the worksheet names both files and says the copy was not used. Two copies that are the same document and show different figures are <code>REVIEW_CONFLICTING_DUPLICATE</code>, and neither copy is used until a person checks them.</li>
      </ul>
    </>
  );
}

function Income() {
  return (
    <>
      <h2>How qualifying income is chosen</h2>
      <p>
        Qualifying income is the monthly amount the rules will use. It is the sum of the lines the engine marks included. The amount the borrower typed on the application is stored as stated income and is left out of that sum. Gross pay is used. Net pay, the amount after tax, is used only to look for a matching bank deposit.
      </p>
      <h3>One primary source</h3>
      <p>The desk picks one primary source. A second source for the same job is stored so it can be compared. It is not stacked on top of the first.</p>
      <ul>
        <li>A Tier 1 payroll feed, when the package has one, supplies monthly base pay. Plaid uses the largest regular-pay amount. Equifax The Work Number uses the annual figure divided by 12. That feed can also satisfy the paystub-day and W-2-year gates when Settings allow it.</li>
        <li>Otherwise the latest paystub’s current gross is converted by the frequency printed on it. Weekly is multiplied by 52 and divided by 12. Biweekly uses 26. Semimonthly is doubled. A figure already printed as annual is divided by 12. A one-time or unstable bonus or overtime is listed and left out. The full gross is kept on the worksheet as the figure that was not used. That is why TC05’s income is the base after the spike is removed.</li>
        <li>On a bank-statement product, with no paystub window and no W-2 window, recurring payroll deposits are averaged across the statement months. A deposit counts when the description looks like payroll, a direct deposit, or an ACH credit, the same description appears in at least two months, and it is not a transfer. Zelle, Venmo, and similar person-to-person credits are left out, as are internal transfers and business-card settlements. TC02 is this path: the average of the clustered payroll deposits is the income, and the ratio then exceeds the cap.</li>
      </ul>
      <h3>What can be added after the primary source</h3>
      <ul>
        <li>A W-2 from a second employer is added when that employer appears in enough separate tax years. The product sets the number, often two. The primary employer’s W-2 is not added on top of that employer’s paystub or payroll feed. Seasonal income uses the uploaded W-2 pages. Wage rows inside a Halcyon feed are stored and left unused for this line.</li>
        <li>Overtime, bonus, and commission need the history the product requires, often twelve months, before they count. A variable amount that is lower this year is sent to review as <code>REVIEW_DECLINING_VARIABLE_INCOME</code> rather than averaged upward.</li>
        <li>When a borrower is marked self-employed and a transcript shows Schedule C net profit for two years, those two years are averaged and divided by 12 when the income is stable or rising. The transcript can be an uploaded page or a Halcyon feed. A drop from one year to the next is <code>REVIEW_DECLINING_SELF_EMPLOYMENT_INCOME</code>. A loss is <code>REVIEW_SELF_EMPLOYMENT_LOSS</code>. A single year is not averaged into qualifying income. Those files wait for a written cash-flow analysis.</li>
        <li>An employment type outside W-2 wages and self-employment is <code>REVIEW_UNSUPPORTED_INCOME_TYPE</code>. The desk names it and waits.</li>
      </ul>
      <h3>When two sources disagree</h3>
      <p>
        The worksheet can hold a paystub, a W-2, a payroll feed, and a deposit average for the same person. When two of those differ by more than the lender’s tolerance, the file is held as <code>REVIEW_INCOME_SOURCES_DISAGREE</code>. The included line stays the one the primary-source rule chose. The comparison is what a person reads.
      </p>
      <h3>A number the page prints is copied</h3>
      <p>
        Current earnings, year-to-date base, W-2 box 1, and Schedule C net profit are taken from the page or the feed. The engine converts a frequency and averages years. It does not invent a figure that the page left blank, and it does not replace a printed total that fails the ledger.
      </p>
    </>
  );
}

function Dti({ onSchemas }: { onSchemas: () => void }) {
  return (
    <>
      <h2>How DTI and cash to close are calculated</h2>
      <p className="formula">(monthly debts + housing payment) ÷ qualifying income</p>
      <p>
        The result is a percent, rounded half-up to the decimal places in Settings, and compared with the cap on the product. In this book the two conventional 30-year products cap DTI at 40%, HomeReady at 45%, and the six-month bank-statement product at 43%. Those are the values the tests expect. Over the cap, the loan is declined. The reason says whether a removed spike or a seasonal year that could not count is what pushed it over. A file with no usable income and missing documents is paused for those documents. It is not declined for DTI.
      </p>
      <h3>The housing payment</h3>
      <p>
        Housing is the proposed monthly PITI on the loan: principal and interest, property tax, insurance, and any association dues, already totaled on the package. The desk uses that total. It does not re-amortize the note.
      </p>
      <h3>The debts</h3>
      <p>
        Debts start from the credit report that arrived with the package. This desk does not order a bureau pull. Each tradeline is one account the origination system already received.
      </p>
      <ul>
        <li>A primary borrower or a co-borrower adds their tradeline’s monthly payment. The unpaid balance is stored and is left out of the ratio. The ratio uses the payment.</li>
        <li>A non-borrowing spouse’s tradeline is listed in the excluded ids and left out of the ratio. TC07 is that case: the spouse’s $450 stays off the debts, and the loan qualifies.</li>
        <li>A report with no tradelines is treated as a complete report whose bureau debts are zero. Several official packages are built that way. A live tri-merge is rarely empty, and a person would still look at a thin file. The empty list is the rule this desk applies.</li>
        <li>On a refinance, a mortgage tradeline is skipped so the old housing payment is not counted again on top of the new PITI.</li>
        <li>The representative credit score, the bureau name, and the pull date are stored on the package. No cutoff reads the score. Eligibility and pricing that depend on the score happen upstream of this desk.</li>
      </ul>
      <h3>Debts the statements find later</h3>
      <p>After the tradelines are added, the bank statements are scanned for a loan payment the report did not list.</p>
      <ul>
        <li>The row has to be money going out, and the reader has to have labeled it a debt payment: a mortgage, an auto loan, a student loan, or a card. One debit is not enough, even when the label is a loan payment. The same payee and the same amount have to show up in at least two different months. That floor is <code>recurring_debt_min_months</code> in Settings, and it is 2. A single debit can be a payoff, a one-time bill, or a misread.</li>
        <li>Groceries, utilities, subscriptions, and rent are left out even when they repeat. Rent is the housing the borrower pays now. On a purchase it is replaced by the new loan’s PITI, which is already in the ratio. Adding the rent on top of that payment would count housing twice. A line that says rent does not show that the borrower will keep paying it after this loan.</li>
        <li>A payee and amount already on that borrower’s tradelines are skipped, so a Honda payment on the credit report is not counted twice.</li>
        <li>Each match is written as a detected undisclosed debt and added to the monthly debts. TC12 adds $410 this way: the same Toyota payment in September and again in October, missing from the credit report. DTI becomes 39.70%, still inside the cap, and the reason is <code>PASS_WITH_UNDISCLOSED_DEBT_INCLUDED</code>.</li>
        <li>A statement whose rows do not tie to the printed ending balance is declined before this scan. “Other debts counted —” on that file means the total was never calculated. The housing figure beside it is still the PITI from the package.</li>
      </ul>
      <h3>How the report lists them</h3>
      <p>
        Monthly obligations shows the proposed housing payment, then Other debts counted. Under that total, each debt that went into it is its own line: the creditor, whether it came from the credit report or the bank statements, and the monthly amount. Those lines add up to Other debts counted. A tradeline that was left out, such as a non-borrowing spouse or a mortgage the refinance replaces, is named separately and is not in the list. When the file stops before debts are calculated, Other debts counted is a dash and there is no list under it. The field names are on the <button type="button" className="linklike" onClick={onSchemas}>Schemas</button> tab.
      </p>
      <h3>Cash to close</h3>
      <ul>
        <li>Cash needed is the purchase price minus the loan amount, plus estimated closing costs when that setting is on. TC01’s cash to close is $99,000 on that formula.</li>
        <li>Cash on hand is the latest ending balance of each checking, savings, or brokerage account owned by a borrower. A 401(k), IRA, certificate of deposit, or money market is left out.</li>
        <li>When a Plaid asset feed is on the package, its balances are used in place of the statement balances. The two are not added together.</li>
        <li>The holder on the statement has to be a borrower. A non-borrowing spouse’s account is left out of the cash.</li>
        <li>This check runs after DTI has passed. A file that is already over the ratio is declined for DTI and is not also declined for cash.</li>
      </ul>
    </>
  );
}

function Documents() {
  return (
    <>
      <h2>How a document is read</h2>
      <p>
        Uploaded pages are evidence. docintel copies what is printed and keeps the page and the box each figure came from. A figure it cannot find is left blank. The engine then decides. The label someone picked when they uploaded the file is a hint. The type used in the math comes from the content.
      </p>
      <h3>File types</h3>
      <ul>
        <li>A PDF that already contains words is read from that text layer, so the figures stay exact. Field confidence on those figures is 100. A digital PDF does not get a photo score, because there is no picture to score.</li>
        <li>A PDF with no text layer is rendered and read with Tesseract. That program has to be installed on this computer. Each word carries the OCR confidence, and that becomes the field score.</li>
        <li>One PDF may hold several documents. They are split, and each piece is read on its own. The package can also point at a page range inside a combined file.</li>
        <li>A Word file (.docx) is turned into a PDF first, in reading order, so the same statement checks apply. The run log says it was converted. An old .doc file is refused.</li>
        <li>JPEG and PNG are photos. TIFF and iPhone HEIC or HEIF are converted on this computer and then read as photos. A photo is scored from its size and how much detail is in the file. When Tesseract can read it, a weak OCR score can only lower that number. A score under the floor, 0.90 unless Settings change it, sends the file back for a clearer copy with <code>ERR_LOW_OCR_CONFIDENCE_RESCAN_REQUIRED</code>. No figures are guessed from a page under that floor.</li>
        <li>WebP, GIF, and a spreadsheet are outside the set the desk accepts.</li>
      </ul>
      <h3>A zip</h3>
      <p>A zip is one upload. The desk unpacks it on this machine, then reads each file for what it is. On Test cases and on Cases, the zip row lists the names inside without unpacking them for display. The engine log names each file as it is opened.</p>
      <ul>
        <li>A path that tries to leave the folder, including <code>..</code>, an absolute path, or a drive letter, is refused. Folders inside the zip are flattened into safe file names.</li>
        <li>The unpack stops at a file count and a total size. An entry that expands to more than 100 times its compressed size is refused.</li>
        <li>A zip inside the zip is left closed, and the log says so. A password-protected zip is left closed.</li>
        <li>System junk such as <code>.DS_Store</code> is skipped. A file type the desk does not read is held by name.</li>
      </ul>
      <div className="grid cols-2">
        <div className="subcard">
          <h3>Bank statement</h3>
          <p>The reader copies the holder, the account, the month, the beginning and ending balances, and every dated row. Those rows feed five later steps:</p>
          <ul>
            <li>The ledger: beginning plus credits minus debits against the printed ending balance.</li>
            <li>The deposit average, on a bank-statement product.</li>
            <li>The comparison of a paystub’s net pay with a payroll deposit.</li>
            <li>A recurring loan payment missing from the credit report.</li>
            <li>The latest ending balance used as cash, when no asset feed replaces it.</li>
          </ul>
        </div>
        <div className="subcard">
          <h3>Paystub, W-2, and transcript</h3>
          <ul>
            <li>A paystub supplies the employee, the employer, the pay date, the frequency, current earnings, and year-to-date base when it is printed.</li>
            <li>A W-2 supplies the year, the employer identification number, the employer, and box 1 wages.</li>
            <li>A transcript supplies the tax year, wages when they are printed, and Schedule C net profit or loss.</li>
          </ul>
        </div>
      </div>
      <h3>What the reader checks on the page itself</h3>
      <ul>
        <li>A statement’s rows are added and compared with the printed ending balance. The comparison is exact to a penny. A mismatch is kept, and the engine declines the file.</li>
        <li>Rotated watermark letters, such as the “SPECIMEN” mark on the sample statements, are dropped when the character is rotated. Upright statement text is kept.</li>
        <li>A line with words and no date, sitting under a transaction, is treated as the rest of that description.</li>
        <li>Handwriting is detected and held. Code does not read handwriting into income. With the model fallback on, a vision model may propose figures, every figure still has to be found in the scanned words, and a person confirms them.</li>
        <li>The same bytes sent twice, including the same page range, are read once.</li>
      </ul>
    </>
  );
}

function Technology() {
  return (
    <>
      <h2>What does the work at each step</h2>
      <p>
        <Link href="/guidelines">Guidelines</Link> hold the windows, the history requirements, and the DTI cap for each investor and product. <Link href="/settings">Settings</Link> hold the confidence floor, the model fallback, the review thresholds, the tolerances, which deposit phrases are ignored, and which account types count as cash. Both are JSON on this desk. Changing a setting changes the next run. It does not rewrite a worksheet already stored.
      </p>
      <h3>Code, then a reader, then code</h3>
      <p>
        The decision stays in the engine. That is the point of the split. A model is good at proposing what a messy page says. It is a poor place to hide the rule that approves a loan, because a model can be persuaded, can drift between runs, and can fill in a number that was never printed. So the model sits in the middle, optional, and both sides of it are code that can be tested.
      </p>
      <ul>
        <li>The first code is the engine. It validates the package, selects the guideline, reads Tier 1 JSON, chooses which documents matter, and later performs every calculation. Its output is the worksheet schema: outcome, reason, income lines, debts, assets, excluded tradelines, discovered debts, missing documents, queues, and the trace.</li>
        <li>The reader is docintel, a Python program on this machine. It proposes figures and attaches the page and the box. It also runs self-checks and returns a document-type confidence. The engine accepts a figure when the reading is usable and the photo floor, when there is a photo, has passed.</li>
        <li>Page reading by a model follows “Read pages the reader refused” in <Link href="/settings">Settings</Link>. That switch is on by default. Turn it off and a page docintel refused is held for a clearer copy. While it is on, Qwen through Ollama is tried first, then the built-in Qwen2.5-3B running in this process. Weights for the built-in model live under <code>models/</code> on this computer. Temperature is 0. The reply is constrained to a JSON grammar whose schema has fields for copied figures and no field for an outcome, a DTI, or a reason. A copied dollar that does not appear in the recovered text is dropped. Handwriting can use a vision model, and that reading is still capped and sent to a person.</li>
        <li>The last code is the engine again. Ledger math, frequency conversion, averaging, DTI, and cash to close are ordinary arithmetic, written into the trace as the exact steps. There is no confidence percent on the division. The inputs carry the confidence. The arithmetic is exact.</li>
        <li>After the worksheet exists, the same local models may write the plain-English summary and answer “Ask about this decision.” Those answers are grounded on the worksheet. A sentence that invents a figure the worksheet does not contain is rejected. The loan result stays as the engine wrote it.</li>
      </ul>
      <h3>The three scores, and what they are allowed to do</h3>
      <ul>
        <li>Field, document, and decision confidence are three numbers. They are never folded into one score that approves or declines.</li>
        <li>Validation is separate: the ledger, the name match, the employer match, the transcript match. A failed validation is a reason code.</li>
        <li>Rule compliance is separate again: the product cap, the history windows, cash to close. That is the outcome.</li>
        <li>Settings can say “hold a document under this document confidence” or “hold an approval under this decision confidence” or “hold a DTI this close to the cap.” With those off, the scores are explanatory. With them on, the file is paused for a person and the underlying math is still on the worksheet.</li>
      </ul>
      <table>
        <thead>
          <tr><th>Step</th><th>What does it</th></tr>
        </thead>
        <tbody>
          <tr><td>Check the package</td><td>The loan-package schema, in code, before any page is opened.</td></tr>
          <tr><td>Choose the rules</td><td>The guideline book and the runtime settings, both JSON on this desk.</td></tr>
          <tr><td>Read a digital feed</td><td>The engine reads the provider JSON directly. Plaid, Equifax, and Halcyon never go through the page reader or the model.</td></tr>
          <tr><td>Read a digital PDF</td><td>pdfplumber reads the text layer, with the position of each word. Figures from this path score 100.</td></tr>
          <tr><td>Read a scan or photo</td><td>The page is rendered, then Tesseract reads the words. A photo under the floor is held. The OCR score becomes the field confidence.</td></tr>
          <tr><td>Read a Word file</td><td>The .docx is laid out as a PDF, then read like any other PDF. An old .doc is refused.</td></tr>
          <tr><td>Read a HEIC or TIFF</td><td>Converted on this machine, then read as a photo and scored.</td></tr>
          <tr><td>Open a zip</td><td>Python’s zip reader, with the size, count, path, and expansion limits. Each file inside is read on its own.</td></tr>
          <tr><td>Optional model</td><td>Qwen on this computer, only for a page docintel refused when the fallback is on, and later for the summary and questions. Temperature stays at 0. A copied dollar has to appear on the page.</td></tr>
          <tr><td>Ledger, income, DTI, cash</td><td>The engine. The trace shows the arithmetic. The model does not calculate these, and its schema cannot return them.</td></tr>
          <tr><td>Plain-English report</td><td>Reason text and queue names are code. A model summary, when asked, is checked against that worksheet.</td></tr>
        </tbody>
      </table>
      <h3>What stays on this computer</h3>
      <ul>
        <li>The page reader, the OCR program, the Word reader, and the zip unpacker run locally.</li>
        <li>The optional model runs locally. The first time the built-in model is used, its weights are downloaded into <code>models/</code> and then reused. With “Read pages the reader refused” turned off, a run never loads that model to read a page.</li>
        <li>Test packages, guidelines, and settings are files in this project. The engine refuses a document path that leaves the project directory.</li>
        <li>The desk does not call Equifax, Experian, TransUnion, or an appraisal or title service. Those results, when the scenario includes them, are already inside the package someone posted.</li>
      </ul>
    </>
  );
}

function Gaps() {
  return (
    <>
      <h2>What is still open</h2>
      <p>
        The decision stays in code, and the official thirteen cases still have to match their published answers. The list below is what a copied field is still trusted for, what a rulebook item only partly covers, and what this desk never tries to do. A gap here is a limit of the current system, written so a reader can see it before treating a worksheet as a full credit decision.
      </p>
      <h3>Pages and file types</h3>
      <ul>
        <li>PDF, .docx, JPEG, PNG, TIFF, HEIC, HEIF, and a zip of those are read. WebP, GIF, a spreadsheet, and an old .doc are not.</li>
        <li>A password-protected PDF or zip is not opened. The log says the file was held.</li>
        <li>A zip inside a zip is left closed. Nested archives have to be unpacked by the sender.</li>
        <li>The optional model, when it is used on a normal page, sees the words already recovered. It does not get a second look at the pixels unless the handwriting path calls a vision model.</li>
        <li>A blurry photo under the floor is held. The desk asks for a clearer copy. It does not guess the dollars.</li>
        <li>A combined PDF is split when the reader can see the boundaries. A page that mixes two documents without a clear break can be read as one.</li>
      </ul>
      <h3>Income rules still open</h3>
      <ul>
        <li>Self-employment exceptions that need an ownership percent, the age of the business, or a Form 1084 cash-flow worksheet are not calculated. Two stable or rising Schedule C years are averaged. A decline, a loss, or a single year waits for a person.</li>
        <li>The 25% ownership test and personally obligated business debt need data the package does not carry.</li>
        <li>Seasonal income from a second employer is still the average of the W-2 years on file. When that employer also has a current paystub with year-to-date pay, the desk uses the lower of that average and the average that includes this year. One year of history is still shown and not counted. Unemployment on a bank statement is never counted. Unemployment on tax transcripts counts only when the program allows it and it appears in two years alongside seasonal work.</li>
        <li>Hourly pay keeps the current paystub formula unless two stubs print hours that swing by more than the guideline percent and a full year of history is on file. Then the average of year-to-date pay and prior-year wages is used. A short history is flagged for an underwriter and the paystub figure stays on the worksheet.</li>
        <li>Recurring check or mobile deposits are listed on the deposit panel. On a bank-statement loan they go to an underwriter and are not added to income unless Guidelines turns that count on. A single check is never treated as pay. Cash deposits are never income.</li>
        <li>A seasonal deposit pattern inside a window shorter than the product’s seasonal statement months asks for the missing months. Shipped products set that window equal to the months the product already requires, so a complete 6-month file is not sent back. Set the bank-statement product to 12 months on Guidelines when a full seasonal year should be required.</li>
        <li>Employment start and end dates are not on the package, so a gap of more than a month in the last year is not computed from a résumé. A missing payroll month inside the statement window can still raise <code>REVIEW_DEPOSIT_PATTERN_GAP</code>.</li>
        <li>A verbal verification of employment and Form 1005 are not data sources here.</li>
        <li>A future pay raise, or a pay cut that has been announced and has not hit a stub yet, needs the employer’s terms. The year-to-date check catches a stub that already disagrees with the rate.</li>
        <li>Temporary leave income needs leave dates and reserves. It is outside the current rules.</li>
        <li>Leaving out a one-time life event that is not a labeled spike is left to a person. The engine removes a bonus or overtime spike it can see on the stub.</li>
        <li>Loan purpose and occupancy are stored. They are not separate keys in the guideline book, so a second home and a primary home use the same product rules.</li>
        <li>Stated income and stated assets from the application are stored and are never the qualifying figures.</li>
      </ul>
      <h3>Credit, cash, and identity</h3>
      <ul>
        <li>The representative credit score is stored and is not a cutoff. A real eligibility or pricing rule that depends on the score is not applied here.</li>
        <li>An empty tradeline list is treated as zero bureau debt. That matches the official packages that have no tradelines. It is a thin-file shortcut a live credit desk would still review.</li>
        <li>The unpaid balance on a tradeline is stored. DTI uses the monthly payment. A payment the bureau left blank is not imputed from the balance.</li>
        <li>The desk does not pull a credit report, order an appraisal, or run a title search. It decides from the package it was given.</li>
        <li>Identity checks are the ones on the worksheet: the name on an income document, the statement holder, the employer, and the W-2 against the transcript. There is no separate identity-fraud score, device check, or synthetic-identity model.</li>
        <li>Social Security numbers are not matched beyond the last four digits stored on the applicant. The reader is not asked to harvest a full number from a page.</li>
      </ul>
      <h3>Where the written rulebook and the tests disagree</h3>
      <p>When those two sources disagree, the engine keeps the answer the official tests publish, and the report still says what happened.</p>
      <ul>
        <li>Freddie Mac rules in the consolidated rulebook are marked unconfirmed and would send every Freddie Mac loan to review. TC07 and the Freddie Mac extended case expect an automatic decision, so this desk uses the test values. A live Freddie Mac guide still has to be verified.</li>
        <li>A suspicious-document note in the rulebook is a review, not proof of fraud. The sponsor’s tampered statement expects a decline when the ledger does not add up, and the engine declines it. The worksheet says the file needs investigation.</li>
        <li>An unreadable page in the rulebook is a human stop. The official photo case expects a request for a clearer copy, and the engine sends the file back for that rescan.</li>
        <li>The DTI caps in the book (40% on the conventional 30-year products, 45% on HomeReady, 43% on the bank-statement product) are the sponsor’s test values. This desk enforces those numbers. A published agency limit can differ and would be a guideline change.</li>
      </ul>
      <h3>What the prototype leaves to a person on purpose</h3>
      <ul>
        <li>Any <code>REVIEW_</code> code. The worksheet names the conflict and the queue. It does not invent a resolution.</li>
        <li>A model-read scan, handwriting, and a document under a confidence threshold the lender turned on.</li>
        <li>Professional sign-off before a worksheet is treated as policy. The report is explicit that this is a prototype.</li>
        <li>Large deposits that need a paper trail before closing stay on the Closing queue. The desk can flag them. It does not collect the gift letter or the bill of sale.</li>
      </ul>
    </>
  );
}
