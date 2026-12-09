# Point of Sale (POS)

The Point of Sale is a fast till for counter sales. Products are found by name, code or barcode, the bill is paid in cash, by card or (where allowed) on credit, a receipt is printed, and stock and accounts are updated at once from the till godown.

## Who uses it

| Role | Work |
|---|---|
| Cashier | Opens the shift, sells, takes payment, prints receipts, makes refunds, closes the day |
| Store / Accounts Manager | Shift review, reports, products |
| Holder of `pos.manage` | Access to `/pos` |
| Holder of `pos.credit` | Credit sales to a customer account (when enabled) |
| Administrator | Gives each cashier a POS shift on Admin → Logins & Roles, and keeps the shift list on Admin → POS shifts |

## The POS flow

1. **Open the shift** with the opening float (Shift & day close → **Open shift**).
2. **Sell:** search by name or code, or scan the barcode; click a product tile to add it to the bill.
3. **Pay:** **Pay** at the bottom of the bill; choose Cash, Card, both, or Credit to a customer account. Change is worked out.
4. **Receipt** prints; the sale is posted to stock (tran 5) and to the accounts set in Account Settings → POS.
5. **Refund** a bill from its receipt number.
6. **Close the day** with the cash counted; differences show straight away.

## POS home

Address `/pos`. A greeting for the cashier, today's figures (net sales, cash sales, card, this month) and big tiles for **Sell**, **Refund**, **Receipts**, **Shift & day close** and **Reports**. The top bar has the same sections plus **Products** and **Categories**, the shift status and **Sign out**.

## Sell

The left side is the product grid with the search box (it also takes barcode scans) and category chips; each tile shows name, code, price and stock. The right side is the bill: the customer (Walk-in Customer by default, or a customer account for credit), the lines, subtotal, tax and total, buttons for **Hold**, **Recall**, **Discount** and **Clear**, and **Pay**.

## Receipts

Every bill of the chosen dates with paid by, customer, cashier and total; refunds are marked. Open one to reprint it or refund it.

## Refund

Type or scan the receipt number, pick the items and quantities coming back and confirm. Stock returns to the till godown and the refund is booked against the original bill, so nothing is refunded twice.

## Shift & day close

**Open shift** with the opening float; during the day the panel shows sales, refunds, cash, card and on-account totals; closing with the counted cash gives the day-close (Z) report. Recent shifts are listed below.

## Reports and products

- **Reports:** Daily sales, Receipts, Sales by item, By payment method, By cashier, Refunds.
- **Products / Categories:** the till's product list with prices and pictures (from the item master).

## Settings and switches

**Settings → Point of Sale:** till godown, walk-in customer account, tax, rounding and receipt layout. Stock checking for POS follows Settings → Stock checking (type *POS*).

| Switch | Default | Effect |
|---|---|---|
| `pos.creditSales` | Off | The till offers *Credit*: the unpaid part is debited to the customer picked on the bill (needs `pos.credit`) |
| `pos.requireShift` | Off | A cashier must open a shift before the first sale and close it with the cash counted |

## Tips

- Use a barcode scanner: the search box takes scans directly.
- Close every shift at the end of the day so cash differences are found the same day.
- Use **Hold** to park a bill while a customer fetches another item, and **Recall** to finish it.
