# munafa

Munafa is a profit ledger for Indian street vendors. This first step is its "brain": one API endpoint that turns a vendor's message into ledger entries, plus a plain test page at `/test`.

Built with Next.js (App Router, TypeScript, Tailwind) and deployed on Vercel.

## Environment variables

Copy `.env.example` to `.env.local` for local development, or add the same names in Vercel under Project → Settings → Environment Variables. Never commit real values.

| Name | Where it's used | Notes |
|---|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | Server (and later the browser) | Your Supabase project URL |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Browser, later | Not used by `/api/voice` yet |
| `SUPABASE_SECRET_KEY` | Server only | Writes to `voice_notes` and `entries`. Never prefix with `NEXT_PUBLIC_` |
| `ANTHROPIC_API_KEY` | Server only | Used to read vendor messages with Claude |
| `ANTHROPIC_MODEL` | Server only, optional | Defaults to `claude-haiku-5-5` |

Files that use the secret keys import `server-only`, so the build fails if browser code ever imports them.

## `POST /api/voice`

Takes `multipart/form-data`. It works in two steps: read the message, then confirm and save.

Rules for every request:
- `channel` must be `web_demo` (`whatsapp` is turned off until the webhook signature check exists).
- For `web_demo`, `vendor_id` must be the demo vendor `00000000-0000-0000-0000-000000000001`.
- An `audio` field is rejected for now; send text.
- `text` and `transcript` can be at most 1,000 characters.
- Logs hold only metadata (vendor, channel, lengths, counts), never message text.

### Step A: read the message (`confirm` absent or `false`)

Fields: `vendor_id`, `channel`, `text`.

Claude reads the message with a tool call, so the output is always valid JSON. Nothing is saved.

```json
{
  "transcript": "aloo 300, tel 120, bikri 1350, Sharma ji ka 200 udhaar",
  "entries": [
    { "type": "stock_purchase", "item": "aloo", "quantity": null, "unit": null, "amount": 300, "counterparty": null, "paid_by": null }
  ],
  "needs_clarification": false,
  "question": null,
  "saved": false
}
```

If an amount is missing, or an udhaar entry has no person's name, `needs_clarification` is `true` and `question` holds one short Hindi question (e.g. "Kisko udhaar diya?"). In that case `amount` can be `null`; fill it in before Step B.

Claude's instructions live in `src/lib/extract-prompt.ts`; edit that file to change how messages are understood.

### Step B: confirm and save (`confirm` = `true`)

Fields: `vendor_id`, `channel`, `transcript`, `entries` (a JSON string; it may be edited).

Claude is not called. Every entry needs a known `type` and an `amount` that is a number ≥ 0; udhaar entries also need a `counterparty`. If any entry is invalid, nothing is saved and the response lists each problem by index.

Then it saves one `voice_notes` row (`status = 'confirmed'`) and the entries linked to it (`entry_date` = today in India, `source = 'typed'`), and reads `daily_totals` for today and yesterday.

```json
{
  "transcript": "...",
  "entries": [ ... ],
  "saved": true,
  "summary": {
    "sales": 1350, "costs": 470, "profit": 880,
    "biggest_cost": { "type": "stock_purchase", "item": "aloo", "amount": 300 },
    "vs_yesterday": { "yesterday_profit": 760, "change": 120 }
  },
  "reply_hi": "Aaj ki bikri ₹1,350, kharcha ₹470, munafa ₹880. Sabse bada kharcha: Aloo ₹300. Kal se ₹120 zyada munafa.",
  "reply_en": "Today's sales ₹1,350, costs ₹470, profit ₹880. Biggest cost: Aloo ₹300. ₹120 more profit than yesterday."
}
```

`vs_yesterday` is `null` when there is no row for yesterday. The replies are built from a fixed template in `src/lib/reply.ts`; Claude never writes the numbers.

### Errors

Errors return `{ "error": "..." }` with a status: 400 (bad input), 403 (channel or vendor not allowed), 413/415 (wrong body), 502 (Claude failed), 500 (database failed).

## Testing

Open `/test` on a deployment: type a message, press **Send**, check or edit the entries, then press **Confirm** to save them for the demo vendor.

## Ledger page: `/ledger/<vendor_id>`

A mobile-first page (works at 360px) that reads the ledger on the server. Until vendor access (link and PIN) is built, only the demo vendor `00000000-0000-0000-0000-000000000001` is allowed; any other id shows "Not found". "Today" is always today in India (`Asia/Kolkata`).

Every number comes from the `daily_totals` and `udhaar_balances` views or from plain sums over `entries` rows (`src/lib/ledger-calc.ts`). There's no AI on this page and no hard-coded numbers.

Top of the page:
1. **Aaj ka munafa**: today's profit from `daily_totals`, green or red, with "Bikri ₹… − kharcha ₹…". With no row for today it shows "Aaj abhi koi entry nahi" and yesterday's profit. The 🔊 button reads it aloud in Hindi with the browser's speech synthesis.
2. **Sabse bada kharcha**: the item with the highest `stock_purchase` + `running_cost` total over today and the 6 days before (items grouped ignoring case; entries with no item grouped as "Maal" or "Kharcha"), with its share of those costs.
3. **Udhaar**: the total `owed_to_vendor` from `udhaar_balances`; tap to see names and amounts.

Below: a 7-day profit bar chart (best day highlighted; days with no row show "—"), the latest tip from `tips` (hidden if there is none), entries from the last 30 days (at most 200) grouped by day, and a progress bar toward the vendor's goal using this month's total profit.

Labels are Hindi by default; the हिं/EN toggle is remembered in the browser.

## `PATCH /api/entries/[id]` and `DELETE /api/entries/[id]`

Used by the entry editor on the ledger page. Both check that the entry exists and belongs to the demo vendor (404 otherwise).

- `PATCH` takes JSON `{ "item"?: string | null, "amount"?: number }`. `amount` must be a number ≥ 0; `item` is trimmed, at most 100 characters, and an empty value clears it. The row's `source` becomes `corrected`. Returns `{ "entry": { ... } }`.
- `DELETE` removes the entry. Returns `{ "deleted": true }`.

Errors return `{ "error": "..." }` with 400, 404, 413, 415 or 500. Logs hold only metadata.
