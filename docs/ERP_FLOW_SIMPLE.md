# How the ERP works, step by step

This is the working flow in plain words. The exact rules are in the second file: [ERP_RULES.md](ERP_RULES.md).

---

## 1. Ten small words

| Word | What it means |
|---|---|
| **ERP** | One computer notebook that the whole company shares. |
| **Paper / document** | One form in the app: a quotation, an order, a bill. |
| **Maker** | The person who writes the paper. |
| **Approver** | A **different** person who says yes or no. |
| **Save** | Keep the paper. For a quotation and an invoice, Save also makes it final. |
| **Submit** | "Please check my paper." |
| **Approve / Reject / Return** | "Yes." / "No, because …" / "Fix this and send it again." |
| **Posted** | Now it is real: stock has moved, or money is written in the accounts. |
| **Move Forward** | "My department is done. Next department, your turn." |
| **Plant / Unit** | One of the factory locations. |

---

## 2. Who works in it

| Person | What they do |
|---|---|
| Owner | Everything, including users and settings. |
| Administrator | Creates users and changes settings. Does not approve business papers. |
| Director, CFO, General Manager | Approve large amounts. The CFO looks after money. |
| Department Head | Second approval in the department. |
| Department Manager | First approval in the department. |
| Supervisor | Creates, edits and submits. Sees the department's work. Does not approve. |
| Employee | Creates and submits. Sees only their own papers. Does not approve. |
| Vendor | An outside supplier with limited access. |

Departments: Sales, Purchase, Warehouse, Production, Quality, Finance, Projects, Service, Maintenance, HR, Administration.

---

## 3. How a paper moves

### 3.1 Papers that are final on Save

**Quotation, Sales Invoice and Purchase Invoice** need no approval.

```
  Fill the form  -->  Save  -->  Final (invoices are also Posted)
```

* If something is missing (for example a price), the paper is kept as **Draft** and the screen says why. Correct it and Save again.
* A **saved quotation** is changed with **Revise**: open it, type a reason, press *Revise*, edit and Save.
* A **posted invoice** cannot be edited. A person with the *Cancel* right cancels it with a reason, and it is made again.

### 3.2 Papers that need approval

Customer PO, dispatch, purchase request, purchase order, goods receipt and most other papers.

```
  DRAFT --Submit--> PENDING APPROVAL --all approvers say yes--> APPROVED / POSTED
                          |
                          +--Reject (with reason)--> REJECTED --correct, submit again
                          +--Return (with reason)--> DRAFT
```

| Paper value | Who approves, one after another |
|---|---|
| below ₹50,000 | Manager |
| ₹50,000 or more | Manager → Head |
| ₹2,00,000 or more | Manager → Head → General Manager |
| ₹10,00,000 or more | Manager → Head → General Manager → Director (CFO for Finance) |
| no amount (for example a dispatch) | Manager |

The owner or administrator can change these amounts on the **Approval Matrix** screen.

* Nobody can approve their own paper.
* One person approves only one level of the same paper.
* If an approver is away, they can set a **delegation** (a stand-in for some dates).

### 3.3 Where to approve

* Left menu **Approval Center (Approve)**, or
* the **bell** at the top, then *"… needs your approval"*, or
* on a phone, the **Approvals** button in the bottom bar.

---

## 4. The whole journey

```
 CRM / Sales   Customer -> RFQ -> Quotation -> Customer says YES -> Customer PO
                  -> Customer Drawing -> Project Creation
                                  |
 Engineering   Drawing Control -> Technical Review -> Parts list (MBOM) -> Revision (ECR / ECN)
                                  |
 Planning      Capacity Planning -> Production Plan -> Work Order
                                  |
 Purchase      Request -> RFQ to vendors -> Vendor quotes -> Purchase Order -> Follow-Up
                                  |
 Stores        Goods receipt -> Incoming QC -> Heat No. -> Bin -> Material issue -> WIP -> Finished goods
                                  |
 Production    Step by step, plant by plant
                                  |
 Quality       Incoming QC -> Stage QC -> Final QC -> Customer Inspection -> QA Dossier
                                  |
 Logistics     Dispatch -> Packing -> Gate pass
                                  |
 Accounts      Sales Invoice -> Customer payment
                                  |
 Service       Installation, repair, warranty, yearly contract
```

---

## 5. Step by step

### 5.0 One-time set-up

| What | Who | Note |
|---|---|---|
| Plants (**Unit Master**) | Owner / Administrator | Address, state code, GSTIN. |
| Users and roles | Owner / Administrator | Give every approver an approval limit. |
| HSN codes | Finance | |
| Items | Warehouse | Each item needs its HSN code. |
| Warehouses | Warehouse | |
| Cost centre, company bank account | Finance | |
| Customers (**Customer Master**) | Sales | Add contact persons and compliance documents. |
| Credit limits | Sales | A customer with no limit can order any amount. |
| Suppliers | Purchase | Another person approves before you can buy. |
| Supplier bank account | Purchase | A second person verifies it before payment. |

### 5.1 RFQ: the customer asks for a price

**CRM / Sales → RFQ**

1. Choose the customer and contact person.
2. Add each part: Part No., description, quantity.
3. Upload the drawings and specification sheets (PDF, picture, Excel, Word, CAD; up to 10 MB each). The parts are typed by a person; the app does not read them from a drawing.
4. Before a quotation can be made from the RFQ, it needs the **engineering review** and the **finance review**.

Buttons on the row: **Qualify**, **Create Quotation**, **Create Project** (to start development early), **Won**, **Lost** (with a reason). *Won* is possible only after the customer accepts the quotation.

### 5.2 Quotation: our price offer

**CRM / Sales → Quotation** (or **Create Quotation** on the RFQ)

* **Costing:** open the quotation and press **BOM & Costing**. Type the parts list, or paste it from Excel. Choose the rates, press **Save & calculate**, then **Use as quotation rate**.
* **Save** makes the quotation final. No approval is needed.
* A quotation made from an RFQ starts as **Draft**, so you can check it. Press Save to make it final.
* **Customer format Excel:** the **Excel** button on the quotation's own row offers Sandvik, Atlas, Wirtgen, Steelcase q4 and Steelcase q5.
* Send it to the customer, then record the answer: **Accepted** (with their PO number) or **Refused** (with the reason).

### 5.3 Customer PO: the customer's order

**Customer PO**, or **Make customer PO** on the accepted quotation

Before it can be submitted:

* every line has an item from the Item Master,
* it matches the accepted quotation (item, quantity, rate, discount),
* the **Client PO number** is filled,
* the credit limit is enough (a manager can override with a reason),
* the customer is active.

The Sales Manager approves (and more levels by amount). The Client PO number then appears as the second column on the order's lists.

### 5.4 Customer Drawing Master

**CRM / Sales → Customer Drawing Master**

1. Add a record: drawing title, drawing number, revision, customer name (and part name or project code if known).
2. Attach the drawing file.

The drawing then appears in Engineering.

### 5.5 Project Creation and the CONWIP card

**CRM / Sales → Project Creation**

1. Every approved Customer PO is listed. Press **Create Project**.
2. Press **CONWIP Card**: dates, drawing number and revision, team, man-days, fabrication notes, quality remark.
3. **Save card**, then **Print / PDF**. The printed card travels with the drawings.
4. **Move Forward** on the card is done with the Owner or Administrator login.

### 5.6 Engineering

**Engineering** menu

| Page | What happens there |
|---|---|
| **Drawing Control** | Every customer drawing, with its files. |
| **Technical Review** | **Accept** a drawing, or **Reject** it with a reason. |
| **MBOM (Bill of Materials)** | The parts list for making one product. |
| **BOM & Material Approval** | Checks material needed against stock. |
| **ECR / ECN & BOM Revision** | The record of every change to a released BOM, with the reason. |

* A drawing with a **new revision** waits for review again.
* Project specification lines (**Projects → Engineering Specifications**) go **Draft → Submitted → Approved**. The approver is a person who did not write the line.

### 5.7 Planning

1. **Capacity Planning:** the work centres (machines and work stations) of each plant.
2. **Production Plan:** what to make and when.
3. **Work Order:** the job cards for the shop floor.

A parts list must be **released** before a plan or production order can be made for that item. The maker presses *Send for approval*; a manager presses *Release*.

### 5.8 Purchase

1. **Purchase Requisition:** anyone who needs material asks for it. The Purchase Manager approves.
2. **RFQ Management:** ask the vendors for prices.
3. **Vendor Quotations** and **Vendor Comparison:** record the prices, compare, and award.
4. **Purchase Orders:** order from the chosen vendor. If the material is for one customer order, choose it in the **Customer PO** box.
5. **PO Follow-Up:** note each follow-up: supplier, PO number, date, vendor's reply and promised delivery date.

### 5.9 Goods arrive and incoming check

**Goods Receipt / GRN** (also listed under Inventory)

1. The warehouse counts the material and submits the goods receipt.
2. For material tracked by batch, type the **heat number** as the batch number, for example `HEAT123:50`.
3. After posting, the material waits for quality. Nobody can use it yet.

**Incoming QC**

The quality person fills the readings against specification and tolerance. An approver then chooses:

| Choice | Result |
|---|---|
| Accept all | Stock becomes usable. A put-away task is made. |
| Accept part, reject part | Good stock is usable, bad stock is blocked. A rejection record is made. |
| Reject all | All blocked. Return to supplier. |
| Hold | Nothing moves. The quality and management heads are told. |
| Return | The sheet goes back to Draft with a comment. |

A reading outside tolerance turns red, and the sheet cannot be marked *Pass*.

**Stock** is kept by **Bin** and traced on **Heat No. Traceability**.

### 5.10 Production, plant by plant

Different plants can do different parts of one job. For example, one plant does laser cutting, another does bending and welding, and a third does powder coating and dispatch.

**Manufacturing → Plant / Unit Routing** (set up once per product family)

1. Use **Load template…**, or add steps one by one.
   * *Laser → Fabrication → Powder Coating*: laser cutting, bending, welding, finishing, in-process inspection, powder coating, inspection and dispatch.
   * *Fabrication: 8 operations*: cutting, rolling, fit-up, welding, NDT, machining, assembly, painting.
2. For each step choose the **plant**, and if wanted the department, work centre and hours.
3. Tick **QC** on steps that must pass quality. Press **Save Route**.

**Manufacturing → Multi-Unit Part Routing** (daily work)

1. **Assign Route to Job Card**, then **Start Route**.
2. Record the **good** and **scrap** quantity.
3. Press **Move Next Controlled Step**.
4. When the next step is in another plant, a **Material Transfer Note** is made. The receiving plant presses **Receive** before the job goes further.
5. After the last step, press **Complete Route**.

**QC hold:** a job on a QC step, or on NDT, cannot move until it is passed on **Stage QC**, under *Jobs on QC hold*.

**Shop Floor Dashboard** shows how many jobs stand at Cutting, Rolling, Fit-Up, Welding, NDT, Machining, Assembly and Painting.

**Production orders:** the order is released, material is issued from stores, job cards record good and rejected pieces, and finished goods are received. **Download production Excel (4 sheets)** on Production Orders, Production Plans or Rework gives Inward, outward, Rework and Board planning.

### 5.11 Quality before dispatch

| Stage | Page |
|---|---|
| Material arriving | **Incoming QC** |
| During manufacture | **Stage QC** |
| Finished product | **Final QC (PDI)** |
| Customer or their agency inspects | **Customer Inspection** |
| Certificates for the customer | **QA Dossier** |

### 5.12 Dispatch and invoice

1. **Dispatch → New Dispatch:** choose the order and warehouse, add vehicle or transporter, save and submit.
2. The dispatch is approved. Stock leaves the warehouse.
3. **Gate pass:** the gate team makes the outward pass and another person approves. Above ₹50,000 an e-way bill number is needed.
4. **Sales Invoices → New Invoice:** choose the dispatch and press **Create invoice**. It is posted at once.

* The same dispatch cannot be billed twice. A part dispatch gives a part invoice.
* The invoice is billed from the branch chosen at the top of the screen when the order and dispatch were made. It shows in the **Billed from** box.
* **Preview** shows the invoice; from there Print, PDF, Word or Email.

### 5.13 Supplier bill and payment

1. **Purchase Invoice:** choose the goods receipt, type the supplier's bill number, check the lines and **Save**.
2. The app compares the purchase order, the accepted goods and the bill.
   * **They match:** the bill is posted to accounts.
   * **They differ:** the bill is **on hold**. Correct it and save again, or a person with that right overrides with a reason and submits it.
3. Rejected goods: Finance raises a **debit note**, which is approved.
4. **Payment:** a payment proposal is approved by the Finance Manager (and Head by amount), then paid.

### 5.14 Customer payment and balances

* **Collections → New Receipt:** one receipt can settle several invoices, fully or in part.
* Open a Customer PO to see **Delivery pending**, **Billing pending** and **Payment pending** in percent.
* **Set-off:** when a company is both our customer and our supplier, make both invoices at full value, then use **Set off customer / supplier**. Only the difference is paid.

### 5.15 Returns and service

* **Sales Returns:** made from the invoice, approved by the Sales Manager. Returned goods wait for quality and are released by a stock status change.
* **Service:** ticket → visit → customer signature. Yearly contracts (AMC) are approved and activated. Warranty claims are inspected and settled.

---

## 6. Passing work between departments

```
 Move Forward --> SENT --Received--> RECEIVED --Accepted--> ACCEPTED --Move Forward--> next department
                   |                    |                       |
                 Recall              Return (reason)          Complete or Return (reason)
```

* Only the department that holds the paper can move it.
* A paper that is waiting for approval, rejected or still Draft (quotation) cannot be moved.
* Nothing moves by itself.
* **Open** on a hand-over shows the paper and its attachments, read only if you do not have the sender's screen.

---

## 7. HR, payroll, projects and assets

**HR and payroll**

* HR creates the employee and links the login.
* **Leave** and **expense claims** are approved by HR, never your own.
* **Salary:** Calculate → Lock (a different person) → Post to accounts → Bank file → Release payslips.

**Projects**

* **Project Budgets** are approved by a different person. A project cannot be activated without an approved budget.
* **Project Tasks** need a name, start date and due date.
* Each person enters their own weekly **timesheet**; a manager approves it.

**Assets and maintenance**

```
Asset Master -> Capitalisation -> Allocate / Transfer / Dispose
```

* An asset must be capitalised before it is allocated, transferred or disposed.
* A breakdown can be logged on any machine that is not disposed.

---

## 8. Quality problems

* **A sheet fails:** **Raise NCR**, then **Create CAPA** and fill the 8D stages.
* **A customer complains:** **Customer Complaint Record** → **Create CAPA**.
* **Rejected material:** **Rejection & Rework Management** shows rework, scrap and vendor return quantities.
* **Instruments:** **Calibration** works out the due date.
* **Excel** on a quality record gives a company sheet with Prepared by and Approved by.

---

## 9. "What happens if…?"

| What if… | Answer |
|---|---|
| I save a quotation with no price on a line? | It stays Draft. Enter the rate and Save. |
| I saved a wrong invoice? | Cancel it (with that right) and make it again. |
| The supplier's bill is bigger than what we accepted? | It goes on hold. |
| I approve my own paper? | Blocked. |
| I buy from a supplier who is not approved? | Blocked. |
| The customer owes too much? | The order is blocked until a manager overrides. |
| I use material before the quality check? | Blocked. |
| I move a job that is on QC hold? | Blocked until Stage QC passes it. |
| I move a job before the other plant has received it? | Blocked. |
| I send more than the customer ordered? | Blocked. |
| I plan production without a released BOM? | Blocked. |
| I cannot see a screen? | Your role or department does not have it. Ask the administrator. |
