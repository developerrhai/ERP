# ERP rule book

The story version is in [ERP_FLOW_SIMPLE.md](ERP_FLOW_SIMPLE.md). Most numbers below are standard settings that an administrator can change.

---

## 1. Roles

| Role | Level | Departments | Records seen | Standard rights |
|---|---|---|---|---|
| Super User (owner) | 99 | all | all | everything |
| Administrator | 95 | all | all | everything except approve, post, cancel |
| Director | 90 | all | all | everything except control settings |
| CFO | 80 | Finance, Tax, Sales, Procurement, BI, Executive | all | everything there except delete and control settings |
| General Manager | 70 | all | all | everything except delete and control settings |
| Department Head (Quality Head / MR for quality) | 60 | own | own department | everything except control settings |
| Department Manager | 50 | own | own department | everything except control settings and import |
| Supervisor | 30 | own | own department | view, add, edit, submit, export, print |
| Employee | 10 | own | own records only | view, add, edit, submit, print |
| Vendor | 5 | own | own records only | view, add, edit, submit, print |

* **R-01** A new custom role starts with view, add, edit and submit. Check its rights before giving it to anyone.
* **R-02** Administration screens are closed to every role below level 95.
* **R-03** A right works only on screens of the person's department.
* **R-04** Everyone in a department can see that department's approval requests in the Approval Center.
* **R-05** Department Mail is open to every department. Mail to *Logistics* reaches the Warehouse.
* **R-06** The Quality Head, the MR and the head of Quality have every action on Quality screens.

### Which department sees which screens

| Department | Screen families |
|---|---|
| Administration | all |
| Sales | Executive, CRM / Sales, Service, Communication, BI, AI |
| Purchase | Executive, Procurement, Inventory, Warehouse, Logistics, BI, AI |
| Finance | Executive, Finance, Tax, Sales, Procurement, BI, AI |
| HR | Executive, HRMS, Payroll, Documents, BI, AI |
| Production | Executive, Engineering, Manufacturing, Inventory, Warehouse, Quality, Maintenance, BI, AI |
| Quality | Executive, Quality, Engineering, Manufacturing, Procurement, BI, AI |
| Maintenance | Executive, Maintenance, Assets, Inventory, BI, AI |
| Warehouse | Executive, Inventory, Warehouse, Logistics, Sales, Procurement, BI |
| Projects | Executive, Projects, Assets, Service, BI |
| Service | Executive, Service, Assets, Logistics, CRM, BI |

---

## 2. Who can see and edit what

A person can edit a record only if all four are yes:

1. The **role** has the Edit right (Permission Master).
2. Edit is switched on for that **screen** (System Controls).
3. The person can see that **record** (scope, department, plant).
4. The record's **status** is still open (section 3).

| To change | Screen | Address |
|---|---|---|
| What a role may do, and its scope | Permission Master → Role Permissions | `/m/admin-permissions` |
| A different right for one module | Same tab, Family overrides | `/m/admin-permissions` |
| Which modules a department sees | Permission Master → Department Access | `/m/admin-permissions?tab=access` |
| Add, Edit, Delete or Export off for one screen, for everyone | System Controls | `/m/admin-settings/controls` |
| A person's role, department, plants, approval limit | User Master → Edit | `/m/admin-users` |
| A new role | Role Master → Add Role | `/m/admin-roles` |
| What one person can really do, and why | User Master → Check access | `/m/admin-permissions?tab=effective` |

* **P-01** Rights belong to roles, not to single people.
* **P-02** The Super User's rights are fixed. Nobody changes their own role's rights. A person can change only roles below their own.
* **P-03** On Sales and Purchase screens, scope **OWN** means only records the person created.
* **P-04** The owner can delete users and customers. A customer with orders or invoices cannot be deleted.

---

## 3. When a record can be edited

| Record | Editable while |
|---|---|
| RFQ | New or Qualified |
| Quotation | Draft or Rejected. A final quotation is changed with **Revise** |
| Customer PO, dispatch, return | Draft or Rejected |
| Sales invoice, purchase invoice | Draft. A posted invoice is cancelled and made again |
| Approved Customer PO | Delivery date and ship-to only, until everything is delivered |
| Posted receipt | Payment mode and reference only |
| Customer drawing, customer inspection, PO follow-up | Draft or Rejected |
| Specification line | Draft |
| Inspection sheet | Draft. After Submit it is decided, held or returned |
| NCR, customer complaint | Open |
| Quality certificate | Until released or rejected |
| Maintenance job | Planned and not sent for approval |
| Asset capitalisation, transfer, disposal | Draft and not sent for approval |

A record waiting for approval cannot be edited. Withdraw it first.

---

## 4. Papers that are final on Save

* **F-01** **Quotation, Sales Invoice and Purchase Invoice** need no Submit and no approval. Save makes them final.
* **F-02** A sales invoice and a matched purchase invoice are **posted to the accounts** on Save.
* **F-03** Anyone who may create and submit them, including an Employee, can therefore finalise them. Cancelling a posted invoice needs the *Cancel* right (Manager and above).
* **F-04** A paper that cannot be finalised is kept as **Draft**, with the reason on screen. Examples: a quotation line without a rate, an RFQ quotation whose reviews are not done, a purchase invoice that does not match, a closed accounting period.
* **F-05** Approval can be switched on again for any of these three under **System Controls → Approval**.

---

## 5. Approval matrix

| Level | Amount at least | Approver | Time allowed |
|---|---|---|---|
| 1 | ₹0 | Department Manager | 48 hours |
| 2 | ₹50,000 | Department Head | 48 hours |
| 3 | ₹2,00,000 | General Manager | 48 hours |
| 4 | ₹10,00,000 | Director (CFO for Finance) | 48 hours |

### Where to set it (owner or administrator only)

| What | Screen | Address |
|---|---|---|
| Who approves, from which amount, in how many hours | Approval Matrix | `/m/admin-approval` |
| Each approver's money limit | User Master → Approval Limit (₹) | `/m/admin-users` |
| Approval on or off for a screen, and which department approves | System Controls | `/m/admin-settings/controls` |
| Amounts from which a journal or credit / debit note needs approval | Finance Approval Limits | `/m/admin-settings/finance-limits` |
| A stand-in while an approver is away | Approval Center → Delegations | `/approvals` |

* **X-01** At most 10 levels, each with a higher amount than the one above. Level 1 starts at 0.
* **X-02** A paper passes every level whose amount it reaches, in order.
* **X-03** The last approver needs an approval limit of at least the paper's amount. An empty limit counts as ₹0.
* **X-04** If several rule sets fit, the most exact one is used (department + document + plant first).
* **X-05** A change applies to papers submitted after saving.
* **X-06** **Test an amount** shows who would approve, without saving.

### Approval rules

* **A-01** The person who created or submitted a paper can never approve it.
* **A-02** One person approves only one level of the same paper.
* **A-03** Only a person listed for the level, or their live delegate, can decide.
* **A-04** Reject and Return need a reason of at least 10 characters.
* **A-05** Reject → *Rejected*. Return or withdraw → *Draft*. History is kept.
* **A-06** If nobody is eligible for a level, the paper cannot be submitted.
* **A-07** A paper without an amount uses level 1.
* **A-08** Late approvals escalate to the next level's role.

### Before starting, for each department

1. A Department Manager and a Department Head.
2. A second person with the Manager role, or a changed matrix, so that a manager's own paper has an approver.
3. An approval limit on every approver.
4. A General Manager and a Director (and a CFO for Finance) for large amounts.

### Which department approves

| Paper | Department |
|---|---|
| Customer PO, dispatch, sales return | Sales |
| Purchase request, RFQ, vendor quotation, comparison, purchase order, goods receipt | Purchase |
| Debit note, payment | Finance |
| Incoming and final quality decision | Quality |

The department can be changed under **System Controls → Owner Department**.

---

## 6. Maker and checker on other screens

| Work | Rule |
|---|---|
| Leave, expense claim | Never your own. HR decides. |
| Payroll run | The creator cannot lock it. |
| Employee login link | HR cannot link their own login. |
| Project timesheet, budget, expense | Never your own. |
| Specification line, project document | The approver is not the writer. |
| BOM, large production order | The maker cannot release or approve. |
| Maintenance job | Not the person who raised or changed it. |
| Asset approvals, gate pass | Not the maker. |
| Quality certificate | The maker cannot release it. |
| Rework request on a rejection | Not your own. The Quality Head, MR or an administrator may decide in one step. |
| Inspection sheet | A person with approve rights decides; this may be the person who filled it. |
| Supplier bank account | A second person verifies before payment. |

The owner may approve their own work on these screens, but not in the Approval Center. A project budget is approved by one person with the **Approve** button on its row.

---

## 7. Department hand-over (Move Forward)

| State | Actions | Who |
|---|---|---|
| Sent | Received; Recall | receiver; sender |
| Received | Accepted; Return | receiver |
| Accepted | Move Forward; Return; Complete | holder |

* **H-01** One open hand-over per document.
* **H-02** Only the holding department moves it. The owner or administrator may act for them.
* **H-03** A paper waiting for approval, rejected, or a Draft quotation cannot be moved.
* **H-04** Standard time to act: 2 working days.
* **H-05** Nothing forwards by itself.
* **H-06** Sender and receiver can read the paper and download its attachments.

---

## 8. CRM / Sales

* **CS-01** Order of work: Customer Master → RFQ → Quotation → Customer PO → Customer Drawing Master → Project Creation.
* **CS-02** An RFQ needs a customer or a new prospect's name, and at least one part with description and quantity.
* **CS-03** A quotation is made from an RFQ only after its engineering review and finance review.
* **CS-04** An RFQ is **Won** only when the customer has accepted its quotation.
* **CS-05** *Create Quotation* makes one line per RFQ part. A part not found in the Item Master starts with rate 0.
* **CS-06** Order lines need an item from the Item Master.
* **CS-07** A Customer PO needs a **Client PO number**. One customer cannot have two live orders with the same number.
* **CS-08** The order must match the accepted quotation.
* **CS-09** Credit limit is checked on submit. An override needs a manager and a reason. No limit means unlimited.
* **CS-10** One order per quotation. One invoice per dispatched quantity.
* **CS-11** **Delivery pending** = value not yet dispatched. **Billing pending** = value not yet on a posted invoice. **Payment pending** = value not yet settled.
* **CS-12** **Project Creation** lists approved Customer POs. One PO has one project. Its contract value is the PO total including GST. It needs an approved budget before activation.
* **CS-13** The **CONWIP card** (format SAI/CONWIP/01) opens from Project Creation. *Move Forward* on it is done by the Owner or Administrator.

### Costing formulas

| Figure | How it is worked out |
|---|---|
| Net weight | The total weight typed; else unit weight × quantity; else from the sizes in mm (steel, 7.85 g/cm³) |
| Material | (net weight + wastage %) × raw material rate − wastage weight × scrap rate |
| Process | Laser + drilling + tapping + buffing + cutting + bending + fabrication + painting + machining + other. No cutting on a laser-cut part |
| Laser | Path length × thickness × laser rate, plus ₹1 × thickness for each starting point |
| Bought-out part | A part with a *Hardware / BO* price has no material or process of ours |
| Overhead | % on (process + bought-out) |
| Profit | % on (material + process + bought-out) |
| ICC | % on material |
| Packing, assembly | % on (material + process + bought-out) |
| Final quoted cost | All of the above, plus transport |

*Use as quotation rate* works on a Draft or Rejected quotation, after the costing is saved.

---

## 9. Engineering

* **E-01** A drawing in **Customer Drawing Master** needs a title, a drawing number and a customer name.
* **E-02** It appears in **Drawing Control** with its files.
* **E-03** **Technical Review** accepts or rejects it. Rejection needs a reason. It needs the *Edit* right on Technical Review.
* **E-04** A review belongs to one revision. A new revision waits for review again.
* **E-05** A BOM is **sent for approval** by its maker and **released** by another person.
* **E-06** Each change to a released BOM is recorded in **ECR / ECN & BOM Revision** with its reason.

## 10. Plant routing and production

* **M-01** A route step names a plant and a process, and may name a department, work centre and hours.
* **M-02** A production order follows one route.
* **M-03** Good + scrap cannot be more than the planned quantity.
* **M-04** A step with **QC** ticked, or an **NDT** step, holds the job until **Stage QC** passes it. Deciding needs the *Edit* right on Stage QC.
* **M-05** Moving to another plant creates a **Material Transfer Note**. The job cannot go further until it is received.
* **M-06** A short receipt leaves the missing quantity in transit and opens a dispute.
* **M-07** Stock transfer between plants with different GSTIN is not allowed as a transfer.
* **M-08** A route can be completed only when no balance is left.
* **M-09** A route already used by job cards is switched off instead of deleted.

### Production sheets (Excel)

* **PS-01** **Download production Excel (4 sheets)** is on Production Orders, Production Plans and Rework: Inward, outward, Rework, Board planning.
* **PS-02** Each sheet needs *print* permission on its page and shows only what the person may see.
* **PS-03** *Pending Qty* = Open Qty − sent out. *Pending For Received* = Open Qty − received. A minus figure means more than the open quantity was received or sent.
* **PS-04** Board planning is for one chosen day.

---

## 11. Stock

* **S-01** Received material that needs inspection is held for quality. It cannot be issued or dispatched.
* **S-02** Only Quality makes it usable or blocked.
* **S-03** Accepted + rejected cannot be more than received. A rejection needs a reason.
* **S-04** Finished goods wait for final quality before dispatch.
* **S-05** Customer returns wait for quality and are released by a stock status change.
* **S-06** You cannot issue, dispatch or return more than is available or was sold.
* **S-07** A stock entry cannot be dated before the item's last movement without approve rights.
* **S-08** Dates follow India time.
* **S-09** For batch-tracked material, the batch number is used as the heat number.

## 12. Buying

* **B-01** Buy only from an approved supplier.
* **B-02** Receive only against an approved purchase order.
* **B-03** The supplier bill is matched with the order and accepted receipt; a mismatch holds it.
* **B-04** The same supplier bill number cannot be entered twice.
* **B-05** A line accepts only a unit the item can be counted in.
* **B-06** A purchase order or invoice may name the Customer PO it is bought for.
* **B-07** When a company is both customer and supplier, both invoices are made at full value and then **set off**.
* **B-08** One receipt can settle several invoices. One payment can cover several bills.

---

## 13. Projects, assets, logistics, quality

* **PJ-01** A project made from an enquiry stays linked to its quotation and order.
* **PJ-02** A project cannot be activated without an approved budget.
* **PJ-03** Specification lines go Draft → Submitted → Approved. An approved line is locked.
* **AM-01** Only a capitalised asset can be allocated, transferred or disposed.
* **AM-02** A breakdown can be logged on any asset that is not disposed.
* **LG-01** An inward gate pass can be entered only once.
* **QA-01** **Supplier Rating** out of 100: Quality 40, Delivery 30, Cost 20, Response 10.
* **QA-02** Reading limits are Specification − Tolerance (-) to Specification + Tolerance (+).
* **QA-03** Needed to submit: **Incoming:** Supplier, Item, Invoice / Challan No. **Stage QC:** Part, Instrument, Operation. **Final QC (PDI):** Customer, Part. **ISIR:** Supplier, Part, Drawing Revision.
* **QA-04** **Customer Inspection** needs customer name, project code and inspection date.
* **QA-05** **Hold** is for a submitted incoming or ISIR sheet. It needs approve rights and a reason.
* **QA-06** A form can be published for a plant or a customer, with its own document format number.
* **QA-07** PDI and ISIR sheets print format number **SAI/QA/F/14** unless the form gives another.
* **QA-08** One record has one CAPA.
* **QA-09** *Rework* on a rejection cancels the rejection record after approval. It moves no stock.

---

## 14. Invoice and quotation printing

* **I-01** A supply to a SEZ or overseas customer is always IGST.
* **I-02** To bill it without tax, set GST % to 0 on the order lines and keep a valid LUT number on the letterhead.
* **I-03** The first print of a posted invoice says *Original for Recipient*, later ones *Duplicate*.
* **I-04** A draft carries a stamp and no signature.
* **I-05** A saved IRN, e-way bill, LUT or signature is printed only if it exists.
* **I-06** Fill the company GSTIN and addresses before billing.
* **I-07** The quotation uses the same header as the invoice. Our cost and margin are never printed.
* **I-08** The header comes from **Letterhead**, **Unit Master** (the plant) and **Customer Master**.
* **I-09** Customer quotation formats: Sandvik, Atlas, Wirtgen, Steelcase q4, Steelcase q5. They are filled from the released BOM and the Item Master, not from the BOM & Costing sheet. Check them before sending; the costing sheet inside shows rates and profit.
* **I-10** IRN and QR code: on **Tax → E-Invoice** download the request file, upload it on the government portal, then enter the IRN, Ack number, date and signed QR code text.
* **I-11** The e-way bill number is entered on **Tax → E-Way Bill**.
* **I-12** An invoice is billed from the branch of its dispatch.

## 15. Indian compliance points

| Point | Rule | In the app |
|---|---|---|
| Tax invoice | Normally issued before or at removal of goods | The invoice is made after the dispatch is approved |
| CGST + SGST or IGST | By place of supply | Automatic from state codes |
| HSN digits | 6 digits above ₹5 crore turnover | Checked on items |
| E-way bill | Consignment above ₹50,000 | Number required at gate exit |
| E-invoice | Turnover above ₹5 crore | Made on the government portal, then entered |
| MSME supplier | Pay within 45 days | Watch payment dates |

Laws change. Ask the company's tax consultant before relying on these.

---

## 16. "It was refused": what to do

| Message | Fix |
|---|---|
| Saved, but not finalised: … | Correct what the message names, then Save again |
| Enter a rate greater than 0 on line … | Enter the rate and Save |
| Resolve or override the … matching problems first | Correct the purchase invoice, or override with a reason |
| Nobody other than you can approve level … | Add or check a second approver in User Master |
| … has an approval limit of … or more | Raise the approver's limit |
| No approval rules are set for … | Add a rule set in Approval Matrix |
| … is on QC hold | Pass it on Stage QC |
| Transfer note … is not received yet | The receiving plant presses Receive |
| No good quantity is waiting to move | Record the good quantity first |
| Every line needs an item before it becomes an order | Add the item in Item Master and choose it on the line |
| This item has no released bill of materials | Send the BOM for approval and have it released |
| Not enough stock | Receive or produce the stock, or choose the right warehouse |
| Everything on this dispatch is already invoiced | Choose another dispatch |
| This project has no approved budget | Add the budget and have another person approve it |
| Accepted + rejected must equal the lot | Correct the quantities |
| A reading is out of limit | Choose Fail or Conditionally Accepted |
| Only a capitalised asset can be disposed | Capitalise it first |
| The customer PO must be approved before its project is created | Get the order approved |
| Only the department that owns this record can send it on | The Owner or Administrator moves it |
| This record was changed by someone else | Close, open again, then edit |
