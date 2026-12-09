# Lab (BOM & Recipe)

The Lab module holds the company's formulas. A **Bill of Materials (BOM)** says which materials, in which proportions, make one product; a **Recipe** adds the step-by-step instructions. Production, costing and dispatch all read these formulas, so a change made in the Lab is used everywhere at once.

## Who uses it

| Role | Work |
|---|---|
| Lab / R&D, Production Manager | Create and maintain BOMs, recipes and machine instructions |
| Production Officer | Loads a BOM or recipe into a process order |
| Costing / Management | Grand Master BOM and Material Usage BOM to understand cost and material use |

## The flow

1. **Create the BOM** of a product: its materials and percentages.
2. **Mark it Active.** Production uses the active BOM.
3. Optionally **write a Recipe** with the sequence of materials and instructions.
4. Production creates a **Process Order** from the BOM (default) or the Recipe (switch `production.processOrderSource`). The issuances are scaled to the quantity being made.
5. Costing values the product from its BOM; the Grand Master BOM explodes it down to raw materials.

## BOM

**Where:** Lab → BOM. Address `/accounting/material?tab=bom`.

The list shows every BOM with its product, version, status and total percentage. Click one to see the **BOM View**: each material with its percentage and quantity, and a total row that stays at the bottom while you scroll. Materials can be re-ordered by dragging.

**Create a BOM**

1. Click **New** (**Alt+N**).
2. Choose the **product** and the batch size.
3. Add each **material** with its **percentage** (or quantity). The running total is shown.
4. Set the status to **Active** or **Inactive**.
5. Save. The server checks the total against the rule in `bom.percentRule`.

## Recipe

**Where:** Lab → Recipe. A recipe is a numbered sequence of steps: item, description and percentage, or an instruction such as "mix for 20 minutes at 60 °C". Steps are re-ordered by dragging. Only one recipe per item can be active; saving a new active recipe makes the old one inactive.

## Machine

**Where:** Lab → Machine. Machine instructions (machine, settings, timings) that production staff follow and that can be attached to a process order.

## Grand Master BOM

**Where:** Lab → Grand Master BOM. One product exploded through every BOM level down to raw materials: a summary, a tree, a flat table and a two-product comparison. Read-only, with Excel and print export. Use it to answer "how much of this raw material is in that finished product?".

## Material Usage BOM

**Where:** Lab → Material Usage BOM. The reverse view: for a material, every product that uses it and how much. Use it before changing or replacing a raw material.

## Switches that change the Lab

| Switch | Default | Effect |
|---|---|---|
| `bom.percentRule` | SMS rule | *SMS rule*: a finished good's BOM totals 100 % when made (99–111 % when edited, up to 110 % may be typed), any other BOM exactly 100 %. *Exactly 100 %* for every BOM. *No check* |
| `bom.oneActivePerItem` | Off | Saving an Active BOM makes the item's other active BOMs Inactive (like recipes). Off: a second active BOM is only warned about |
| `production.processOrderSource` | BOM (optional) | *Recipe (required)*: every new process order must name a recipe |
| `production.bomRequired` | Off | Every production item of a new process order must name its BOM |
| `production.autoLoadBom` | Off | Picking the product on a process order loads its active BOM straight away |

## Lab reports

| Report | Use it to |
|---|---|
| BOM Report | Print or export BOMs with materials and percentages |
| Master Sample Report | Lab samples and their results |

## Tips

- Keep one active BOM per product so production and costing always agree.
- Before changing a raw material, check Material Usage BOM to see every product affected.
- Use the two-product comparison in Grand Master BOM to explain cost differences between similar products.
