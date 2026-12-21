# Inventory

## Items and rolls

- **Roll media** (Star Flex, Normal Flex, Vinyl, Backlit, Sticker…) is tracked **per roll** in sq ft. Each roll gets a code (`R-0001`) with width, length, total and remaining sq ft.
- **Other items** (ink in litres or kg, materials by kg, eyelets in boxes, frame material in running ft, standees and others in pieces) are tracked by quantity.
- Each item has a **low-stock level**; the dashboard lists items below it. For roll media the level applies to the total across all rolls.

## How stock changes

Every change is a row in the append-only stock ledger with who, when, why, and the balance after. Balances on items and rolls are kept in step under row locks, so two people recording usage at the same time can't overdraw a roll.

## Order material tracking

The owner chooses **Automatic** or **Manual** in **Settings → Shop → Material tracking**. New shops and existing shops start in Manual mode to preserve the current workflow.

- In **Automatic** mode, configure each rate-card media type with its raw-material recipe. A recipe can use a quantity per piece, per sq ft, or once per order line. Confirming an order checks all required stock first; if a quantity cannot be calculated or any material is short, nothing is deducted and the order's required and available quantities remain visible from Order Details.
- Roll media uses each order line's printed area. Each piece is assigned to the smallest fitting available roll first. An order with any shortage is not partially deducted.
- In **Manual** mode, record actual quantities from **Order Details**. Fractional quantities are supported to two decimal places. Roll use requires choosing a fitting roll.
- Cancelling an order restores its automatic deductions through new ledger entries. Manual usage remains in the ledger.
- Editing an active order recalculates its automatic deductions against the revised lines.

| Event | Who | Effect |
|---|---|---|
| Opening stock (go-live) | Owner | Adds quantity or part-used rolls |
| Purchase | Owner | Adds stock; roll lines create one roll each (`count × width × length`) |
| Order confirmation (Automatic mode) | System | Deducts all configured raw materials and roll media, or records a shortage without partial deductions |
| Order Details (Manual mode) | Operator / owner | Deducts the actual quantity of each material used |
| Job material (leaving Printing) | Operator / owner | Deducts sq ft used from the chosen roll; optional wastage |
| Usage | Operator / owner | Deducts ink, eyelets, frame material… |
| Wastage | Operator / owner | Misprints, test prints, trimming (reason required) |
| Adjustment after count | Owner | Sets a roll or item to the counted quantity (reason required) |
| Mark roll finished | Owner | Writes off the leftover as wastage and closes the roll |

Purchases can be edited later. Stock changes from item or quantity corrections are recorded in the ledger; an edit that would reduce non-roll stock below zero is blocked, and rolls that have been used or adjusted cannot be replaced from the purchase. A purchase can also be deleted from the list: this cancels it, keeps its bill photo and audit history, and posts stock reversals to the ledger. Deletion is blocked if non-roll stock is no longer available or any purchased roll has been used or adjusted. A supplier bill photo can also be saved as a pending purchase without item lines; it does not add stock until the bill is itemized later.

A deduction that would take a roll below zero is refused with a clear message; the owner fixes the count with an adjustment. When the print's shorter side is wider than the chosen roll, a warning is shown (it can still be saved, e.g. for tiled prints).

## Material vs sales

The report compares, per material and period: sq ft **billed** (including minimum charges), sq ft **printed** (actual size), sq ft **used** from rolls, and **wastage**. A large "used − printed" difference points to unrecorded reprints or wastage; a negative one usually means jobs moved past Printing without recording material.
