---
name: Daily cashbook accounting
description: Accounting boundary between the Gomrok daily cashbook, truck profit, and partner settlements.
---

Vehicle net profit includes direct truck expenses plus only actual daily-ledger expenses explicitly linked to that vehicle. Daily income, customer payments, partner settlements, Saraf advances, Saraf repayments, and border-expense advances do not reduce vehicle profit. A border advance leaves cash when paid, but only its actual linked border expense reduces profit when settled; returning unused advance cash is a separate inflow. A new border expense paid from remittance cash is linked to both its vehicle (profit) and its funding remittance (cash balance).

Outstanding partner share is calculated from all linked-remittance profit currently recorded, multiplied by the partner's share, minus recorded settlements. Historical payouts that are absent from the ledger will overstate the displayed outstanding share and should be entered when reconciling.

**Why:** After reviewing real remittance and Saraf figures, the user chose to deduct actual linked expenses only; treating loans or repayments as expenses would distort profit or count a cost twice.

**How to apply:** Deduct a daily transaction from a vehicle only when `transaction_type` is `expense` and it has that vehicle's ID. Leave unlinked daily expenses outside vehicle profit. Record a border advance as a cash outflow, not as income or expense; link each actual border expense to that advance so settlement reduces profit once without reducing cash a second time. Record returned unused advance as a cash inflow. Any daily expense funded from a specific remittance reduces that remittance's cash after Saraf deductions; if a vehicle is also linked, it must belong to the same remittance. Border expenses with a funding link require a matching vehicle. Do not enter the cost twice. Saraf advances and repayments affect the Saraf balance, not profit. Keep daily cash totals separate; partner settlements reduce unpaid partner share but are not company expenses. Do not mix USD with AFN.

For vehicle settlements, keep Saraf/remittance receipts separate from customer invoices and payments. A remittance's actual available cash is based only on receipts recorded from the Saraf after Saraf deductions; do not infer historical receipts from the gross remittance. When one remittance covers several vehicles and actual per-vehicle amounts are unavailable, allocate deductions and receipts equally across those vehicles, capped at each vehicle's amount.

**Why:** The user confirmed that customer accounts are settled independently and chose equal per-vehicle allocation; showing unrecorded historical receipts as cash would create misleading balances.

**How to apply:** Keep remittance/Saraf and customer invoice/payment balances in separate fields and reports. Show unknown cash receipt history as unrecorded until confirmed; use equal capped allocation for group remittances unless the user supplies vehicle-specific figures.

Ghofran's personal income/expense entries and company-share settlements remain in separate ledgers. The personal account may show a display-only all-time AFN total: personal net AFN plus the 52% company share remaining after recorded settlements. USD stays separate.

**Why:** The user asked to combine Ghofran's personal account and 52% company share in the display only, while keeping source records separate and subtracting recorded share settlements.

**How to apply:** Do not move or duplicate personal transactions or partner settlements. Derive the combined AFN display from the all-time personal AFN net and the outstanding 52% share after settlements. Keep USD outside this total and preserve the existing separate ledger and payout views.

Partner payouts are attributed only to the vehicles the user selects. When one payout covers multiple selected vehicles, allocate it in proportion to each vehicle's unpaid partner share; a full payout clears those selected share balances without changing vehicle profit or history.

**Why:** The user chose selected vehicles and proportional allocation, and wants a settled vehicle's unpaid share to become zero without erasing its profit.

**How to apply:** Limit a payout to both the partner's overall remaining share and the selected vehicles' combined unpaid shares. Keep each vehicle-linked settlement as a financial ledger record and never treat the payout itself as an expense.

Personal partner draws made before final accounting are cash outflows, not company or vehicle expenses. Keep them in a separate partner-draw ledger, record whether company cash or a specific remittance paid them, and subtract the amount from that same partner's future share. If remittance cash is the source, require an actual recorded receipt and reduce that remittance's available cash.

**Why:** The user explicitly asked to record a partner's personal use separately before accounting, fund it from company cash or a remittance, and deduct it from the same partner's later share.

**How to apply:** Use a distinct daily transaction type for partner draws. Do not add it to operating expenses or truck profit. Subtract draws from partner share alongside settlements; allocate the portion covered by currently earned vehicle shares proportionally, and retain any excess as a negative partner balance against future profit. Remittance-funded draws must name the remittance and reduce only its recorded available cash.

For an explicitly approved repair of a missing parent link, preserve the financial ledger row and its amount, date, and description; only clear the approved broken foreign-key reference. Explain that an unlinked daily expense no longer reduces that vehicle's profit and an unlinked Saraf repayment no longer reduces a specific remittance balance. Require a fresh backup and a final confirmation before changing the link.

**Why:** The user approved repairing only confirmed orphan references and chose to keep the transaction records rather than delete financial data.

**How to apply:** Verify the parent is genuinely absent, skip synced or conflicted rows, restrict the repair to approved references, persist the cleared link locally, and send the explicit null through normal sync after the user reviews it.
