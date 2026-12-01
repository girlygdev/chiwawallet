# Chiwawallet Accounts Spec

Dec 1, 2026 · Girly Gado

Where your money is kept: Cash, plus debit cards and e-wallets, each with its own balance (owner, Dec 1). No canvas file yet; this follows the Bills and Savings screens ([`bills.md`](bills.md), [`savings.md`](savings.md)) and the style guide. Data model: `accounts` in [`../mvp-brief.md`](../mvp-brief.md).

Route: `/accounts` (`?add=1`, `?edit=<id>`, `?delete=<id>`), from More › MONEY on phones and the sidebar on desktop.

## 1. The numbers

| Value | Formula | Example |
| --- | --- | --- |
| An account's balance | starting balance + money in − money out ± transfers (`accountBalances()`) | ₱10,000 + ₱25,000 − ₱9,000 = ₱26,000 |
| Cash | the budget's opening balance + rows with no account ± transfers | ₱6,320 |
| Total | Cash + every account: the Dashboard's cash on hand | ₱32,320 |

- A starting balance is new money from the day the account is added: "+ ₱10,000 from new accounts" on the Dashboard and Plan (`dashboard.md`).
- A credit card purchase takes no account's money; paying the card does.

## 2. The list

- **Header:** eyebrow "₱32,320 in 3 places", h1 "Accounts", back to More on phones, **+ Add account** (sticker button on desktop, 44px + on phones).
- **Hero** (the page's one sticker element): "All your money", the total, and "Cash, cards and e-wallets".
- **List card:** one row per place, Cash first, then accounts by name:
  - A 40px icon tile (banknote for Cash, landmark for debit, smartphone for e-wallet), the name in weight 800, a 13px line: "Cash", "Debit", "E-wallet", and the balance on the right (Fredoka). A negative balance shows "−₱500" with no red (red is for deleting only).
  - Tapping an account opens Edit account. Cash isn't a link: its starting point is the opening balance (Settings).
- **Removed** (only when one still holds money): "Removed · still holds money" heading, the same rows in `text-3`, and the line "Move it out with a transfer to clear it." Removed accounts at ₱0 are hidden.
- **Credit cards:** a link row "Credit cards are in Debts" when the user has any.
- **Empty state** (no accounts): "Only Cash so far". "Add your debit cards and e-wallets to see where your money is. Just a name, like BPI or GCash." **Add account**.

## 3. Add and edit account

A sheet on phones, a dialog on desktop. Title "New account" or "Edit account"; subtitle "A debit card or e-wallet that holds money."

| Field | Control | Example |
| --- | --- | --- |
| Name | Text, 50px, max 40 | BPI |
| Type | Segmented: Debit · E-wallet | Debit |
| Starting balance (optional) | ₱ money input | 10,000 |

- **Hint under Name:** "Just a name. Never your card or account number."
- **Impact line** (`mint`): adding "Adds ₱10,000 to this period's money."; editing "Changes this period's money by +₱2,000." (or "−₱500"). None when nothing changes.
- **Starting balance can only change in the period the account was added** (owner, Dec 1). After that it's part of a past period's money, so the field is read-only with "Set when you added it on Nov 20. Use a transfer or an expense to correct it."
- **Errors:** "Name it, like BPI or GCash.", "You already have an account called BPI.", "Cash is already there. Pick another name.", "Enter ₱0 or more."
- **Edit** has a **Delete account** text link (or **Remove account** once it's been used).

## 4. Delete or remove (delete-pattern.md level 2)

- **Never used** (no transactions, transfers or bills on it): "Delete BPI?", "It disappears from your accounts." If it has a starting balance: "Your money goes down by ₱10,000, its starting balance." Button **Delete account**.
- **Used:** "Remove BPI?", "Past transactions stay in Activity. You won't be able to pick it again." Bills paid from it go back to Cash: "2 bills will be paid from Cash." If it still holds money: "₱26,000 is still in it and still counts in your total." Button **Remove account**.
- Focus starts on **Keep it**; no undo.

## 5. Transfers (added Dec 1, task 2e)

Money moved between any two places: BPI → GCash (cash-in), GCash → Cash, BPI → Cash (ATM withdrawal). The total stays the same, less any fee.

- **Move money:** a Soft button under the hero, once there's an account. Opens a sheet "Move money", "Between Cash, your cards and e-wallets. Your total stays the same."

| Field | Control | Example |
| --- | --- | --- |
| From · To | Two dropdowns side by side: Cash, then accounts (removed ones only on a transfer that has them). Defaults: the first account → Cash | BPI → GCash |
| Amount | ₱ money input | 2,000 |
| Fee (optional) | ₱ money input; hint "Like ₱15 for InstaPay. Saved as a Bank fees expense from the From place." | 15 |
| Date | Date button; not in the future, not before the first period | Today, Dec 1 |
| Note (optional) | Text, max 100 | ATM withdrawal |

- **Impact line** (`mint`): "BPI ₱10,000 → ₱7,985 · GCash ₱1,500 → ₱3,500", then "Your total stays the same, less the fee."
- **Errors:** "Pick two different places.", "Enter an amount above ₱0.", "Enter ₱0 or more." (fee).
- **The fee** is an ordinary expense in **Bank fees** (Needs), from the From place, noted "Transfer fee: BPI → GCash". It's linked to its transfer: editing the transfer changes, adds or removes it; deleting the transfer deletes it.
- **Recent transfers:** the 20 newest, under Where it is: "BPI → GCash", "Dec 1 · ₱15 fee · ATM", and the amount with no sign. Tapping one opens Edit transfer, which has **Delete transfer**.
- **Delete** (level 2, hard delete): "Delete this transfer?", "The money goes back to where it came from." plus "Its ₱15 fee is deleted too." Keep it is focused first; no undo.
- **In Activity (task 2f):** listed under the period's transactions as "Moved between accounts" (`activity.md`).

## 6. Fix before building

1. No canvas design: built from this spec. Check it on a phone.
2. The Removed section's "Move it out with a transfer" line has no button yet; Move money works from the top of the page.
