# HR & Payroll

HR & Payroll runs the people side of the company from joining to leaving: team structure, attendance from machines, shifts and holidays, leave, salaries, advances and loans, monthly payroll and final settlement. Every rupee goes through the books: payroll posts a journal, salaries and loans are paid by payment vouchers, and nothing is recorded in HR without its voucher.

## Who does what

| Role | Work | Rights |
|---|---|---|
| HR Officer | Employees, attendance, leave, prepares payroll and loans | `hr.payroll.manage`, `hr.loan.manage` |
| HR Manager / approver | Approves salary changes, loans, payroll, leave | `hr.payroll.approve`, `hr.loan.approve` |
| Finance | Posts payroll, pays salaries, disburses loans | `hr.payroll.post`, `hr.payroll.pay`, `hr.loan.disburse` |
| Team leader | Sees and approves their own team | HR scope *Employees = Theirs* |
| Employee | Own payslips, leave, attendance, loans | My HR |

**HR scope.** Every HR list, report and approval is limited to the departments, work locations and employees in the person's scope. Nobody approves their own request.

## The monthly payroll flow

| Step | Who | Screen |
|---|---|---|
| 1. Attendance imported or marked | HR / time-keeper | Attendance |
| 2. Leave and corrections approved | Team leaders / HR Manager | Approvals |
| 3. Payroll run prepared | HR Officer | Payroll → New run |
| 4. Payroll approved | HR Manager | Approvals |
| 5. Payroll posted (journal) | Finance | Payroll → Post |
| 6. Salaries paid (payment voucher, bank file) | Finance | Payroll → Pay |
| 7. Payslips available | Employees | My HR → My payslips |

## HR Dashboard

Headcount, today's attendance, late marks, leave, loans, payroll trend and what is coming up; each block shown according to the person's rights.

## Team Structure

Who reports to whom, shown as a tree. Reporting lines decide each team leader's scope and the approver of leave and attendance requests.

## Attendance

Daily register, monthly sheet, off-day swaps, attendance machines and file import. A week-off or holiday worked earns compensatory leave (or overtime, per the shift's rule). Corrections go through approval.

## Shifts & Holidays

Shifts and their rules (timings, grace, late and half-day rules, off-day work = compensatory off or overtime), who works which shift, the holiday calendar and the attendance-correction rule.

## Leave

My leave, applications, team calendar, balances and leave types. An employee applies; their approver decides in the Approvals inbox; the balance updates. Compensatory off is spent oldest first within its validity (30 days by default).

## Salary

Everyone's salary with its pay components (basic, allowances, deductions). Salary revisions are sent for approval and take effect from the chosen month.

## Advances & Loans

An employee (or HR for them) applies; the approver approves; finance pays out by payment voucher; payroll recovers the instalments. Payroll recovers only advances and loans that were actually paid out. Repayment outside payroll is a receipt voucher.

## Payroll

Payroll runs, income-tax slabs, payroll rules and my payslips. A run calculates every employee's gross, deductions, tax, loan recoveries and net from attendance, leave and salary. After approval, finance **posts** the payroll journal and **pays** the net salaries. A posted payroll is read-only; corrections are reversals.

## Pay History and Leaving & Settlement

- **Pay History** (switch `hr.payHistory`): one screen per employee with every payslip, salary change, loan and settlement.
- **Leaving & Settlement** (switch `hr.leavingProcess`): resignation or termination request, approval, notice period, clearance checklist, then the full and final settlement (last salary, leave encashment, gratuity, PF, notice pay, loans) approved, posted and paid.

## HR Setup

Employees, Departments, Designations, Work Locations, Managers, Employee Types, Employee Categories, Cost Centers, Banks and Bank Branches.

## My HR (every employee)

Each employee's own page: attendance, leave balance and applications, payslips, loans and, where enabled, tax certificates.

## Switches

| Switch | Default | Effect |
|---|---|---|
| `hr.bankDisbursement` | Off | One salary transfer file per bank in each bank's layout, and a bank advice letter |
| `hr.payHistory` | Off | Pay History screen and report |
| `hr.taxCertificate` | Off | Yearly salary tax certificates; employees print their own |
| `hr.providentFund` | Off | Employee and employer PF in payroll, PF ledger |
| `hr.pfLoans` | Off | PF loans and withdrawals (needs Provident fund) |
| `hr.gratuity` | Off | Gratuity provision and payment at exit |
| `hr.leavingProcess` | Off | Leaving process and final settlement |

## HR reports

Monthly Attendance Summary; Lates, Absences & Missed Punches; Overtime; Leave Register; Leave Taken by Type; Payroll by Month; Payroll Cost by Department; Income Tax Deducted; Salary Register; Advances & Loans Outstanding; Pay History; Provident Fund Ledger; Gratuity Provision; Employee List & Turnover.

## Tips

- Import attendance daily, not at month-end; corrections are easier while memories are fresh.
- Keep preparing, approving and paying payroll with three different people.
- Employees can print their own payslips from My HR, which saves HR time every month.
