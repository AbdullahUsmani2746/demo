# Fixed Assets

The Fixed Assets module keeps a register of every machine, vehicle, computer and building: what it cost, who holds it, where it is, what it is worth today and what happened to it. Depreciation is calculated and posted in one run each month, and disposals post their gain or loss automatically.

## The asset life cycle

| Step | Who | Screen | Books |
|---|---|---|---|
| 1. Buy | Store / Admin | Fixed Assets → Fixed Assets GRN | Assets numbered; registered and capitalised (Dr asset, Cr vendor) when `fixedAssets.autoRegisterFromGrn` is on |
| 2. Register | System | Fixed Asset Register | Cost, in-service date, holder, category |
| 3. Depreciate | Accounts | Depreciation Run | One journal per month: Dr depreciation expense, Cr accumulated depreciation |
| 4. Move | Admin | Fixed Asset Relocation | New department / employee / location, kept as history |
| 5. Dispose | Accounts | Fixed Asset Disposal | Asset removed; gain or loss posted (switch `fixedAssets.disposalPosting`) |

## Fixed Assets GRN

**Where:** Fixed Assets → Fixed Assets GRN. Receive assets from a vendor like any GRN: vendor, items, quantities and cost. Each unit gets its own asset number. Once its assets are registered, the GRN can no longer be edited or deleted.

## Fixed Asset Register

**Where:** Fixed Assets → Fixed Asset Register. Every asset with cost, accumulated depreciation, net book value (NBV), holder and status. Open an asset to see its own settings (changeable until its first depreciation), its movement history, its depreciation schedule and, for a disposed asset, **Reverse disposal**.

## Depreciation Run

**Where:** Fixed Assets → Depreciation Run. Choose a month, preview the depreciation per asset and the journal, then **Post**. Months are posted in order, once each; the newest run can be reversed (a mirror journal). The posted journal is read-only.

## Relocation and Disposal

- **Fixed Asset Relocation** moves assets to a new department, employee or location; the Fixed Asset Movement report keeps the history.
- **Fixed Asset Disposal** records a sale or write-off with the proceeds and the customer or bank. With posting on, it books Dr accumulated depreciation, Dr customer / bank, Cr asset cost and the gain or loss.

## Setup

- **Fixed Asset Items** and **Fixed Asset Categories**: each category's useful life, method, rate and accounts.
- **Settings → Fixed assets**: company rules such as first and last month of depreciation and defaults.

## Switches

| Switch | Default | Effect |
|---|---|---|
| `fixedAssets.autoRegisterFromGrn` | Off | Saving a Fixed Assets GRN registers the assets and posts capitalisation |
| `fixedAssets.depreciation` | Off | Depreciation Run screen and Depreciation Schedule report |
| `fixedAssets.disposalPosting` | Off | A disposal posts its gain / loss journal |
| `fixedAssets.relocation` | Off | The Relocation voucher (off: the holder is changed on the asset) |

All four are off by default; screens and reports for switched-off features are hidden.

## Reports

| Report | Use it to |
|---|---|
| Fixed Asset Register Report | Cost, depreciation and NBV per asset |
| Fixed Asset Movement | Relocation history |
| Depreciation Schedule | Month-by-month depreciation |
| Disposal Gain / Loss | Disposals and their result |

## Tips

- Set category defaults before the first GRN; every asset then starts with the right life and accounts.
- Run depreciation before locking the month.
- Tag each asset with its number so physical verification matches the register.
