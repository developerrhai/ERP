# How our ERP works, told like a story

*Written on 29-11-2026, updated on 14-12-2026, from the program code, tries on a local test copy, and the BA workflow PDF
(`docs2/RHAI_V40_A3_Continuous_Department_Workflow.pdf`).
The strict rules are in the second file: [ERP_RULES.md](ERP_RULES.md).*

---

## What is new in this update (December 2026)

### 14-12-2026: CRM and Sales are now one menu

There are only a few fixed customers and no separate sales team, so CRM and Sales are now one menu, **CRM / Sales**:

```
Customer Master -> RFQ -> Quotation (with BOM and costing) -> Customer PO -> Project Creation
```

| Area | What changed |
|---|---|
| Menu | Off the menu: Lead Management, Opportunity Management, Sales Pipeline, Follow-ups & Tasks, Meetings & Calls, Customer 360°, Customer Feedback, Lead Sources, the Sales work centre and Price Lists. Their old records are kept. |
| Names | *Sales Enquiries* is now **RFQ**. *Sales Quotations* is now **Quotation**. *Sales Orders* is now **Customer PO**. |
| Customer | **Division**, **Approved vendor code**, **Contact Persons** and **Compliance Docs**. |
| RFQ | Many parts on one request. Drawings and specification sheets are uploaded with it, including CAD files. |
| Quotation | New **BOM & Costing** sheet. |
| Customer PO | A **Linked quotation** box, and a PO number on each line if it differs. |
| Projects | New **Project Creation** page with the digital **CONWIP card**. |
| Lists | Customer and RFQ lists show the same things the Add form asks for. |

### 13-12-2026: Quality

These changes follow the four Quality (QMS) requirement papers.

| Area | What changed |
|---|---|
| Menu | **PDI Report** (was Final Quality), **Quality Dossier** (was Quality Certificates), **Rejection & Rework Management**, **Customer Complaint Record** (was Customer NCR). |
| Menu | **Supplier Quality** is now inside **Incoming Quality**. **Quality Inspections** is no longer listed. |
| Inspection sheets | New readings table with **Tolerance (-)** and **(+)**. **Prepared by** and **Approved by**. **Not applicable** tick boxes. **PO No.** and **Invoice / Challan No.** |
| Incoming lots | New **Hold** button. The seniors are told. |
| Priority | Removed from all Quality screens. |
| Excel | Quality records and lists download as a company sheet. |
| Problems | **CAPA** can be opened from a complaint or a rejection. **Raise NCR** from a failed sheet. |
| Calibration | **Calibration Date** and an automatic **Due / Expiry Date**. |
| Purchase | **Delivery Date** (the word *Expected* is gone). **Material Grade** on the item. |

### Up to 11-12-2026

| Area | What changed |
|---|---|
| Projects | Timesheets can be added, edited and submitted on screen. A project expense has a **Submit** button. The budget is typed under cost heads. |
| Messages | A refusal now names the box that is wrong. |

### Early December 2026

| Area | What changed |
|---|---|
| Sales | An enquiry or deal can be marked **Won** only after the customer accepts an approved quotation. |
| Hand-over | The receiving department can **open and read** the paper sent to it, with its attachments. |
| Projects | The project shows its sales order and Client PO. Each tab has its own view. |
| Design | Specification lines are now **Draft → Submitted → Approved**. Drafts can be edited or deleted. |
| Production | BOM buttons are **Send for approval** and **Release**. Engineering Change Orders is off the menu. |
| Quality | New pages **Quality Dashboard**, **Supplier Rating** and **Continuous Improvement**. Conformance NCR is off the menu. |
| Assets and Maintenance | Drafts can be corrected. A breakdown can be logged on a machine not yet capitalised. |
| Logistics and gate | Lists have **View** and **Edit**. A vehicle cannot be entered twice. |
| Messages | Projects and Service screens now show the real reason when something is refused. |

---

## 0. First, ten small words

| Word | What it means |
|---|---|
| **ERP** | One computer notebook that the whole factory shares. |
| **Paper / document** | One form inside the app: a quotation, an order, a bill. |
| **Maker** | The person who writes the paper. |
| **Checker / approver** | A **different** person who says yes or no. |
| **Submit** | "Boss, please check my paper." |
| **Approve** | "Yes. Go ahead." |
| **Reject** | "No." The boss must write why. |
| **Return** | "Almost. Fix this and send it again." |
| **Move Forward** | "My department is done. Next department, your turn." |
| **Stock** | Things kept in the store. |

**The golden rule: nobody says yes to their own paper.**

---

## 1. Who lives in this toy factory

```
                         OWNER  (sees everything, makes the users)
                           |
              Administrator (sets up users and settings, does NOT approve)
                           |
        Director        CFO (money)        General Manager
                           |
   ---------------- 11 departments ----------------
   Sales | Purchase | Warehouse | Production | Quality | Finance |
   Projects | Service | Maintenance | HR | Administration
                           |
      In every department:
      Department Head      (big boss of the department)
      Department Manager   (daily boss, first "yes / no")
      Supervisor           (team leader)
      Employee             (does the work)
                           |
                    Vendor / Supplier (outside helper)
```

| Person | What they can do, in one line |
|---|---|
| Owner | Everything. Still cannot approve their own document in the approval box. |
| Administrator | Creates users, changes settings. Cannot approve, post or cancel business papers. |
| Director | Sees and does almost everything. Says yes to very big amounts. |
| CFO | Looks after money, tax, sales and buying screens. Final yes for very big Finance amounts. |
| General Manager | Says yes to big amounts, in every department. |
| Department Head | Second yes in their department. |
| Department Manager | First yes in their department. |
| Supervisor | Creates, edits and submits. Sees the department's work. **No approve button.** |
| Employee | Creates and submits. Sees **only their own** papers. **No approve button.** |
| Vendor | Outside person with a very small door. |

---

## 2. The one machine every paper goes through

Learn this once. Almost every paper behaves the same way.

```
  DRAFT  --submit-->  PENDING APPROVAL  --all bosses say yes-->  APPROVED / POSTED
    ^                      |       |
    |                      |       +--REJECT (with reason)--> REJECTED --fix, submit again--+
    |                      |                                                                |
    +---RETURN (with reason) or the maker WITHDRAWS                                         |
    ^                                                                                       |
    +---------------------------------------------------------------------------------------+
```

**"Posted"** means it is now real: stock moved, or money written in the accounts.

### How many bosses? It depends on the money.

| Paper value | Who must say yes, one after another |
|---|---|
| below ₹50,000 | Manager |
| ₹50,000 or more | Manager → Head |
| ₹2,00,000 or more | Manager → Head → General Manager |
| ₹10,00,000 or more | Manager → Head → General Manager → Director (CFO for Finance papers) |
| no amount (like a dispatch note) | Manager |

(The owner or administrator can change these numbers on the **Approval Matrix** screen.)

### If / else

* **If** the boss says **Approve** → it goes to the next boss. After the last boss it becomes Approved (and books itself where needed).
* **If** the boss says **Reject** → they must write at least 10 letters of reason. Paper shows **Rejected**. Maker fixes it and submits again. The old history stays.
* **If** the boss says **Return** → reason needed. Paper becomes **Draft** again.
* **If** you try to approve your own paper → **blocked**.
* **If** you already approved level 1 → you cannot also approve level 2.
* **If** the last boss's money limit is smaller than the paper → **blocked**. A person with a bigger limit is needed.
* **If** nobody except you can approve → you cannot even submit. The app says *"Nobody other than you can approve level 1"*. Add a second person.
* **If** a boss is on leave → they set a **delegation** (a stand-in for some dates). The administrator can also reassign.
* **If** a boss sits on it for 48 hours → it is overdue and is escalated.

### Where is the Approve button?

Quotations, orders, bills and payments are approved in the **Approval Center** (address `/approvals`). The quotation screen itself has **no** Approve button.

Ways to get there:

1. Left menu **Approval Center (Approve)**, just above *Approval Inbox*. Typing *approval* in **Search menu** finds it.
2. Press the **bell** 🔔 at the top and click *"… needs your approval"*. The paper opens with **Approve / Reject / Return**.
3. The **All modules** page has an **Approval Center** button.
4. On a phone, the **Approvals** button in the bottom bar.

Setting the rules (who approves, from which amount) is explained in [ERP_RULES.md](ERP_RULES.md), section 2.

* **Approval Inbox** itself is for department hand-overs (section 4).
* No setting is needed: the default rules already name the Manager as the first approver. The person who made the paper never sees Approve.

### The bell

| What happens | Who gets a notice |
|---|---|
| Paper submitted | first-level approver |
| One level approved | next approver, and the person who submitted |
| Last level approved | the person who submitted |
| Move Forward | everyone in the receiving department (or the one manager chosen) |
| Receiving department accepts | the person who sent it |

The red number updates by itself. Opening a notice marks it read.

---

## 3. The whole journey in one picture

```
 Customer asks
      |
 [CRM / Sales]  RFQ -> Quotation -> Customer says YES -> Customer PO -> Project Creation
      |
 [Projects]   Design -> Drawing check -> Design frozen
      |
 [Production] Parts list (BOM) -> What is missing?
      |                                   |
      | (we have it)                      v  (we do not have it)
      |                    [Purchase] Ask to buy -> Compare prices -> Purchase Order
      |                    [Warehouse] Goods arrive (GRN) -> kept aside
      |                    [Quality]   Check: good or bad?
      |                    [Finance]   Supplier bill -> match -> pay
      v                                   |
 [Production] Make it  <------------------+
      |
 [Quality]    Final check (PDI Report)
      |
 [Warehouse]  Dispatch note -> truck goes out (gate pass)
      |
 [Finance]    GST invoice -> customer pays
      |
 [Service]    Install, repair, warranty, yearly contract
```

---

## 4. Passing work from one department to the next (Move Forward)

Think of passing a parcel.

```
 Move Forward --> SENT --Received--> RECEIVED --Accepted--> ACCEPTED --Move Forward--> next department
                   |                    |                       |
                 Recall              Return (reason)          Complete  or  Return (reason)
              (sender takes it back)  (goes back to sender)
```

| Button | Who can press it | What happens |
|---|---|---|
| Move Forward | Only the department that holds the paper | Next department gets it as *Sent*. |
| Recall | Sender, only before it is received | Parcel comes back. |
| Received | Receiving department | "I got it." |
| Accepted | Receiving department, after Received | "It is my job now." |
| Return | Receiving department, with a 10-letter reason | Goes back to the sender to fix. |
| Complete | Holding department | Journey of this paper is finished. |

**If / else**

* **If** the paper is waiting for approval → **cannot** Move Forward.
* **If** the paper was rejected → **cannot** Move Forward.
* **If** a quotation is still Draft → **cannot** Move Forward.
* **If** another department holds it → you cannot move it.
* Nothing moves by itself. A person must press the button.

**Reading what was sent to you**

Press **Open** on the hand-over. If you do not have the sender's screen (for example Projects receiving a Sales Order),
a **read-only view** opens with the main details, the lines and the attached files to download. You cannot change it,
and a department that was not part of the hand-over cannot open it.

**Department Mail** is open to every department. Mail addressed to *Logistics* reaches the **Warehouse** department.

---

## 5. The journey, step by step

Legend: **Does** = who works. **Yes/No by** = who decides.

### Step 0 — Fill the shelves of the notebook first (one time)

| Thing | Who makes it | Note |
|---|---|---|
| Users, one per role | Owner / Administrator | Give every approver a money limit. |
| Plant state code | Owner / Administrator | Needed to calculate GST. |
| HSN codes | Finance | A fresh database has none. |
| Items (what we buy and sell) | Warehouse | Item needs its HSN code. A *Raw Material* item can also name its supplier. |
| Stores (warehouses) | Warehouse | |
| Cost centre, company bank account | Finance | |
| Customer (**Customer Master**) | Sales | Usable at once (a setting can ask for approval). Add the contact persons and the compliance papers on the customer's own row. |
| Credit limit | Sales | The first limit applies at once. A new customer with **no limit** can order any amount. |
| Supplier | Purchase | **Needs approval** by another person before we can buy. |
| Supplier bank account | Purchase | A **second person** must verify it before payment. |

### Step 1 — RFQ (the customer asks for a price)

* **Does:** Sales person, on **CRM / Sales → RFQ**.
* Choose the customer and the contact person. Add each part: **Part No.**, **description**, **quantity**. Choosing it from the Item master is optional here.
* Upload the **customer drawings** and **specification sheets** (PDF, picture, Excel, Word, `.dwg`, `.dxf`, `.step`; up to 10 MB each).
* The app **does not read** the drawing. A person looks at it and types the parts.
* Buttons on the RFQ row: **Qualify**, **Create Quotation**, **Create Project** (to start development early), **Won**, **Lost** (write why).
* **If** you mark it **Won** before the customer accepts an approved quotation → blocked. The message says which step is missing.

### Step 2 — Quotation (our price offer)

* **Does:** Sales employee presses **Create Quotation** on the RFQ (or **Quotation → New Quotation**), then submits it. Every part of the RFQ becomes one line. The app asks for the GST %.
* **Price from costing (before you submit):** open the quotation and press **BOM & Costing**.
  1. You see the RFQ drawings. Type the parts list (**＋ Add row**), or press **Paste from Excel** and paste the rows with their heading row. The parts list is for **one piece** of the quoted line.
  2. Choose the **Rates** (*Standard*, *Atlas*, *Sandvik* or *Wirtgen* format). Change a rate if needed.
  3. Press **Save & calculate**. You see the cost part by part and the final quoted cost.
  4. Press **Use as quotation rate**. It works only while the quotation is **Draft** or **Rejected**.
* The second tab, **Internal review (Engineering & Finance)**, is where a request is checked inside the company.
* **Yes/No by:** Sales Manager (and more bosses if the amount is big).
* **Excel in the customer's format:** **CRM / Sales → Quotation** → the **Excel** button on the quotation's own row → choose **Sandvik**, **Atlas**, **Wirtgen**, **Steelcase q4** or **Steelcase q5**. (The *Excel* button at the top of the page only downloads the list.) These formats do **not** take their figures from the **BOM & Costing** sheet.
* **If Approved** → send it to the customer.
  * **If customer says YES** → record *Accepted* with their purchase-order number.
  * **If customer says NO** → record *Refused* and the reason. No order can be made from it.
* **If Rejected** → fix price or terms, submit again.
* **If Returned** → add what the boss asked, submit again.

### Step 3 — Customer PO (the customer's order, our sales order)

* **Does:** Sales employee presses **Make customer PO** on the accepted quotation (one order per quotation). It can also be typed directly and tied to the quotation in **Linked quotation**.
* **Before that:** every line must have an item from the Item master. A new part must be added to the Item master first and chosen on the line.
* A line that belongs to another PO number can carry its own **PO no.**
* **Check 1:** it must match the accepted quotation (same item, quantity, rate, discount). **Else** blocked: revise the quotation.
* **Check 2:** credit limit. *Old unpaid money + open orders + this order* must fit. **Else** blocked until a manager gives a **credit override** with a reason.
* **Check 3:** customer must be active and approved.
* **Check 4:** the **Client PO number** must be filled. **Else** the order cannot be submitted.
* The Client PO number then shows as the **2nd column** on sales, dispatch, invoice, money, purchase, production, quality and transport lists.
* **Yes/No by:** Sales Manager (and more by amount).
* **If Approved** → Projects and Production can start.

### Step 3A — Project Creation and the CONWIP card

* **Does:** Sales, on **CRM / Sales → Project Creation**. Every approved Customer PO is listed there.
* Press **Create Project**. **If** a project was already started from the RFQ → the same project is linked, not a second one.
* Press **CONWIP Card** and fill it: dates, drawing number and revision, team, man-days, fabrication notes, quality remark. The RFQ drawings are shown below it.
* **Save card**, then **Print / PDF** (format **SAI/CONWIP/01**). The printed card travels with the drawings.
* **Move Forward** sends the project on. Today use the Owner or Administrator login for this (section 9).

### Step 4 — Design (Projects)

* **Does:** Projects team prepares the specification, drawings and documents.
* **Specification lines** (**Engineering Specifications**): *Add* → the line is **Draft** → **Submit** → **Submitted** → **Approve**.
* While it is **Draft** → **Edit** or **Delete** it.
* **Yes/No by:** a person with approve rights (Projects Manager or Head) who did **not** write it.
* **If** it is wrong → the checker presses **Send back** → it is Draft again → correct and submit.
* **Once Approved**, a line is locked. The screen has no *Revise* button yet (section 9).
* **Gates** (**Project Stage Gates**): **If** the project has no gates → choose a gate template first. Then start and submit them one by one.

### Step 5 — Parts list and plan (Production)

* **BOM** = recipe: "1 bracket needs 2 kg steel".
* **Does:** Production employee writes the BOM and presses **Send for approval**.
* **Yes/No by:** Production Manager presses **Release**. **If** the manager wrote it → another approver (Head) releases it. **If** rejected → back to Draft.
* The **routing** (which machine, which step) is released the same way by a manager.
* **If** the item has no **released** BOM → no production plan or production order can be made for it. The screen says so as soon as the item is chosen.
* Planning finds what is missing → go to Step 6. **If** nothing is missing → jump to Step 11.

### Step 6 — Purchase request ("please buy")

* **Does:** anyone who needs material, for example the Warehouse employee.
* **If** the unit typed on a line is not one the item can be counted in → the request cannot be saved. Use the item's own unit.
* **Yes/No by:** Purchase Manager (and Head for ₹50,000 or more).
* **If Rejected** → change quantity or reason, submit again.

### Step 7 — Ask suppliers and compare

1. Purchase **Supervisor** turns the request into an **RFQ** ("send us your price") and picks suppliers. Manager approves it. **Manager issues it.**
2. Supplier prices are typed in as **supplier quotations** and approved.
3. A **comparison** sheet is made and approved. **Manager awards** the winner and writes why.

### Step 8 — Purchase order (we order)

* **Does:** Purchase Supervisor makes it from the comparison and chooses the delivery store.
* **Yes/No by:** Purchase Manager → Head (by amount).
* **If Rejected** → nobody can receive goods against it. Fix and submit again.
* **If Approved** → supplier sends the goods.
* **Bought for a customer's order?** Choose it in the **Customer PO** box (optional). The lists then show the Client PO beside the supplier PO.

### Step 9 — Goods arrive (GRN) and incoming check

* **Does:** Warehouse counts and writes the **GRN** (goods receipt) and submits it.
* **Yes/No by:** Purchase Manager (and Head by amount).
* **If** the PO is not approved → cannot receive.
* After posting, goods sit in the **"waiting for quality check"** corner. Nobody can use them yet.

**Quality check** (menu **Incoming Quality**)

* A sheet is made by itself when goods arrive. It can also be added with **Add Incoming RM Sheet**.
* **Does:** Quality employee fills the sheet and submits it.
* **Must be filled:** Supplier, Item, Invoice / Challan No., at least one check line, and a reading on every line.
* **Readings:** type the **Specification** and the **Tolerance (-)** and **(+)**. A reading outside that range turns **red**.
  * **If** any reading is out of range → the sheet **cannot** be marked *Pass*.
* **Result on the sheet:** *Pass*, *Fail*, *Conditionally Accepted* or *Accepted Under Deviation*. The last two need a written reason.
* **Yes/No by:** a person with approve rights on the screen (Quality Manager or Head). The warehouse **cannot** pass its own goods.

The approver then chooses one of these:

| Choice | What happens |
|---|---|
| Accept all | Goods go to usable stock. Put-away task is made. |
| Accept some, reject some | Good ones to usable stock. Bad ones **blocked**. A rejection record is made. Reason needed. |
| Reject all | All blocked. Rejection record. Return to supplier. |
| **Hold** | Nothing moves. The Quality Head, MR and General Manager are told. Decide later. |
| **Return** | The sheet goes back to Draft with a comment. |

* **If** the sheet says *Fail* → the accepted quantity must be 0.
* Accepted + rejected must be exactly the quantity of the lot.

The Quality Manager can also decide on the goods-receipt screen. The inspection sheet then closes by itself.

**Supplier first samples (ISIR):** inside **Incoming Quality**, choose **Supplier ISIR Report**.

**While making the product (menu In-Process Quality):** the sheet needs Part, Instrument and Operation.

### Step 10 — Supplier bill and payment (Finance)

1. Finance employee types the supplier's bill. Its **Customer PO** box is filled from the purchase order and may be changed.
2. The app compares **three papers**: purchase order, goods received and accepted, and bill.
   * **If they match** → submit.
   * **If not** (billed 200, accepted only 190) → **On hold**. Correct the bill, or a person with that right overrides with a reason.
3. **If** the same bill number comes twice → blocked.
4. **Yes/No by (today):** Purchase Manager → Head. Then it is booked in accounts.
5. For rejected goods, Finance makes a **debit note** ("we owe you less"). The supplier must be **approved**. Finance Manager approves.
6. **Payment:** Finance employee makes a payment proposal → Finance Manager → Finance Head (by amount). For several bills at once: **Accounts Payable → Pay chosen bills**, or **Bank Book → ＋ New Entry → Pay a supplier (against bills)**.
   * **If** the supplier bank account is not verified by a second person → payment blocked.
   * **If** all is fine → Manager pays. Bill shows **Paid**.

### Step 11 — Make the product (Production + Quality + Maintenance)

1. Production employee creates the **production order**.
2. Manager **releases** it. A high-value order waits for approval, and its maker cannot approve it.
3. Material is **issued** from the store. **If** stock is short or not quality-passed → blocked.
4. Workers finish each **job card** (good pieces, rejected pieces).
5. If work moves between units, the sending unit sends a **transfer note** and the next unit receives and accepts it.
6. **If** a machine breaks → Maintenance raises a work order (section 7A).
7. Finished goods are **received**. They wait for the final check.
8. Order is **closed**.

**The factory's Excel (4 sheets: Inward, outward, Rework, Board planning):** press **Download production Excel (4 sheets)** on the first tab of **Production Orders**, **Production Plans** or **Rework**. The sheets are filled from what is typed on those screens.

### Step 12 — Final quality check (menu **PDI Report**)

* Quality employee fills the sheet (Customer, Part, at least one check line with readings) and submits.
* **PO No.**, **Invoice No.**, **Sample Qty** and **Produced / Dispatch Qty** have their own boxes. The challan number and customer number boxes are gone from new sheets.
* Quality Manager decides.
  * **Accepted** → ready to dispatch.
  * **Rejected** → blocked, rejection record, rework or scrap, then check again.

### Step 13 — Send to the customer

1. Sales employee makes a **dispatch note** from the approved order. Never more than what is still pending.
2. **Yes/No by (today):** Sales Manager. (The BA PDF says Warehouse. See section 9.)
3. **If** goods are not quality-passed → approval fails with "not enough usable stock".
4. On approval the stock leaves the store.
5. **Gate pass:** gate team makes an outward pass for the dispatch. Another person approves. At exit: quantity cannot be more than dispatched; above ₹50,000 an **e-way bill** number is needed.
6. The same inward vehicle cannot be entered at the gate twice.

### How a new invoice is made

The invoice is **not** made by itself, and it cannot be made before the goods are sent.

1. **Customer PO** is Approved.
2. **Dispatch** → *New Dispatch* → choose the order and the warehouse → add vehicle or transporter → *Save draft* → *Submit*.
3. The dispatch is **approved**. The stock goes out and it shows **Posted**. (No stock in that warehouse → approval is refused.)
4. **Sales Invoices** → *＋ New Invoice* → choose the dispatch → *Create invoice*.
5. *Submit* → approval → **Posted**. Now it is booked in the accounts and can be printed or emailed.

**Which branch bills it?** The branch chosen **at the top of the screen** when the order and dispatch were made. *New Invoice* and the invoice show it in a **Billed from** box. It cannot be changed on the invoice. To bill from another branch, select that branch first; its users, store and stock must be set up.

A part dispatch gives a part invoice. A finished order with no posted dispatch has no invoice.

### How the invoice looks and how to share it

On **Sales Invoices** press **Preview**. You see the real invoice. From there: **Print**, **Download PDF**, **Download Word**, **Email invoice**. The email carries the same invoice as a file.

| Customer | Invoice you get |
|---|---|
| Normal customer | Blue **Tax Invoice** with CGST + SGST (same state) or IGST (other state) |
| SEZ or overseas customer, no tax | Black-and-white invoice with the "without payment of tax" sentence, LUT number and "IGST forgone" |

* A **draft** invoice is stamped *DRAFT - NOT A TAX INVOICE* and has no signature.
* The IRN appears only if an e-invoice number is saved. The QR code also needs the **signed QR code text** typed with it (**Tax → E-Invoice**).
* An e-way bill, if saved, adds a second page with its details. It is not the government's own printout.

**Fill these once, or the invoice has gaps:**

| Where | What |
|---|---|
| System Setup → Letterhead | Company name, GSTIN, PAN, signature/stamp picture, LUT number and dates |
| System Setup → **Unit Master** → *Edit* | Each branch's address, city, state code, pincode and GSTIN. The page marks what is not filled |
| Customer → Edit | Billing address, shipping address, vendor code |
| Item / order line | HSN code. For long specifications, separate lines with ` \| ` |

### Step 14 — GST invoice and money

1. Make the invoice **from the posted dispatch**. The same dispatch cannot be billed twice, and a fully billed dispatch is no longer offered.
2. GST: same state → CGST + SGST. Other state → IGST.
3. **Yes/No by (today):** Sales Manager → Head. (The BA PDF says Finance Manager.)
4. **If Approved** → booked in accounts. **If Rejected** → fix and submit again.
5. Finance Manager records the money received: **Collections → ＋ New Receipt** (one receipt can settle several invoices, fully or in part) or **Bank Book → ＋ New Entry → Received from a customer (against invoices)**. Invoice shows **Part paid** or **Paid**.

### Watching one Client PO go from 100% to 0%

Open a Customer PO and press **View**. You see three "still pending" numbers and every entry that reduced them.

| Entry | Delivery pending | Billing pending | Payment pending |
|---|---|---|---|
| New order | 100% | 100% | 100% |
| Send half the goods | **50%** | 100% | 100% |
| Bill that half | 50% | **50%** | 100% |
| Customer pays that bill | 50% | 50% | **50%** |
| ...a quarter more, then the last quarter | 25% then 0% | 25% then 0% | 25% then 0% |

One Client PO = one sales order, with as many dispatches, invoices and payments as needed.

### Same company is our customer AND our supplier (set-off)

Example: they gave us material worth ₹30 and bought our product worth ₹50.

1. Make the supplier bill for **₹30** (full value).
2. Make our sales invoice for **₹50** (full value).
3. Finance presses **⇄ Set off customer / supplier** (on Accounts Receivable, Journal Entries or Accounts Payable) and adjusts ₹30.
4. Result: the customer has to pay only **₹20**. We pay nothing.

Do **not** make a single ₹20 invoice: the tax law needs the full sale and the full purchase on paper.
Both are treated as the same company when they are linked by hand, or have the same GSTIN or PAN.

### Step 15 — Customer sends goods back

1. Sales makes a **sales return** from the invoice. **If** the quantity is more than sold → blocked.
2. Sales Manager approves. Customer gets credit.
3. Returned goods wait in the quality corner. **No inspection sheet is made for them.** After checking, the Warehouse Manager releases them with a **stock status change**.

### Step 16 — Service after sale

| Paper | Path |
|---|---|
| Ticket (customer complaint) | New → Assigned → In progress → (paused: waiting for customer or parts) → Resolved → Closed. A clock watches the promised time. |
| Visit | Start travel → Check in → use issued spare parts → Customer signs → Completed. |
| Yearly contract (AMC) | Draft → **Approve** → **Activate** → money counted month by month. Cannot activate before approval. |
| Warranty claim | Pending → Inspect → Approved or not → Claim from supplier → Settle (needs approve right). |

---

## 6. People things (HR and Payroll)

**First:** HR creates the employee record and **links it to the person's login**. HR cannot link their own login.

### Leave

* Person applies for **their own** leave (today only HR-department people can open the screen, see section 9).
* HR Manager says:
  * **Approve** → days are taken from the balance. **If** balance is too small → blocked.
  * **Reject** → reason needed. The person can see it.
* The HR Manager's own leave → the HR Head decides.

### Expense claim

* Write the claim → submit.
* HR approves → booked in accounts. HR rejects → reason shown; make a new claim.
* Never your own.

### Salary

```
Calculate -> Lock (a different person than the creator) -> Post to accounts -> Bank file -> Release payslips
```
Payslips can be released only after Lock. An employee sees only their own payslip.

---

## 7. Projects time

* **From the enquiry:** a project made from an enquiry stays linked to its quotation and sales order. The project list shows the **Sales Order / Client PO**. If no contract value was typed, the order value before GST is shown.
* **Customer Projects tabs:** *Scope & Milestones* and *Team & Roles* (one project at a time), *Budget & Cost*, *Risks & Issues*, *Project Health*, *Analytics*, *Calendar*, *Documents*.
* **Risks & Issues** are automatic warnings (past the end date, no approved budget, over budget, on hold). Nothing is typed there.
* **Tasks:** add them in **Project Tasks** (choose the project → name, start date, due date → *Add task*). A **subtask** needs a task to sit under, so add the task first.
* A person writes **their own** weekly hours → submit.
* Manager approves (the labour cost is booked) or rejects with a reason. Never their own.
* Project budget and expense: approver must be a different person (the owner is the one exception).
* **Budget:** add it in **Project Budgets** (it starts as *Draft*) → a Projects Manager or Head, or a higher boss, presses **Approve** on that row.
* **If** the project has no approved budget → it **cannot** be activated.

---

## 7A. Machines and other assets (Assets and Maintenance)

```
Asset Master (add it) -> Capitalisation (send -> approve -> post) -> Allocate / Transfer / Dispose
```

* **If** the asset is not capitalised yet → it **cannot** be allocated, transferred or disposed.
* **If** a machine breaks, even before it is capitalised → Maintenance can still log the breakdown.
* A draft capitalisation, transfer, disposal or asset maintenance entry can be edited until it is sent for approval (or again after rejection).
* A planned maintenance job can be corrected until it is waiting for approval or approved. Whoever raised **or changed** it cannot approve it.

---

## 7B. Quality problems and Quality papers

**A sheet fails**

```
Failed sheet --> Raise NCR --> Create CAPA --> fill the 8D stages
```

* **Raise NCR** shows on a failed or rejected Incoming, In-Process or PDI sheet, for people who may add an NCR. It fills in the part, the defect and the numbers.
* The NCR list opens from the link shown after raising. That list is not on the menu.

**A customer complains** (**Customer Complaint Record**)

* Choose the customer, write the **Problem Description** and the **Containment Action**.
* The complaint number is made by itself. A person with edit rights may type their own. The same number cannot be used twice.
* Open the record → **Create CAPA**. Pressing it again opens the same CAPA.

**Rejected material** (**Rejection & Rework Management**)

* The list shows **Rework Qty**, **Scrap Qty** and **Vendor Return Qty**.
* A person can ask to **rework** (cancel) a rejection, with a reason. **Another person** decides. The Quality Head, MR or an administrator can do it in one step.
* **If** a scrap or rework entry already exists for it → cancel that entry first.
* This changes the record only. It moves no stock.

**Certificates** (**Quality Dossier**)

* Make the certificate. A **different** person releases it. Only then can it be given to the customer.

**Measuring instruments** (**Calibration**)

* Add the instrument with its **Calibration Date** and frequency in months. The **Due / Expiry Date** is worked out.

**Excel**

* The Excel button on one record gives a company sheet: plant address, tables with borders, Prepared by and Approved by. The logo appears when it is uploaded in the letterhead.
* **PDI Report** and **ISIR** sheets show format number **SAI/QA/F/14**. Other sheets show a number only if one is typed on the form template.
* Exporting a whole list needs the **export** right. An Employee does not have it by default.

---

## 8. "What happens if...?"

| What if... | Answer |
|---|---|
| I approve my own paper? | Blocked. |
| I reject without a reason? | Blocked. |
| My boss rejects? | Read the reason, fix, submit again. |
| I buy from a new supplier today? | Blocked until the supplier is approved. |
| The customer already owes too much? | Order blocked until a manager overrides with a reason. |
| The truck brings less than ordered? | Receive what came. The order stays partly open. |
| The goods are bad? | Blocked stock, rejection record, debit note or return. |
| The bill is bigger than what we accepted? | On hold until corrected or overridden. |
| I try to use goods before quality check? | Blocked. |
| I send more than the customer ordered? | Blocked. |
| I bill the same dispatch twice? | Blocked. |
| I hand over a paper that is not approved? | Blocked. |
| I make a Customer PO and a line has no item? | Blocked. Add the part to the Item master and choose it on the quotation line. |
| I want a project for a PO that is not approved? | It is not listed on **Project Creation** until it is approved. |
| I mark an RFQ Won with a draft quotation? | Blocked. Get it approved and record *Customer accepted*. |
| I plan production for an item without a released BOM? | Blocked. Send the BOM for approval and get it released. |
| I approve a specification that was not submitted? | Blocked. |
| I mark a sheet *Pass* with a reading out of range? | Blocked. Choose *Fail* or *Conditionally Accepted*. |
| I am not sure about an incoming lot? | Press **Hold**. No stock moves and the seniors are told. |
| I fill a quality sheet and I also have approve rights? | The app **lets** you decide your own sheet (see section 9). |
| I release a certificate I made myself? | Blocked. |
| I allocate an asset that is not capitalised? | Blocked. Capitalise it first. |
| I am the only manager and I made the paper? | Cannot submit. A second person with the Manager role is needed (a Head does not fill level 1). |
| I cannot see a screen? | Your role or department does not have it. Ask the administrator. |

---

## 9. Where today's app is different from the BA PDF

These are **not fixed**. The owner must decide.

| # | BA PDF says | App today |
|---|---|---|
| 1 | Finance Manager approves the GST invoice | Sales approves. **One setting changes it** (see ERP_RULES, section 6). Tested: works. |
| 2 | Warehouse (dispatch manager) approves the delivery note | Sales approves. Same one setting. Tested: works. |
| 3 | Finance gives "commercial clearance" before the sales order; a Finance **hold** blocks design and production | No such step. Only the automatic credit-limit check. |
| 4 | Gate-out needs the correct tax invoice | Gate pass checks the dispatch, quantity and e-way bill number. It does **not** ask for the invoice. |
| 5 | Stock leaves at gate-out | Stock leaves when the dispatch note is approved. |
| 6 | Dispatch plan approved by Sales **and** Warehouse | One approval chain from one department. |
| 7 | A return or rejection carries a responsible person and due date | Reason is required; the hand-over gets a 2-day due date. |
| 8 | Automatic e-mails to departments | In-app alerts exist. Real e-mail needs the mail service to be set up. |

Also good to know:

* Employees outside HR cannot open the leave and self-service screens.
* A supplier price can be typed against an RFQ that is not yet issued.
* Buttons such as "+ New" on service tickets and AMC, and "Download report" on visits, are only placeholders.
* A project expense can be submitted, but it has no **Approve** button on its screen yet.
* An inspection sheet has no "different person" check: whoever filled it can also decide it, if their role has approve rights.
* Both plants use the same inspection sheets until a separate form is published for a plant (**Inspection Plans**).
* The **Quality Dossier** holds certificates only. Collecting all dispatch papers (PO, PPAP, drawing, test reports) in one place is a later phase. So is image-based inspection.
* An **approved** specification line has no **Revise** button on the screen.
* **Engineering Change Orders (ECN / ECO)** and the Engineering work centre and inbox were taken off the menu in December 2026, so there is no menu step for a change after the design is frozen.
* There is no risk register: the project *Risks & Issues* tab shows automatic warnings only.
* *Logistics* is not a separate department: its people and mail belong to Warehouse.
* The **CONWIP card** opens only from **Project Creation**. Projects and Production people do not have that page, so give them the printed card.
* **Move Forward** on the CONWIP card is expected to be refused for a Sales login (*"Only the department that owns this record can send it on"*). The Owner or Administrator can do it. This needs a fix.
* The printed CONWIP card shows the company name in letters, not the logo.
* The app does not take any data out of a drawing. Parts are typed or pasted.
* Please confirm on which amounts each costing percentage (overhead, profit, ICC, packing, assembly) should apply. See ERP_RULES, section 8B.

---

## 10. The test users (local test copy only)

One login per role was created in the local test database `rhai_erp_e2e`:

* `owner`, `admin`, `director`, `cfo`, `gm.user`, `qhead`, `mr.user`, `vendor`
* for each of `sales`, `purchase`, `warehouse`, `production`, `quality`, `finance`, `projects`, `service`, `maintenance`, `hr`:
  `<department>.head`, `<department>.manager`, `<department>.supervisor`, `<department>.employee`

Limits used: Manager ₹50,000 · Head ₹2,00,000 · General Manager ₹10,00,000 · Director and CFO ₹10,00,00,000.
Passwords are not written in this file. Running the automated browser tests **resets** that database.

---

## 11. How much of this was really tried

| Tried live on the local test copy, with one user per role | Read from the code, not walked end to end |
|---|---|
| Setup, lead, quotation (approve/reject/return), customer yes/no, order, credit limit | ECN screens (walked on 20-11-2026; now off the menu) |
| Purchase request to payment, incoming quality, three-way match, debit note | Maintenance work orders |
| BOM, routing, production order, material, job card, finished goods, final quality | Payroll run |
| Dispatch, invoice, receipt, return | Gate pass exit |
| Move Forward, Received, Accepted, Return | Project expense and timesheet approval |
| HR link, leave, expense claim; Service screen access | Service ticket, visit, AMC and warranty life cycle |
| 13-12: inspection sheets, Hold and its alert, decision, complaint, CAPA, Excel downloads, menus by role | 13-12: certificates, rework requests, purchase screens and form templates on screen; real e-mail |
| 14-12: one CRM / Sales menu, customer contacts and documents, RFQ with a drawing, quotation, costing, customer yes, Customer PO, Project Creation, CONWIP card and print (sample data) | 14-12: Move Forward of the project, the new screens with each role, the costing screen after its last change |

The December 2026 changes (Won rule, hand-over view, project budget, specifications, gates, and the Maintenance,
Quality, Logistics and Asset fixes) were checked by running the program's functions on a local copy, **not by clicking
every screen**. The project changes of 10-12-2026 were not walked through again for this document. Please include them in user testing.
