# ERP rule book

*State of the app on 14-12-2026 (program code).
The story version is in [ERP_FLOW_SIMPLE.md](ERP_FLOW_SIMPLE.md).
Most numbers below are defaults that an administrator can change.*

---

## 1. Roles

| Role | Level | Departments | Records seen | Default rights |
|---|---|---|---|---|
| Super User (owner) | 99 | all | all | everything |
| Administrator | 95 | all | all | everything **except approve, post, cancel** |
| Director | 90 | all | all | everything except control settings |
| CFO | 80 | Finance, Tax, Sales, Procurement, BI, Executive | all | everything there except delete and control settings |
| General Manager | 70 | all | all | everything except delete and control settings |
| Department Head (Quality Head / MR are the quality equivalents) | 60 | own | own department | everything except control settings |
| Department Manager | 50 | own | own department | everything except control settings and import |
| Supervisor | 30 | own | own department | view, add, edit, submit, export, print |
| Employee | 10 | own | **own records only** | view, add, edit, submit, print |
| Vendor | 5 | own | own records only | view, add, edit, submit, print |

* **R-01** A new custom role starts with view, add, edit and submit. Check its rights before giving it to anyone.
* **R-02** Administration screens are closed to every role below level 95.
* **R-03** A right works only on screens of the person's department (next table).
* **R-07** The **Quality Head**, the **MR** and the head of the Quality department have every action on Quality screens, for all records.

### Which department sees which screen families

| Department | Screen families |
|---|---|
| Administration | all |
| Sales | Executive, CRM, Sales, Service, Communication, BI, AI |
| Purchase | Executive, Procurement, Inventory, Warehouse, Logistics, BI, AI |
| Finance | Executive, Finance, Tax, Sales, Procurement, BI, AI |
| HR | Executive, HRMS, Payroll, Documents, BI, AI |
| Production | Executive, Manufacturing, Inventory, Warehouse, Quality, Maintenance, BI, AI |
| Quality | Executive, Quality, Manufacturing, Procurement, BI, AI |
| Maintenance | Executive, Maintenance, Assets, Inventory, BI, AI |
| Warehouse | Executive, Inventory, Warehouse, Logistics, Sales, Procurement, BI |
| Projects | Executive, Projects, Assets, Service, BI |
| Service | Executive, Service, Assets, Logistics, CRM, BI |

* **R-04** Everyone in a department can see that department's approval requests (with amounts) in the Approval Center, even an Employee.
* **R-05** **Department Mail** is open to every department; the role's own rights still apply.
* **R-06** Finance people use the *Accounts* pages. Maintenance people use the *Assets* pages. Warehouse people use the *Logistics* pages.

---

## 1A. Who can see and edit what, and where to change it

A person can edit a record only if **all four** are yes:

1. **Role:** the role has the *Edit* right (Permission Master).
2. **Screen switch:** *Edit* is on for that screen (System Controls).
3. **Record seen:** the person can open that record (their scope, department and plant).
4. **Status:** the record is still open for editing (table below).

### Where to change each thing

Open them from **System Setup**. Only the owner (Super User) or an Administrator can.

| To change | Screen and tab | Address |
|---|---|---|
| What a role may do (View, Add, Edit, Delete, Approve and so on) and its scope | **Permission Master → Role Permissions**, then *Save* on that row | `/m/admin-permissions` |
| A different right for one module only (for example *Sales*) | Same tab, **Family overrides**: click a cell (inherit → allow → deny), then save | `/m/admin-permissions` |
| Which modules a department sees | **Permission Master → Department Access** | `/m/admin-permissions?tab=access` |
| Switch Add, Edit, Delete or Export off for one screen, for **everyone** | **System Controls** | `/m/admin-settings/controls` |
| A person's role, department, extra departments, plants | **User Master → Edit** | `/m/admin-users` |
| A new role | **Role Master → Add Role** | `/m/admin-roles` |
| See what one person can really do, and why | **User Master → Check access**, or **Permission Master → Effective Access** | `/m/admin-permissions?tab=effective` |

* **P-01** Rights belong to **roles**, not to single people. For one person who needs something different, add a role, set its rights and give it to that person.
* **P-02** The screens cannot set a role's rights for one single page. They set the role default or one module family.
* **P-03** The Super User's rights are fixed. Nobody can change their own role's rights. A person can change only roles below their own.
* **P-04** *Scope* on Sales and Purchase screens: **OWN** = only records the person created. Any other scope = all records of the selected plant. OWN and DEPARTMENT open only the department's modules; UNIT and ALL are not limited that way.

### Default rights in the Sales department

| Role | Sees | Can | Cannot |
|---|---|---|---|
| Employee | own records | view, add, edit, submit, print | delete, approve, export |
| Supervisor | Sales records | view, add, edit, submit, export, print | delete, approve |
| Manager | Sales records | all of that, plus delete, approve, post, cancel | settings, import |
| Head | Sales records | all of that, plus import | settings |

These are the starting values. The Permission Master shows what is saved now.

### When a Sales record can be edited (fixed in the program, not a setting)

| Record | Editable while |
|---|---|
| RFQ | **New** or **Qualified** |
| Quotation, Customer PO (sales order), Dispatch, Invoice, Return | **Draft** or **Rejected** |
| Lead (off the menu) | until Converted |
| Opportunity (off the menu) | until Won or Lost |
| Follow-up (off the menu) | until Done or Cancelled |
| Meeting (off the menu) | until Held or Cancelled |
| Feedback (off the menu) | until Closed |
| Approved order | only the delivery date and ship-to, until everything is delivered |
| Posted receipt | only the payment mode and reference |

* A record waiting for approval cannot be edited. Withdraw it first; it returns to Draft.

* **P-05** **Project Budgets:** Supervisor, Manager and Head of the Projects department see every budget of the selected plant. An Employee sees only their own.

### When records of other departments can be edited

| Record | Editable while |
|---|---|
| Specification line | **Draft** (delete too, unless it is a revision or has test results) |
| Maintenance job | Planned, and not waiting for approval or approved |
| Asset capitalisation, transfer, disposal, asset maintenance | Draft, and not waiting for approval or approved |
| Asset allocation | until the asset is taken back |
| Visitor visit | until it is approved |
| Inspection sheet | **Draft**. After *Submit* it can only be decided, held or returned |
| NCR and customer complaint | **Open** (not while waiting for acceptance) |
| Certificate | until it is released or rejected |

## 2. Approval matrix (default, one per department)

| Level | Applies when amount is at least | Approver | Time allowed |
|---|---|---|---|
| 1 | ₹0 | Department Manager | 48 hours |
| 2 | ₹50,000 | Department Head | 48 hours |
| 3 | ₹2,00,000 | General Manager | 48 hours |
| 4 | ₹10,00,000 | Director (CFO for Finance) | 48 hours |

Screen: **Approval Matrix**.

### Where to set the rules, and who can

Only a **Super User (owner)** or an **Administrator** can change these (a stand-in is the exception). Administration screens are closed to everyone below them. Nobody can change their own approval limit.

| What to set | Menu / screen | Address |
|---|---|---|
| Approval steps: who approves, from which amount, in how many hours | System Setup → **Approval Matrix** → *Add Rule Set* or *Edit set* | `/m/admin-approval` |
| Each approver's money limit | System Setup → **User Master** → *Edit* → *Approval Limit (₹)* | `/m/admin-users` |
| Approval on or off for a screen, and which department approves it | System Setup → **System Controls** → *Approval* and *Owner Department* | `/m/admin-settings/controls` |
| Amounts from which a journal or credit / debit note needs approval | System Setup → **Finance Approval Limits** | `/m/admin-settings/finance-limits` |
| A stand-in while an approver is away | **Approval Center** → *Delegations* (the approver sets it) | `/approvals` |

* The error *"No approval rules are set for …"* means that department has no rule set in the Approval Matrix.
* The *Test an amount* box on the Approval Matrix shows who would approve, without saving anything.
* The *Approval Limit* column in the **User Master list** shows the saved limit. *Not set* counts as ₹0 at the last approval step. This includes the Super User, although the *Edit* box says "unlimited".

### How to set an approval rule

Menu: **System Setup → Approval Matrix** (`/m/admin-approval`). Owner or Administrator only.
Click **＋ Add Rule Set**, or **Edit set** on a row.

| Box | What to put |
|---|---|
| Department | The department that approves the document (section 6) |
| Document type | One document, or *All documents* |
| Unit | One plant, or *All units* |
| From amount (₹) | Where this level starts. **Level 1 is always 0** |
| Approver role | Who approves this level |
| SLA (h) | Hours allowed (1 to 720) |
| Escalate to | Who is told when it is late, or *Nobody* |
| Levels for documents without amount | How many levels a paper with no value needs |

* **X-01** Add levels with **＋ Add level** (at most 10). Each level needs a **higher** amount than the one above. Only the last level can be removed.
* **X-02** A document passes **every level whose amount it reaches**, one after another.
* **X-03** The **last** of those approvers needs an *Approval Limit* (User Master) of at least the document amount.
* **X-04** If several rule sets fit, only the most exact one is used: department + document + plant, then department + document, then department + plant, then department.
* **X-05** Department, document and plant of a saved set cannot be changed. Add a new set instead. A department's default set cannot be deleted.
* **X-06** A change applies to documents submitted **after** saving. Documents already waiting keep their old approvers.
* **X-07** Use **Test an amount** to see who would approve before telling people to submit.

Example (the default):

| Level | From amount | Approver | A ₹80,000 quotation | A ₹12,00,000 quotation |
|---|---|---|---|---|
| 1 | 0 | Department Manager | yes | yes |
| 2 | 50,000 | Department Head | yes | yes |
| 3 | 2,00,000 | General Manager | no | yes |
| 4 | 10,00,000 | Director | no | yes (needs limit ≥ 12,00,000) |

### "It was refused": what went wrong and how to fix it

| Message on screen | What went wrong | Fix |
|---|---|---|
| Level 1 must start at ₹0. | The first level has an amount | Set level 1 to 0 |
| Level N threshold must be higher than level N-1 | Amounts are not rising | Give each level a higher amount than the one above |
| A rule set already exists… | Same department, document and plant | Edit that set |
| Nobody other than you can approve level N (role) | No *other* user qualifies for that level | In **User Master**, check that someone who did not create or submit the document: has that role, is **Active**, has this plant, has the document's department (needed for department-level roles) and has **Approve** right on that page. Or change the level in **Approval Matrix** |
| …has an approval limit of ₹… or more | The approver's limit is too small | Raise the limit in User Master |
| No approval rules are set for … | The department has no rule set | Add one |
| Enter a rate greater than 0 on line … | A quotation line has no price | Edit the quotation, enter the rate, Submit |
| Enter the quantity on every line. | A line has no quantity | Fill the quantity |
| Enter the expected value before moving to Proposal. | The opportunity has no amount | Edit the opportunity, enter the value |
| Make a quotation for this opportunity before Negotiation. | No quotation is linked to it | Create or edit the quotation (Draft or Rejected) and choose it in **Opportunity**, then Save. For an approved quotation: *View* → type a reason → *Revise*, edit, Save, then submit it for approval again. If the customer already accepted it, it cannot be revised |
| An accepted quotation is needed before Won. | The customer's acceptance is not recorded | Open the **Approved** quotation linked to the opportunity, press **Customer accepted**, then move the card to Won |
| You cannot attach documents yet… (Document Movement Center) | No **View** access to the **Document Center** page | Give it in **Permission Master**. The user also needs View on each document type they attach |
| This password is too common… | The new password is on the common-password list | Use a longer phrase, for example three unrelated words |
| Not enough stock: … on hand, … needed. | The dispatch warehouse does not have the goods | Receive or produce the stock, or *Withdraw* / *Return* the dispatch and pick the right warehouse |
| *No dispatch is waiting to be invoiced* | No dispatch is **Posted** yet | Approve the dispatch. If it shows *Approved*, open it and press **Post** |
| This record was changed by someone else. Reload and try again. | Another person (or another browser) saved it after you opened it | Close the form, open the record again, check their change, then edit |
| An item cannot be a component of itself. (BOM) | The item being made is also chosen as one of its components | Pick a different component, or remove that row |
| This project has no approved budget… | The project's budget is still *Draft*, or there is none | **Project Budgets**: add the budget, then another person presses **Approve** on its row. Then activate the project |
| You cannot approve your own project budget. Ask another approver. | The creator pressed Approve | Another person with *Approve* right on Project Budgets presses it |
| No conversion from … to … for item … | The unit typed on the line is not one this item can be counted in | Use the item's own unit, or set up the unit conversion |
| Everything on this dispatch is already invoiced. | The dispatch has no quantity left to bill | Choose another dispatch. To bill it again, cancel its invoice first |
| Parent Task is required. (Project Subtasks) | The project has no task yet, or none is chosen | Add the task in **Project Tasks** first, then choose it as the parent |
| This item has no released bill of materials. Release one first. | A production plan or order needs a released BOM | **BOM**: create it, press **Send for approval**; another person with approval rights presses **Release** |
| Won needs the customer's acceptance. Quotation … is … | The enquiry's quotation is not yet accepted by the customer | Get the quotation approved, then press **Customer accepted** on it |
| Won needs an approved quotation that the customer accepted… | The enquiry has no quotation | Create the quotation from the enquiry first |
| This record was not handed over to your department. | Your department is neither the sender nor the receiver | Ask the holding department to **Move Forward** it to you |
| Submit the specification first; only a submitted one can be approved. | The line is still Draft | The writer presses **Submit** |
| Only a draft specification can be changed. | The line is submitted or approved | If submitted, the checker presses **Send back**. An approved line stays as it is |
| Only a capitalised asset can be disposed. | The asset is still capital work in progress | **Assets → Capitalisation**: send, approve and post it first |
| Only a planned job that is not waiting for approval or approved can be changed. | The maintenance job has moved on | Leave it, or raise a new job |
| This vehicle has already been entered. | The inward gate pass was already used | Make a new gate pass for a new visit |
| … not approved yet and cannot be used. (Debit note) | The supplier is not approved | Get the supplier approved by another person |
| Add at least one characteristic to check. | The inspection sheet has no check line | Add a line, or choose an item that has an inspection plan |
| Fill in the readings of every row before submitting. | A line has no reading | Fill every line |
| A reading is out of limit. The sheet cannot be marked accepted. | A reading is outside specification and tolerance | Choose *Fail* or *Conditionally Accepted* |
| Accepted + rejected must equal the lot of … | The two quantities do not add up | Correct the quantities |
| … is already used by another record. | The complaint or NCR number exists | Type another number, or leave it empty |
| The person who made the certificate cannot release it. | Maker pressed *Release* | Another person with approve rights releases it |
| Somebody else must decide your own request. | You asked for the rework of a rejection | Another person with approve rights decides |
| This rejection already has scrap entry … (or rework …) | It was already acted on | Cancel that entry first |
| The calibration date cannot be in the future. | Wrong date | Enter the date it was done |
| Every line needs an item before it becomes an order. | A quotation line has no item from the Item master | Add the part in **Item Master** and choose it on the line |
| Choose an approved quotation of this customer. | The **Linked quotation** is another customer's, or not approved | Pick the right one, or leave it empty |
| Save the costing of this line first. | **Use as quotation rate** was pressed before saving | Press **Save & calculate** |
| The costing comes to zero: enter the weights and rates first. | The parts have no weight, size or price | Fill them and calculate again |
| The customer PO must be approved before its project is created. | The Customer PO is not approved | Get it approved |
| This customer PO already has a project. | Somebody created it already | Open its **CONWIP Card** |
| Only the department that owns this record can send it on. | A Sales login pressed **Move Forward** on a project | The Owner or Administrator moves it (rule CS-12) |

A message may begin with *Please correct the following* and then name each box and what is wrong.

## 3. Approval rules

* **A-01** All levels that apply run **in order**. Level 2 cannot act before level 1.
* **A-02** The person who created or submitted a document can never approve it. The owner too.
* **A-03** One person approves only one level of the same document.
* **A-04** Only a person listed for the level (directly or by a live delegation) can decide.
* **A-05** The **last** level needs a user approval limit of at least the document amount. An empty limit counts as ₹0.
* **A-06** Reject and Return need a reason of at least 10 characters.
* **A-07** Reject → *Rejected* (edit and submit again). Return or withdraw → *Draft*. History is kept.
* **A-08** If no eligible approver exists for a level, the document cannot be submitted.
* **A-09** A document with no amount (for example a dispatch note) uses level 1.
* **A-10** If approval is switched off for a screen in the Control Center, submit approves at once.
* **A-11** Overdue levels escalate to the next level's role.

### Before going live, per department

1. A Department Manager and a Department Head user.
2. A **second person with the Manager role** (or a changed matrix). A Head does not fill level 1, so a manager's own document has no level-1 approver otherwise.
3. An **approval limit** on every approver. Only an administrator sets it.
4. A General Manager and a Director (and a CFO for Finance) user, or amounts of ₹2,00,000 and above cannot be submitted.

---

## 4. Maker and checker outside the approval box

| Work | Rule |
|---|---|
| Leave, expense claim | Never your own. HR decides. |
| Payroll run | The creator cannot lock it. |
| Employee login link | HR cannot link their own login. |
| Project timesheet, budget, expense | Never your own. |
| Specification | The writer **submits**; a person with approve right who did not write it approves or sends back. |
| Project document | Needs approve right; not the maker. |
| Maintenance job | Not the person who raised it, nor anyone who changed it. |
| BOM, large production order | Maker cannot release or approve. |
| Quality certificate | The maker cannot release it. |
| Rework request on a rejection | Not your own. The Quality Head, MR or an administrator may decide in one step. |
| Inspection sheet (usage decision) | **No check today:** the person who submitted it can also decide it, with approve rights. *Owner decision: keep or block.* |
| Asset and maintenance approvals, gate pass | Not the maker. |
| Supplier bank account | A second person verifies before payment. |

* **M-03** A project budget is not in the Approval Center and does not use the amount levels of section 2. It is approved by **one** person, with the **Approve** button on its row in **Project Budgets**. By default that is a Projects Manager or Head, a General Manager, a Director or the owner. The Administrator cannot.
* **M-01** In these screens (not in the approval box) the **Super User is allowed** to approve own work. *Owner decision: keep or remove.*
* **M-02** AMC contracts do not record who created them, so "not your own" cannot be checked there.

---

## 5. Department hand-over (Move Forward)

| From state | Allowed actions | Who |
|---|---|---|
| Sent | Received; Recall | receiver; sender |
| Received | Accepted; Return | receiver |
| Accepted | Move Forward; Return; Complete | receiver (holder) |

* **H-01** One open hand-over per document.
* **H-02** Only the holding department moves it (owner / administrator may act for them).
* **H-03** A document waiting for approval or rejected cannot be moved.
* **H-04** A quotation must be approved before it leaves Sales (a Draft quotation cannot be moved).
* **H-05** Default time to act: 2 working days (Monday to Saturday, holidays skipped), changeable per screen.
* **H-06** Nothing forwards automatically.
* **H-07** The sending and receiving departments can **read** a handed-over record and download its attachments, even without the sender's screen. They cannot change it there. A recalled paper is no longer open to the receiver this way.

---

## 6. Who approves which document

| Document | Approving department today | BA PDF says |
|---|---|---|
| Quotation, Customer PO (sales order) | Sales | Sales Manager |
| Dispatch note | Sales | **Warehouse** |
| Sales invoice | Sales | **Finance** |
| Sales return | Sales | not stated |
| Purchase request, RFQ, supplier quotation, comparison, purchase order | Purchase | Purchase Manager |
| Goods receipt (GRN) | Purchase | Warehouse records the receipt |
| Supplier bill | Purchase | not stated (usual practice: Accounts) |
| Debit note, payment | Finance | Finance |
| Incoming and final quality | Quality (usage decision) | Quality Head |

### How to change the approving department

1. Sign in as owner.
2. Open **System Setup → System Control Center** (`/m/admin-settings/controls`).
3. Find the screen (for example *Sales Invoices* or *Dispatch*), change **Owner Department**, save the row.
4. Make sure that department has approvers with approval limits.

Tried on the local test copy: Dispatch → Warehouse and Sales Invoices → Finance both routed, approved and posted correctly.
Documents already waiting keep their old approvers.

---

## 7. Stock rules

* **S-01** Received goods that need inspection are held in *Quality Inspection*. They cannot be issued or dispatched.
* **S-02** Only Quality moves them to usable or blocked stock. The warehouse cannot pass its own receipt.
* **S-03** Accepted + rejected can never be more than received.
* **S-04** A rejected quantity needs a reason and creates a rejection record.
* **S-05** Finished goods wait for final quality before dispatch.
* **S-06** Customer returns that need inspection wait in *Quality Inspection*. No inspection sheet is created; release them with a **stock status change** (needs approve right on Stock).
* **S-07** You cannot issue, dispatch or return more than is available or was sold.
* **S-08** A stock entry cannot be dated before the last movement of the item (without approve rights).
* **S-09** Business dates follow **India time**.

## 8. Buying and selling rules

* **B-01** Buy only from an approved supplier.
* **B-02** Receive only against an approved purchase order.
* **B-03** Supplier bill is matched with order and accepted receipt; a mismatch holds it.
* **B-04** The same supplier bill number cannot be entered twice.
* **B-05** Order must match the accepted quotation.
* **B-06** Credit limit is checked when the order is submitted; override needs a manager and a reason.
* **B-07** A customer with an empty credit limit is unlimited. The first limit applies without approval.
* **B-08** One order per quotation; one invoice per dispatched quantity.
* **B-09** A sales order cannot be submitted without a **Client PO number**. One customer cannot have two live orders with the same PO number.
* **B-10** The Client PO is the second column of every order-related list. Records not linked to a customer order show a dash. That column cannot be used to sort.
* **B-11** Delivery pending = goods value not yet dispatched ÷ goods value (short-closed quantity removed).
* **B-12** Billing pending = order total not yet on a **posted** invoice ÷ order total. Payment pending = order total not yet settled ÷ order total. Receipts, set-offs, book allocations and return credits count as settled. Less than ₹1 counts as 0.
* **B-13** If the customer deducts TDS and it is not booked against the invoice, a small payment percentage stays pending.
* **B-14** Customer who is also a supplier: invoice and bill at full value, then **Set-off** the smaller amount. Only the difference is received or paid. A set-off can be cancelled.
* **B-15** One receipt can settle several customer invoices (**Collections → New Receipt**). One supplier payment can cover several bills (**Accounts Payable → Pay chosen bills**), and goes for approval as one payment. **Bank Book → New Entry** offers both.
* **B-16** A purchase order and a purchase invoice can name the **Customer PO** they are bought for. It is optional; the list offers customer orders that have a PO number.

### Production sheets (the client's Excel format)

* **PS-01** **Download production Excel (4 sheets)** is on the first tab of **Production Orders**, **Production Plans** and **Rework**. All three give the same file: **Inward**, **outward**, **Rework**, **Board planning**.
* **PS-02** The sheets are filled from: Production Orders → *Production sheets: Inward / Outward (job work)* (PO line details, material received, goods sent out); Rework → *Rework (customer challan)*; Production Plans → *Board planning*. Cancelled entries are left out.
* **PS-03** Each sheet needs **print** permission on its own page, and shows only the plants and records the person may see. Without permission the sheet says so.
* **PS-04** *Open Qty* is the figure typed on the PO line, or the PO quantity when blank. *Pending Qty* = Open Qty − sent out. *Pending For Received* = Open Qty − received. A **minus** figure means more was received or sent than was open.
* **PS-05** Board planning is **one day** (the date chosen beside the button), one row per customer PO; add one board row for each PO line. `4/1373` means 4 board rows of that PO, 1373 pieces. A row without a PO number stays on its own line.
* **PS-06** The outward sheet has a column for every day of the chosen month, plus any other day something was sent.
* **PS-07** **Edit** corrects an entry; an emptied optional box is cleared. A PO line or rework challan can be **deleted** only while nothing stands against it (cancel its receipts, dispatches or rework first). PO quantity cannot be lowered below what was sent.
* **PS-08** A user whose rights cover only **own records** gets only those, and each sheet says so.

* **B-17** A purchase request, purchase order and sales order accept only a unit the item can be counted in: its own unit, its alternate unit, or a unit with a conversion. Capital and small letters do not matter (*nos* = *NOS*). A line without an item (a service) is not checked.
* **B-18** An RFQ (or an opportunity) is **Won** only when its approved quotation is marked *Customer accepted*.
* **B-19** *New Invoice* offers only dispatches that still have something to bill.

## 8A. Projects, design, assets, maintenance, logistics and quality

* **PJ-01** A project made from an enquiry is linked to the enquiry's quotation and sales order. The project list shows the sales order and Client PO numbers.
* **PJ-02** Contract value: the typed value; if it is zero, the linked order value **before GST**.
* **PJ-03** *Approved Budget* is the approved total, with or without cost heads. A total without cost heads shows as **NOT SPLIT**.
* **PJ-04** A project task needs a name, a start date and a due date; the due date cannot be before the start date.
* **DS-01** Specification lines go **Draft → Submitted → Approved**. *Send back* returns a submitted line to Draft.
* **DS-02** A project without gates has nothing to submit until a gate template is chosen.
* **AM-01** Only a **capitalised** asset can be allocated, transferred or disposed.
* **AM-02** A breakdown can be logged on any asset that is not disposed, capitalised or not.
* **LG-01** In Department Mail, *Logistics* delivers to the Warehouse department.
* **LG-02** An inward gate pass can be entered only once.
* **QA-01** **Supplier Rating** (monthly, out of 100): Quality 40, Delivery 30, Cost 20, Response 10. A supplier who fails compliance is graded D. Only suppliers with goods received in that month are rated.
* **QA-02** **Continuous Improvement** has its own page. **Quality Dashboard** is on the menu.
* **QA-03** **Conformance NCR** is off the menu. Its records are kept, and *Raise NCR* on a failed sheet adds to it.
* **QA-04** Menu names: **PDI Report**, **Quality Dossier**, **Rejection & Rework Management**, **Customer Complaint Record**.
* **QA-05** **Supplier Quality** is not listed for a person who has Incoming Quality: ISIR is inside it. **Quality Inspections** is not listed for a person who has Incoming, In-Process or PDI. A person who has only the old page still sees it.
* **QA-06** Limits of a reading = Specification − Tolerance (-) to Specification + Tolerance (+). A tolerance needs a number as the specification.
* **QA-07** Boxes that must be filled to submit: **Incoming:** Supplier, Item, Invoice / Challan No. **In-Process:** Part, Instrument, Operation. **PDI:** Customer, Part. **ISIR:** Supplier, Part, Drawing Revision (or *Not applicable*). A form published later may ask for more.
* **QA-08** **Hold** is for an incoming or ISIR sheet that is submitted. It needs approve rights and a reason. No stock moves. The Quality Head, MR, Quality department head and General Manager of the plant are told, in the app and by e-mail where mail is set up.
* **QA-09** Priority (Minor / Major / Critical) is no longer used. Records once marked Critical are decided like any other.
* **QA-10** New sheets fill **Prepared by** with the person who submits and **Approved by** with the person who decides, unless a name is typed.
* **QA-11** A form template can be published for one **plant**, one **customer** or both, with its own **Document format no.** (**Inspection Plans**). It needs the *controls* right. Sheets already made keep their old form.
* **QA-12** PDI and ISIR sheets print format number **SAI/QA/F/14** unless the template gives another.
* **QA-13** Excel of one record needs *view* on its screen. Excel of a Quality list or report needs *view* and *export*.
* **QA-14** *Rework* on a rejection cancels the rejection record after approval. It moves no stock. Repairing parts is still entered as a **Rework** in Production.
* **QA-15** One record has one CAPA. Creating it needs *view* on the complaint or rejection and *add* on CAPA.
* **PU-01** Purchase screens say **Delivery Date**. Where an item has a **Material Grade** (Item Master), purchase screens show it in place of the item code.
* **MENU-01** Engineering Change Orders and the Engineering work centre and inbox are off the menu.

## 8B. CRM / Sales

* **CS-01** CRM and Sales are one menu: **Customer Master → RFQ → Quotation → Customer PO → Project Creation**, followed by the other sales screens.
* **CS-02** Lead Management, Opportunity Management, Sales Pipeline, Follow-ups & Tasks, Meetings & Calls, Customer 360°, Customer Feedback, Lead Sources, the Sales work centre and Price Lists are off the menu. Their records and addresses still work.
* **CS-03** Rights did not change. **Customer Master** belongs to the CRM screens (Sales and Service departments). **RFQ, Quotation, Customer PO and Project Creation** belong to the Sales screens (see the table in section 1). The owner and administrator have all of them.
* **CS-04** Adding, changing or deleting a **contact person** needs the **Edit** right of *Customer 360°*, although that screen is off the menu. Compliance documents are filed as **NDA**, **Vendor Registration** or **Other**.
* **CS-05** An RFQ needs a customer (or a new prospect's name) and at least one part with a description and a quantity above 0. A quotation can be made only when the customer is known.
* **CS-06** Attachments: PDF, picture, Excel, Word and CAD (`.dwg`, `.dxf`, `.step` / `.stp`), up to 10 MB each. The app does not read data from a drawing.
* **CS-07** *Create Quotation* makes one line per RFQ part. A part is matched to the Item Master by the chosen item, its code or its name. A part that matches nothing has no item and starts with rate 0.
* **CS-08** **Costing formulas** (every rate can be changed on the screen and saved as a named set):

| Figure | How it is worked out |
|---|---|
| Net weight | The total weight typed; else unit weight × quantity; else from the sizes in mm (steel, 7.85 g/cm³) |
| Material | (net weight + wastage %) × raw material rate − wastage weight × scrap rate |
| Process | Laser + drilling + tapping + buffing + cutting + bending + fabrication + painting + machining + other. Cutting is not charged on a laser-cut part |
| Laser | Path length × thickness × laser rate, plus ₹1 × thickness for each starting point |
| Bought-out part | A part with a *Hardware / BO* price has no material or process of ours |
| Overhead | % on (process + bought-out) |
| Profit | % on (material + process + bought-out) |
| ICC | % on material |
| Packing, assembly | % on (material + process + bought-out) |
| Final quoted cost | All of the above, plus transport |

* **CS-09** *Use as quotation rate* puts the final cost on the quotation line, and the cost without profit as our cost per unit. It works only on a **Draft** or **Rejected** quotation, after the costing is saved.
* **CS-10** The customer Excel formats (rule I-09) do **not** use this costing sheet. They use the released BOM and the Item Master.
* **CS-11** *Project Creation* lists approved Customer POs. One PO has one project; a project already started from the RFQ is linked instead. A new project is *Draft*, its contract value is the **PO total including GST** (check it against rule PJ-02), and it needs an approved budget before it can be activated.
* **CS-12** The **CONWIP card** (format SAI/CONWIP/01, Rev 00) opens from *Project Creation*; changing it needs the **Edit** right there. *Move Forward* on the card follows rule H-02, so it is expected to be refused for a Sales login; the Owner or Administrator can do it. **To be fixed.**

## 9. Indian compliance points

| Point | Rule used or to watch | In the app |
|---|---|---|
| Tax invoice | Normally issued before or at removal of goods (CGST Act s.31) | Invoice is made after the dispatch note is approved. Gate pass does not ask for it. |
| CGST + SGST or IGST | By place of supply | Automatic from state codes. |
| HSN digits | 6 digits above ₹5 crore turnover | Checked on items. |
| E-way bill | Consignment above ₹50,000 | Number required at gate exit. |
| E-invoice (IRN) | Turnover above ₹5 crore | Made on the government portal; the returned IRN, Ack and signed QR are typed on the **E-Invoice** screen (rule I-10). |
| MSME supplier | Pay within 45 days at most | Watch payment dates. |

Laws change. Ask the company's tax consultant before relying on these numbers.

---

### Tax invoice and quotation printing rules

* **I-01** A supply to a **SEZ or overseas** customer is always IGST, even inside the same state.
* **I-02** To bill it without tax, set GST % to 0 on the order lines and keep a valid LUT number on the letterhead.
* **I-03** The first print of a posted invoice says *Original for Recipient* under the heading, later ones *Duplicate*. Looking at the Preview does not count. An emailed invoice says *Original*. An invoice with an **IRN** has no mark under the heading (the foot of the page still says it).
* **I-04** A draft carries a stamp and no signature.
* **I-05** Nothing is invented: no saved IRN, e-way bill, LUT or signature means that block is not printed.
* **I-06** The app does not check that a posted invoice has the company GSTIN and address. Fill them before billing.
* **I-07** The **quotation** PDF and Word use the same header and layout as the invoice. A quotation that is not Approved carries *DRAFT - NOT APPROVED*; the signature picture appears only on an Approved one. Our cost and margin are never printed.
* **I-08** What prints in the header comes from: **Letterhead** (legal name, PAN, email, logo, signature, LUT number and dates), **Unit Master** (that plant's address, GSTIN, state) and **Customer Master** (billing and shipping address, GSTIN, vendor code).
* **I-09** The **Excel** button on a quotation's own row (or in its View window) asks for a format; the *Excel* button at the top of the page only downloads the list. Formats: **Sandvik**, **Atlas**, **Wirtgen**, **Steelcase q4**, **Steelcase q5** (rule I-13) or the plain data copy. Each customer format has a **SUMMARY** sheet filled with the quoted prices and a **ZBC SHEET** with the costing formulas. An item with a **released bill of materials** is broken into its parts: Sandvik and Wirtgen show an item row that adds up the part rows under it; Atlas lists the parts and the summary adds their costs. The summary shows the quoted price until **every** costing row of the item has a weight and a raw material rate, or (a bought part, or one with no weight) a hardware cost; then it follows the costing: check it before sending. A released BOM of more than 600 parts or 8 levels is refused. Material kept in **Kg** is taken as a weight. The ZBC sheet shows rates, overhead and profit, so delete it if the customer should not see the costing. Part weight and category come from **Item Master**.
* **I-10** For the **IRN and QR code** to print: Unit Master has the plant's **GSTIN**; the invoice is **posted** and the customer has a GSTIN; on **Tax → E-Invoice**, in *Waiting for an IRN*, press **Download request JSON**, upload it on the government portal, then **Enter IRN** with the IRN, Ack number, date and the **signed QR code text**. Without that text the IRN prints but no QR code.
* **I-11** The **e-Way bill** number is typed on **Tax → E-Way Bill** (*Invoices without an e-way bill*). The invoice adds a page of the details recorded in the ERP; the e-way bill itself comes from the government portal.
* **I-12** Nothing about reverse charge is printed on a sales invoice. Ask the tax consultant if the line is needed.
* **I-13** **Steelcase q4** and **Steelcase q5** (the same layout) give **one costing sheet per quoted part**. The rows are the parts of its released BOM, or the part itself. Type thickness, finished length and width for each row (or **BO** in MATERIAL for a bought-out row, and then the bought-out cost), the process quantities inside their formulas, and pick the paint colour. **FINAL SELING PRIZE** stays blank until every row is complete. **FINAL COST** shows the quoted price until **YES** is typed in the yellow box to the right of the colour list (cell **BL4**). Rates and management percentages are the ones in the client's file: check them.
* **I-14** **Which branch an invoice is billed from:** the branch of its dispatch, which is the branch chosen at the top of the screen when the sales order and dispatch were made. It prints that branch's **Unit Master** address and GSTIN; the New Invoice pop-up and the invoice show it. Quotations print the branch they were made in the same way. A branch without a street address prints its name and whatever else is filled, never another branch's address (the letterhead address is used only while **no** branch has one). A blank GSTIN takes the company's. Only a person with **controls** on Unit Master (administrator) can fill it.

## 10. Old accounting entries that need checking

Some automatic entries used **wrong ledger accounts** before the fix of 29-11-2026. New entries are correct.
Entries already posted are **not changed**; Finance should pass correction journals if any exist.

| Source | Was posted to | Should be |
|---|---|---|
| Payroll: PF payable | 2105 | 2315 |
| Payroll: ESI payable | 2106 | 2316 |
| Payroll: loan recovery | 1503 | 1506 |
| Payroll: gratuity | 2301 (Output CGST) | 2501 |
| Timesheet labour | 5112 / 5113 | 5104 / 6101 |
| Project expense | 6251, tax on 1301 / 1302 | 6206, 1401 / 1402 |
| Service spares and visit costs | 6218 / 5114 / 5115, tax on 1401 | 6235 / 5110 / 5101, tax on 1305 |
| Fleet costs | 6219 / 6220 | 6221 / 6212 |

On the local development database no such entries were found. **The live database has not been checked.**

---

## 11. Database changes waiting to be applied

A backend release must run `prisma migrate deploy`. The 14-12-2026 release has been deployed; check with `prisma migrate status` that nothing below is left. `20270113` and `20270114` came with commit `9e74aec` (01-12-2026). Whether the live database has the ones below has **not been confirmed** from this computer.

| Migration | Why |
|---|---|
| `20270111000000_hr_decision_notes` | Who approved or rejected leave and claims, and why. |
| `20270111010000_account_mapping_fix` | Corrects wrong default accounts. |
| `20270111020000_quotation_customer_reason` | Stores why a customer refused. |
| `20270111030000_close_decided_receipt_lots` | Closes inspection sheets left open after a decision on the receipt screen. |
| `20270112000000_customer_vendor_code` | Customer's vendor code. **Customer screens fail without it.** |
| `20270113000000_production_sheet_fields` | The production Excel's columns on job-work PO lines and rework. **Job work screens fail without it.** |
| `20270114000000_client_identity` | **Changes live set-up data:** puts **Sawant Group** / **Shree Automotive Industries**, address, GSTIN, PAN, email and LUT on the letterhead, company and the Talwade and Sawardari units, only where blank, placeholder or the vendor's name. Check them afterwards. |
| `20270115000000_machines_maintainable` | **Changes live data:** marks every machine and equipment that is not disposed as *needs maintenance*, so it appears in the maintenance lists. Untick any that should not. |
| `20270116000000_qms_supplier_rating` | Adds the **Supplier Rating** page. |
| `20270117000000_qms_continuous_improvement` | Adds the **Continuous Improvement** page and moves its attachments there. |
| `20270118000000_spec_submit` | Adds the *Submitted* step for specifications. **Submit fails without it.** |
| `20270119000000_qms_sheet_revision` | New inspection sheet columns, Hold, new versions of the four sheet forms and new certificate boxes. **Quality sheets fail without it.** |
| `20270120000000_qms_complaint_calibration` | Complaint boxes, one CAPA per record and the item's **Material Grade**. **Complaint and purchase screens fail without it.** |
| `20270121000000_crm_sales_merge` | Customer **Division**, contact department, RFQ parts, BOM and costing with four rate sets, PO number per order line, CONWIP card. **Customer, RFQ and Customer PO screens fail without it.** |

Earlier migrations `20270106` to `20270110` were reported pending on development and live on 29-11-2026; not rechecked.
