"use client";

import Link from "next/link";
import { useState } from "react";

const TABS = [
  { id: "overview", label: "Overview" },
  { id: "start", label: "What starts a run" },
  { id: "path", label: "Decision path" },
  { id: "income", label: "Income" },
  { id: "dti", label: "DTI and cash" },
  { id: "documents", label: "Documents" },
  { id: "technology", label: "Technology" },
  { id: "gaps", label: "Gaps" },
] as const;

type TabId = (typeof TABS)[number]["id"];

export default function AboutPage() {
  const [tab, setTab] = useState<TabId>("overview");
  return (
    <div className="about">
      <div className="page-head">
        <div>
          <h1>About</h1>
          <p className="lede">What this desk does with a loan file, what starts a run, and how a qualified, paused, or rejected worksheet is reached.</p>
        </div>
      </div>
      <div className="card">
        <div className="subtabs" role="tablist" aria-label="About this desk">
          {TABS.map((item) => (
            <button key={item.id} type="button" role="tab" aria-selected={tab === item.id} onClick={() => setTab(item.id)}>
              {item.label}
            </button>
          ))}
        </div>
        {tab === "overview" && <Overview />}
        {tab === "start" && <Start />}
        {tab === "path" && <Path />}
        {tab === "income" && <Income />}
        {tab === "dti" && <Dti />}
        {tab === "documents" && <Documents />}
        {tab === "technology" && <Technology />}
        {tab === "gaps" && <Gaps />}
      </div>
    </div>
  );
}

function Overview() {
  return (
    <>
      <h2>What this desk does</h2>
      <p>LendArch takes one loan package and writes one worksheet. The package holds the loan, the people, the credit report, and the evidence. The worksheet says the file is qualified, it needs documents, or it is rejected, and it shows the income, the debts, and the cash that produced that result.</p>
      <div className="grid cols-3">
        <div className="subcard">
          <h3>Qualified</h3>
          <p>The income is supported, the debt-to-income ratio is inside the product’s cap, and the verified cash covers cash to close.</p>
        </div>
        <div className="subcard">
          <h3>Send back for documents</h3>
          <p>A page could not be read, or a required month or year of evidence is missing. The file is paused so someone can send a clearer or more complete copy.</p>
        </div>
        <div className="subcard">
          <h3>Rejected</h3>
          <p>The product is unknown, a statement’s printed total does not match its own math, the ratio is over the cap, or the cash is short.</p>
        </div>
      </div>
      <p>The same package, the same guideline, and the same settings produce the same worksheet. A page is copied as printed. A total that does not add up stays as printed, and the ledger check is what rejects it.</p>
      <p>The credit score and the income the borrower typed on the application stay on the package. The worksheet’s income is the figure taken from a payroll feed, a paystub, or the deposits. The score is not compared with a cutoff.</p>
      <p>The run log is the place to watch this happen. Each line is one step, including the sentences the document model writes while it is still reading a page.</p>
    </>
  );
}

function Start() {
  return (
    <>
      <h2>What starts a run</h2>
      <p>Opening the desk does not underwrite anything. A run starts in one of two places, and both places call the same engine.</p>
      <div className="grid cols-2">
        <div className="subcard">
          <h3>Official suite</h3>
          <p>Press Run on one of the 12 official cases, or Run all 12. The list stays empty until you do. While a case is still going, the log fills with each step and with the model’s sentences as a page is being read.</p>
        </div>
        <div className="subcard">
          <h3>Webhook</h3>
          <p>A point-of-sale system posts one loan package to <code>/api/webhook/pos</code>. The Webhook screen can post an official case or a case you saved, one at a time. If a shared secret is set in Settings, the post has to carry it. If the webhook is turned off, the post is refused.</p>
        </div>
      </div>
      <h3>What waits until the next run</h3>
      <p>Saving a case stores the package. It does not calculate a worksheet. Editing a guideline or a setting changes the next package that uses them. Cases is where a package is loaded or built. The official suite is where those 12 cases are run, and the webhook is where any one package is posted.</p>
    </>
  );
}

function Path() {
  return (
    <>
      <h2>How a decision is reached</h2>
      <p>The engine walks the file in this order. The first hard stop is the outcome. Later steps are skipped.</p>
      <ol className="steps">
        <li>
          <span className="n">1</span>
          <div>
            <strong>The package has to be a complete loan package.</strong>
            <p>Borrowers, loan terms, a credit report, and the evidence lists have to be present and shaped the way the schema expects. A package that fails this check never gets a worksheet.</p>
          </div>
        </li>
        <li>
          <span className="n">2</span>
          <div>
            <strong>The product has to be in the guideline book.</strong>
            <p>The key is the investor and the product on the package, such as <code>FANNIE_MAE:CONV_30YR_FIXED</code>. That record supplies the paystub window, the W-2 years, the statement months, how many years a second job needs, and the DTI cap. An unknown key is rejected.</p>
          </div>
        </li>
        <li>
          <span className="n">3</span>
          <div>
            <strong>Digital feeds are read as they arrived.</strong>
            <p>A Plaid payroll feed, a Plaid asset report, an Equifax Work Number report, or a Halcyon tax transcript is already structured JSON. The engine reads the fields. The document model is not involved.</p>
          </div>
        </li>
        <li>
          <span className="n">4</span>
          <div>
            <strong>Each uploaded page is read.</strong>
            <p>A JPEG, PNG, HEIC, or TIFF is scored for sharpness first. HEIC and TIFF are converted to JPEG before that score. A PDF with a text layer contributes those embedded words. A PDF with no text layer is rendered to an image and scored the same way as a photo. A Word document contributes its own text, and a picture inside it is scored as a photo. That text is handed to the local document model, which copies the figures and writes a short explanation. A package with no uploaded pages logs that the model was not asked.</p>
          </div>
        </li>
        <li>
          <span className="n">5</span>
          <div>
            <strong>An unreadable page stops the file here.</strong>
            <p>Too many pages, too large a file, a photo under the confidence floor, or a figure the model could not find on the page: the outcome is send back for documents. Income and DTI are not calculated.</p>
          </div>
        </li>
        <li>
          <span className="n">6</span>
          <div>
            <strong>Each statement has to add up.</strong>
            <p>Beginning balance, plus credits, minus debits, has to land on the printed ending balance, within a penny. The model copies the ending balance that is printed. The ledger check rejects the file when those two figures disagree. A paystub whose net pay matches no payroll deposit is recorded on the same worksheet. The worked example is below.</p>
          </div>
        </li>
        <li>
          <span className="n">7</span>
          <div>
            <strong>A bank-statement product needs the full window first.</strong>
            <p>When the product asks for no paystubs and no W-2s, and it does ask for statement months, those months have to be contiguous before any deposit is treated as income. A missing month in the middle is a gap. A short but unbroken window is insufficient history. Either one sends the file back.</p>
          </div>
        </li>
        <li>
          <span className="n">8</span>
          <div>
            <strong>Income is chosen, then debts, then the ratio.</strong>
            <p>The Income tab is the order the dollars are taken from. The DTI tab is the division. If the rounded ratio is over the product’s cap, the loan is rejected. That rejection happens before a later “missing document” pause, so a loan that cannot qualify is rejected.</p>
          </div>
        </li>
        <li>
          <span className="n">9</span>
          <div>
            <strong>A loan that would otherwise pass still needs its documents.</strong>
            <p>A conventional product asks for a paystub inside its day window and for enough distinct W-2 years. A payroll feed is allowed to stand in for both when those settings are on. An asset feed that covers enough days can stand in for statement months. What is still missing sends the file back.</p>
          </div>
        </li>
        <li>
          <span className="n">10</span>
          <div>
            <strong>Cash to close is the last gate.</strong>
            <p>Purchase price minus loan amount, plus estimated closing costs when that setting is on. Checking, savings, and brokerage owned by a borrower count. A shortfall rejects the file after DTI has already passed.</p>
          </div>
        </li>
      </ol>
      <h3>When a page has been altered</h3>
      <p>These checks compare a page with its own math, and a paystub with a deposit in the same file. They are the desk’s tamper checks.</p>
      <p>On a bank statement, beginning balance plus credits minus debits has to equal the printed ending balance, within a penny. The model is told to copy that ending balance as printed, so an inflated total stays inflated. The ledger check is what rejects the file, with reason <code>ERR_LEDGER_MATH_MISMATCH</code>. In the official tampered case, the rows add to $6,090 and the statement prints $46,090.</p>
      <p>Net pay on a paystub is compared with a payroll deposit in the same package, again within a penny. In that same case the stub says $6,500 and the deposit is $2,890, so the worksheet also carries <code>ERR_PAYSTUB_ACH_DEPOSIT_MISMATCH</code>. That mismatch is a second flag on the worksheet. The rejection reason is the broken ledger.</p>
      <p>A dollar amount the model cannot find printed on the page is discarded, and the page is sent back to be read again. A recurring debit the credit report left off is handled on the DTI tab: the same payee and amount in two or more months is added to the ratio, and the file can still qualify.</p>
      <p>A file that clears every gate is qualified. The reason on the worksheet names what was notable: a straight pass, a second job that had enough history, a spouse’s tradeline left off, a recurring debit the credit report did not list, or income taken from clustered deposits.</p>
    </>
  );
}

function Income() {
  return (
    <>
      <h2>Where the monthly income comes from</h2>
      <p>There is one base figure, taken from the first source that exists. A second job or a self-employed profit can be added on top.</p>
      <h3>1. A payroll feed, when the package has one</h3>
      <p>Plaid payroll and Equifax The Work Number are digital. The borrower, or the employer’s verification service, already confirmed the pay. The desk uses that feed and leaves uploaded paystubs out of the dollar amount.</p>
      <p>From Plaid, the current regular-pay line is turned into a month. A monthly amount stays as printed. Weekly pay is multiplied by 52 and divided by 12. Biweekly pay is multiplied by 26 and divided by 12. From The Work Number, an active job’s annualized base pay is divided by 12.</p>
      <p>That same feed also covers two document rules, when the settings allow it. The product may want a paystub from the last 30 days, and two years of W-2s. A payroll feed on the file satisfies both, which is why a package with a digital payroll feed and no uploaded stub can still qualify.</p>
      <p>If the product names a relief program, and the name does not start with “None,” a payroll feed or an asset feed marks the worksheet eligible for that program. The name is recorded. It does not change the ratio.</p>
      <h3>2. The latest paystub, when there is no payroll feed</h3>
      <p>The model copies the current base, overtime, bonus, gross, and net. Year-to-date figures are left alone. Gross is converted to a month the same way as a feed.</p>
      <p>A bonus or overtime line is left out of qualifying income when the stub calls it one-time, discretionary, or a spot bonus, or when that amount is not the same on every stub in the file. The worksheet still lists the excluded amount and the reason. Base pay stays in. If dropping that spike is what pushes the ratio over the cap, the rejection says so.</p>
      <h3>3. Payroll deposits, on a bank-statement product</h3>
      <p>Some products ask for statements and ask for neither paystubs nor W-2s. Income is then the average of the payroll deposits on the checking account. A deposit counts when the description looks like payroll or a direct deposit, the same description shows up in at least two different months, and it is not an internal transfer or a person-to-person payment such as Zelle, Venmo, or Cash App. Those phrases are the exclusion list in Settings. The kept deposits are summed and divided by the number of statement months.</p>
      <h3>What can be added on top</h3>
      <p>A W-2 from a second employer is added only when that employer appears in enough separate tax years. The product sets the number, often two. The wages for those years are averaged, then divided by 12. A single year is listed on the worksheet and left out of the income. If that exclusion is what pushes the ratio over the cap, the rejection says the seasonal history was too short.</p>
      <p>When a borrower is marked self-employed, and a tax transcript has Schedule C net profit for two years, those two years are averaged and divided by 12. The transcript can be an uploaded page or a Halcyon feed.</p>
      <div className="subcard">
        <h3>Two official cases, so the source is visible</h3>
        <p>TC01 has a Plaid payroll feed and no uploaded pages. Claire Bennett’s monthly regular pay is $11,200. The log says the document model was not asked to read a page. Debts of $340 plus housing of $2,748.38, divided by $11,200, is 27.57%.</p>
        <p>TC02 is a bank-statement product. Six months of statements show twelve $2,890 payroll deposits. After transfers and a Zelle credit are removed, the average is $5,780 a month.</p>
      </div>
    </>
  );
}

function Dti() {
  return (
    <>
      <h2>How DTI and cash to close are calculated</h2>
      <p className="formula">(monthly debts + housing payment) ÷ qualifying income</p>
      <p>The result is turned into a percent and rounded half-up, to the number of decimal places in Settings. It is then compared with the cap on the product. Over the cap, the loan is rejected.</p>
      <h3>The housing payment</h3>
      <p>This is the total PITI on the loan terms: principal and interest, taxes, insurance, and HOA, already added into one total. The division uses that total.</p>
      <h3>The debts</h3>
      <p>Start with the credit report. Each tradeline belongs to an applicant. A primary borrower or a co-borrower adds their monthly payment. A non-borrowing spouse’s tradeline is listed on the worksheet and left out of the total. A report with no tradelines is complete. Debts then start at zero.</p>
      <p>Bank statements can add a payment the credit report missed. The desk looks for a debit with the same payee and the same amount in at least two different months. If a borrower’s tradeline already has that creditor and that payment, it is not added again. Groceries, utilities, and rent are skipped. The payment that remains is an undisclosed debt, and it is included in the ratio. A file that still qualifies after that inclusion says so in the reason.</p>
      <div className="subcard">
        <h3>TC01, line by line</h3>
        <p>Income is $11,200 from the Plaid payroll feed. The only tradeline is Honda Finance at $340. Housing is $2,748.38. (340 + 2,748.38) ÷ 11,200 = 27.57%. The conventional product’s cap is 40%, so DTI passes. The log writes those three inputs on the DTI line.</p>
      </div>
      <h3>Cash to close, after DTI has passed</h3>
      <p>Cash needed is the purchase price minus the loan amount. Estimated closing costs are added when that setting is on. For TC01 that is (450,000 − 360,000) + 9,000 = $99,000.</p>
      <p>Cash on hand is the latest ending balance of each checking, savings, or brokerage account owned by a borrower. A 401(k), IRA, CD, or money market is left out. When a Plaid asset feed is on the package, its current balances are used instead of statement ending balances. They are not added on top of the statements. TC01’s feed has $34,500 in checking and $98,000 in brokerage, $132,500 altogether, which covers the $99,000. A file that passes DTI and is still short of cash is rejected for cash to close.</p>
    </>
  );
}

function Documents() {
  return (
    <>
      <h2>How a document is read, and what is taken from it</h2>
      <p>Uploaded pages are evidence. The model’s job is to copy what is printed into a fixed set of fields, and to say in two or three sentences what the page is and which figures it copied. Those sentences are the “Model thinking” lines in the run log.</p>
      <p>A dollar figure is kept only when that exact amount is printed on the page. A W-2 year and EIN have to appear on the page as well. A figure the model invents is discarded, and the page is treated as unreadable. The model is instructed to leave an ending balance alone when the rows do not add up to it. That copied total is what the ledger check on the Decision path compares, and a miss of more than a penny rejects the file.</p>
      <h3>Before the model sees the page</h3>
      <p>A JPEG or PNG is scored from its shorter side and from how much detail is in the file. A HEIC or TIFF is converted to JPEG first, then scored the same way. Tesseract.js then reads the words, and its confidence can only lower that score. The default floor is 0.90. Under the floor, the model may still describe the page, and that description stays in the log, but the figures are not used and the file is sent back for a clearer copy. The official suite includes a small credit-union photo that fails this check.</p>
      <p>A PDF that already contains words is read from that text layer, so the figures stay exact. A PDF with no text layer, a scan, is rendered to a JPEG and put through the same photo gate. A Word document (.docx) is read from the document itself. A picture embedded in it is scored as a photo, and its words are added only when it clears the floor. A file over the page limit or the byte limit is not sent to the model at all. Both limits are in Settings.</p>
      <div className="grid cols-2">
        <div className="subcard">
          <h3>Bank statement</h3>
          <p>The model copies the account holder, the account, the month, the account type, the beginning balance, total credits, total debits, the ending balance, and every dated row. A credit stays positive. A debit stays negative.</p>
          <p>Those rows feed the ledger check, the deposit average on a bank-statement product, the comparison with a paystub’s net pay, a recurring debit that is missing from the credit report, and the latest ending balance used as cash.</p>
        </div>
        <div className="subcard">
          <h3>Paystub</h3>
          <p>The model copies the employee, the employer, the pay date, and how often they are paid. It copies the current base, overtime, bonus, gross, and net. It marks the stub when the page mentions a one-time, discretionary, or spot bonus, even if that current bonus is zero.</p>
          <p>With no payroll feed, this gross becomes the monthly income. The net is the figure compared with a payroll deposit on the statements.</p>
        </div>
        <div className="subcard">
          <h3>W-2</h3>
          <p>The model copies the tax year, the EIN, the employer, the employee, box 1 wages, and any box 14 or seasonal note printed on the form.</p>
          <p>A second employer is added to income only after that employer shows up in enough separate years. The primary job’s W-2 is not stacked on top of a payroll feed or a paystub for the same employer.</p>
        </div>
        <div className="subcard">
          <h3>Tax transcript</h3>
          <p>The model copies the tax year and the Schedule C net profit or loss, including zero. A Halcyon feed carries the same Schedule C figure in JSON, so no page has to be read.</p>
          <p>This is used when a borrower is self-employed and two years are present. The two most recent years are averaged, then divided by 12.</p>
        </div>
      </div>
    </>
  );
}

function Technology() {
  return (
    <>
      <h2>What does the work at each step</h2>
      <p><Link href="/guidelines">Guidelines</Link> hold the windows and the DTI cap. <Link href="/settings">Settings</Link> hold the confidence floor, the tolerances, which deposit phrases are ignored, and which account types count as cash.</p>
      <h3>Code, then the model, then code</h3>
      <p>A Tier 2 page is handled in three passes so the model can copy a page it has never seen, and still cannot qualify or reject the loan.</p>
      <p>Code goes first. The package is checked, the product is looked up, and the file is sorted. A photo is scored. A HEIC or TIFF is converted to JPEG before that score. A PDF with embedded words keeps those words. A PDF without them is rendered to a JPEG and scored. A Word document is read as text, and a picture inside it is scored as a photo. Keywords in the resulting text pick a fixed JSON shape. On a statement, the number of transactions is fixed to the number of dates on the page. The model’s temperature is 0, so it copies rather than samples.</p>
      <p>The model is the middle pass. It fills that shape: the figures, the document type, and two or three sentences of explanation. The shape has no field for an outcome, a ratio, or a reason code. Those sentences are written into the log. The engine does not read them back as a decision.</p>
      <p>Code goes last. A kept dollar amount has to appear on the page, and a W-2 year and EIN have to appear as printed. A figure that fails that check is discarded and the page is sent back. A photo under the confidence floor can still be described, and those figures are dropped before income or DTI. The ledger, the monthly conversion, the debts, the ratio, and cash to close are ordinary arithmetic after that. A digital feed never goes through the model at all. The Gaps tab is where that last check still lets a copied field through.</p>
      <table>
        <thead>
          <tr>
            <th>Step</th>
            <th>What does it</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td>Check the package</td>
            <td>The loan-package schema. A package that does not match is refused before a worksheet is written.</td>
          </tr>
          <tr>
            <td>Choose the rules</td>
            <td>Two JSON files on this desk, checked every time they are read or saved: the guideline book and the runtime settings.</td>
          </tr>
          <tr>
            <td>Read a digital feed</td>
            <td>The engine reads the provider JSON directly. Plaid payroll, Plaid assets, Equifax The Work Number, and Halcyon tax transcripts. No model.</td>
          </tr>
          <tr>
            <td>Score a photo</td>
            <td>A size and detail check, then Tesseract.js for the words. The recognizer can lower the score. It cannot raise a blurry photo over the floor.</td>
          </tr>
          <tr>
            <td>Read a digital PDF</td>
            <td>The text layer already in the file. This is a decode step. The pages are not photographed.</td>
          </tr>
          <tr>
            <td>Read a scanned PDF</td>
            <td>MuPDF renders each page to a JPEG when the text layer is empty. That JPEG then takes the photo gate above.</td>
          </tr>
          <tr>
            <td>Read a Word document</td>
            <td>Mammoth reads the .docx text. An embedded JPEG, PNG, HEIC, or TIFF is scored as a photo, and its words are added only when it clears the floor.</td>
          </tr>
          <tr>
            <td>Read a HEIC or TIFF</td>
            <td>Converted to JPEG, then scored with the photo gate. HEIC uses heic-convert. TIFF uses sharp.</td>
          </tr>
          <tr>
            <td>Copy the figures</td>
            <td>Qwen2.5-3B-Instruct, in a Q4 size, running locally through llama.cpp on whatever machine is running this folder. It uses the GPU when the machine has one. Temperature is 0, and the answer has to fit a fixed JSON shape, so the same page text is read the same way. The first run downloads the weights into <code>models/</code>, about 2.1 GB. This is not a cloud API.</td>
          </tr>
          <tr>
            <td>Ledger, income, DTI, cash</td>
            <td>The engine. Addition, the monthly conversion, the ratio, and the comparisons with the cap and with cash to close. The model does not calculate these.</td>
          </tr>
          <tr>
            <td>Show the run</td>
            <td>The Next.js desk. On the official suite the log grows while the case is still going, including the model’s sentences for the page it is on.</td>
          </tr>
        </tbody>
      </table>
    </>
  );
}

function Gaps() {
  return (
    <>
      <h2>What this desk does not yet pin down</h2>
      <p>The decision itself stays in code. These are the places where a copied field is still trusted, or where a check the worksheet sounds like it ran was never performed.</p>
      <h3>Fields the model can still move</h3>
      <p>Dollar amounts are checked against the page. Several fields that change the math are not.</p>
      <p>The one-time flag is a yes or no from the model. When it is yes, bonus and overtime leave qualifying income. Nothing checks that the stub actually says one-time, discretionary, or spot. Pay frequency, the pay date, the account holder, and the account type (checking, savings, or other) are also taken as copied. Frequency is what turns a stub into a monthly figure. The pay date is the freshness window. The holder and the account type decide whose cash counts.</p>
      <p>A transaction amount has to be printed. The description does not, and the sign is checked as an absolute value, so a credit and a debit of the same dollars both pass. Descriptions are how the engine tells payroll from Zelle and how it finds a recurring debit the credit report missed.</p>
      <p>A pay figure of zero skips the “must be printed” check, so a bonus that is really on the stub can be copied as zero and disappear. The amount check is also a substring: it looks for <code>90.00</code> anywhere in the page, and the printed amount <code>6090.00</code> contains <code>90.00</code>, so a made-up $90 can survive. The model is shown the first 12,000 characters of the page, so a long statement can be cut off before the later rows.</p>
      <h3>Pages and file types</h3>
      <p>JPEG, PNG, HEIC, TIFF, a digital PDF, a scanned PDF, and a .docx are read. The model still sees recovered text, not the picture. A WebP, a GIF, an old .doc file, and a password-protected PDF are not read. A HEIC or TIFF that the converter cannot open is sent back the same way.</p>
      <p>A rendered scan is a new JPEG, and the photo floor measures that JPEG. A very small or blurry render still stops the file. A clean page saved as a highly compressed image can also fall under the bytes-per-pixel part of the floor. Several scanned pages are handed to the model as one block of text, so a file that is really many statements is still one reading.</p>
      <p>Inside a Word document, an embedded picture that misses the floor is left out when the document already has text. If the document is only that picture, the file is held. A picture in some other format, such as a Windows metafile, is left out.</p>
      <h3>Checks it does not run</h3>
      <p>The credit score, the income the borrower typed, and the assets they typed stay on the package. None of them is compared with a cutoff or with the verified figures. The number the model reports as its own confidence is logged. The floor that stops a file is the photo score computed in code.</p>
      <p>A Halcyon feed’s Schedule C net is used for a self-employed borrower. The W-2 wage rows in that same feed are stored and then ignored. Seasonal income comes from uploaded W-2 pages. The employee name on a W-2 or a paystub is not matched to a borrower before the wages count. Asset balances are matched: the holder has to be a borrowing applicant.</p>
      <p>A paystub whose net matches no payroll deposit is recorded as <code>ERR_PAYSTUB_ACH_DEPOSIT_MISMATCH</code>. That flag alone does not reject the file. The rejection in the official tampered case is the broken ledger, and the paystub mismatch is listed beside it. A stub that disagrees with a deposit, on a statement that still adds up, continues through income and DTI.</p>
      <p>The desk decides from the package it was given. It does not pull a credit report, order an appraisal, or run a title search, and it does not score identity fraud. A tradeline, a feed, or a page is used as it arrived.</p>
    </>
  );
}
