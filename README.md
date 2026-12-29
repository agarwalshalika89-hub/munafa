# munafa

Munafa is a profit ledger for Indian street vendors. The app is at `/aaj`; the front page (`/`) is a public "Try Munafa" demo chat; `/api/voice` is the "brain" that turns a vendor's message into ledger entries, and `/test` is a plain test page for it.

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
| `EVAL_PASSWORD` | Server only, optional | Password for `/eval`. Unset turns the eval off |
| `SARVAM_API_KEY` | Server only | Sarvam AI speech-to-text for voice notes. Unset: every voice note gets the "dobara boliye" reply |
| `SARVAM_STT_MODEL` | Server only, optional | Defaults to `saaras:v3` (sent with `mode=codemix`; other models, like `saaras:v4`, get no `mode`) |

Files that use the secret keys import `server-only`, so the build fails if browser code ever imports them.

## `POST /api/voice`

Takes `multipart/form-data`. It works in two steps: read the message, then confirm and save.

Rules for every request:
- `channel` must be `web_demo` (`whatsapp` is turned off until the webhook signature check exists).
- For `web_demo`, `vendor_id` must be the demo vendor `00000000-0000-0000-0000-000000000001`.
- `text` can be at most 1,000 characters; Step B's `transcript` (the whole thread) at most 3,000. Line breaks count as one character (multipart's `\r\n` is read as `\n`).
- Logs hold only metadata (vendor, channel, lengths, counts, audio size, format and length), never message text, transcripts or audio.

### Step A: read the message (`confirm` absent or `false`)

Fields: `vendor_id`, `channel`, either `text` or `audio` (not both): what the vendor just said, and `thread` when that is an answer to a question.

#### Questions and answers (`thread`)

An answer is never glued onto the original text. When Step A asked a question, send the answer as `text` or `audio`, with `thread` (a JSON string): the thread so far plus the question being answered.

```json
{ "message": "aloo 300, tel 100", "clarifications": [], "question": "Bikri kitni hui?" }
```

Claude reads the original message and each question and answer as separate parts (`src/lib/thread.ts`), and returns entries for all of it. The latest answer overrides any earlier, conflicting number: "nahi, 2900" replaces 2000. The response has the updated `thread` (`{ message, clarifications: [{ question, answer }] }`) and `transcript`, the thread as text for Step B:

```
aloo 300, tel 100
Sawaal: Bikri kitni hui?
Jawab: 1500
```

**At most one question per message.** Once a question has been asked in a thread, `needs_clarification` is always `false` (enforced in code, `normalise` in `src/lib/extract.ts`) and the best entries come back. An amount still missing is `null`, and the read-back card asks for it.

Limits: `message` and each `answer` at most 1,000 characters, each `question` at most 200, at most 2 earlier clarifications. A bad `thread` gets 400. Logs show only how many clarifications there were.

#### Voice notes (`audio`)

`audio` is a file: WebM (Chrome, Android), Ogg/Opus (WhatsApp, Firefox) or MP4/M4A (Safari, iPhone), at most **2 MB** and **30 seconds** (Sarvam's limit for one request; our promise to vendors is a 20-second note).

1. The format is checked from the file's first bytes, not its name or type. Anything else gets 415 (`code: "audio_format"`). Nothing is converted.
2. The length is read from the file where it says (Ogg granule, MP4 `mvhd`/`mehd`, WebM `Duration` or last block; `src/lib/audio.ts`). Over 30 seconds (plus 0.5 s for recorder lag) gets 400 (`code: "audio_too_long"`); over 2 MB gets 413 (`code: "audio_too_large"`). If the file doesn't say, Sarvam decides.
3. The file is sent to Sarvam AI's speech-to-text (`POST https://api.sarvam.ai/speech-to-text`, header `api-subscription-key`) as a multipart `file` with its name and type (fetch sets the `Content-Type` boundary), with `model` from `SARVAM_STT_MODEL` and `language_code=unknown`; `saaras:v3` also gets `mode=codemix`, so Hindi, English and Hinglish come back as spoken, in Latin letters, like typed messages (`src/lib/stt.ts`). The key is trimmed; a key with characters a header can't carry (spaces, quotes, "…") is refused before any request.
   - When it fails, the log line (`event: "stt_failed"`) has `error` with the thrown error's `name`, `message` and `cause` (e.g. `ENOTFOUND`, `ECONNRESET`, a certificate error), or Sarvam's `status`, `code`, `message` and `request_id`. Never the audio, the transcript or the key.
4. The transcript goes into the same extraction as typed text. The response is the same as for text, plus `heard` (the words heard).

The audio is held in memory for the request only: never written to disk, storage or the database. `voice_notes.audio_url` stays empty.

If Sarvam fails, can't be reached, `SARVAM_API_KEY` is missing (502), or it hears nothing (422), the reply is `{ "error": "Awaaz saaf nahi aayi, dobara boliye ya likh dijiye.", "code": "not_heard" }`.

A spoken answer to a question is sent the same way: `audio` plus `thread`. Its transcript becomes the newest answer.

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

If the vendor clearly says nothing happened today (e.g. "aaj kuch nahi becha"), `entries` is empty and `needs_clarification` is `false`: there is nothing to save. Any other message with no entries (e.g. "hello") gets a question.

If an amount is missing, or an udhaar entry has no person's name, `needs_clarification` is `true` and `question` holds one short Hindi question (e.g. "Kisko udhaar diya?"). In that case `amount` can be `null`; fill it in before Step B.

**Partial days are normal.** A message with only costs, or only sales, is complete: no question about the missing half.

**Profit is never an entry.** If the vendor states a profit ("munafa 2000"), Claude sets `profit_mentioned`; if no sale amount was given, the question is "Aaj ki bikri kitni hui?" (also enforced in code).

Claude's instructions live in `src/lib/extract-prompt.ts`; edit that file to change how messages are understood.

Item names are always one short, lowercase Hinglish name, the same name for the same thing: `aloo` (aaloo, potato), `tel` (oil), `dhaniya-pudina` (coriander, mint, hara masala), `auto` (auto fare, rickshaw), `chaat` (sales of chaat). Anything else uses the simplest Hinglish word the vendor used. A sale with no item has `item: null`.

### Step B: confirm and save (`confirm` = `true`)

Fields: `vendor_id`, `channel`, `transcript` (the `transcript` Step A returned: the whole thread), `entries` (a JSON string; it may be edited), `source` (`voice` or `typed`; default `typed`).

Claude is not called. Every entry needs a known `type` and an `amount` that is a number ≥ 0; udhaar entries also need a `counterparty`. If any entry is invalid, nothing is saved and the response lists each problem by index.

Then it saves one `voice_notes` row (`status = 'confirmed'`) and the entries linked to it (`entry_date` = today in India, `source` as sent: `'voice'` for voice notes, `'typed'` otherwise), and reads `daily_totals` for today and yesterday.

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

Until today has a sale, the reply never says "nuksaan": it is "Kharcha ₹900 likh liya. Bikri baad mein bhej dijiye." ("Costs ₹900 noted. Send today's sales later."), or "Likh liya. Bikri baad mein bhej dijiye." when there are no costs either (e.g. only udhaar). The 🔊 speech follows the same rule.

### Errors

Errors return `{ "error": "..." }` with a status: 400 (bad input, or a voice note over 30 seconds), 403 (channel or vendor not allowed), 413/415 (body or voice note too large, wrong body or audio format), 422 (voice note heard nothing), 502 (Sarvam or Claude failed), 500 (database failed). Voice note errors also carry a `code` (`audio_too_large`, `audio_too_long`, `audio_format`, `not_heard`) so the chat can explain them in Hinglish.

## Testing

None of the automated tests need real keys: Supabase, Claude and Sarvam are mocked or faked.

| Command | What it runs |
|---|---|
| `npm run lint` | ESLint |
| `npm run typecheck` | `next typegen`, then `tsc --noEmit` |
| `npm test` | Vitest unit tests (`tests/unit/`: ledger sums, labels, reply and speech text, entry validation, India dates, clarification rules, eval comparison, audio format and length checks) and route tests (`tests/routes/`: `/api/voice`, `/api/entries/[id]`, `/api/demo/reset`, `/api/eval`, with Supabase replaced by an in-memory fake and Claude and Sarvam mocked; voice notes cover WebM/Ogg/MP4 success, a real multipart request sent with Node's fetch to a local fake Sarvam, empty transcript, Sarvam failures and what gets logged, bad keys, too large, too long and wrong format, using the tiny files in `tests/helpers/audio-fixtures.ts`) |
| `npm run test:e2e` | Playwright smoke tests (`tests/e2e/`) at 360px and 1280px. It builds the app and runs it against a fake Supabase server (`tests/e2e/fake-supabase.mjs`); Step A of `/api/voice` is stubbed in the browser. Covers the demo page, chip → read-back → Badlo → Sahi hai, voice note → "Maine suna" → Sahi hai (with a fake mic), a blocked mic, clarification, "nothing today", errors, demo reset, the ledger page, `/eval`, and no sideways scrolling; and the app (`app.spec.ts`): Home, the bottom bar, Bolo, double-size text and installing. Screenshots go to `test-results/` (gitignored). |

**CI:** `.github/workflows/ci.yml` runs lint, type check, `npm test` and the build on every pull request (and on pushes to `main`). It needs no secrets.

**Claude Code skill:** `.claude/skills/test/SKILL.md` tells every Claude Code session how to test: all of the above plus the smoke tests with screenshots, then a short pass/fail report. It's used before every pull request.

**By hand:** open `/test` on a deployment: type a message and press **Send** (or pick a voice note file, such as a WhatsApp `.ogg`, and press **Send audio**), check or edit the entries, then press **Confirm** to save them for the demo vendor.

## AI accuracy eval: `/eval`

Checks how well Claude reads vendor messages, using the cases in `src/lib/eval-cases.ts` (add more there). Run it on the Vercel preview whenever `src/lib/extract-prompt.ts` or `src/lib/extract.ts` changes.

- Set `EVAL_PASSWORD` in Vercel (server only). Without it the eval is turned off. The page asks for the password and the server checks it, so strangers can't spend API credit.
- **Run** checks the password, then calls `POST /api/eval` once per case, at most 3 at a time. Each call runs only Step A (the existing `extractEntries`) for one case by its id. It never accepts free text and never writes to the database.
- A case passes when `needs_clarification` matches and, where the case lists entries, the entries match as a set on type and amount (extra or missing entries fail). Item and counterparty are compared, ignoring case, only where the case gives them. Clarification cases with no entries listed check only the question. The comparison is in `src/lib/eval-compare.ts`.
- A case can be a thread: `clarifications: [{ question, answer }]` after the message, sent to Step A as a thread (cases 23 and 24). The page shows the questions and answers under the message.
- The page shows the score ("22/24 passed"), how long the run took, and a table of each message, pass/fail and what differed.

## The app: `/aaj`, `/bolo`, `/khata`, `/samjho`, `/profile`

The branded app for vendors, in `src/app/(app)/`. Until vendor access exists it shows the demo vendor's data to everyone.

- **Brand:** `public/brand/` holds the logos, icons, fonts and tokens. `Munafa-Brand-Guidelines.pdf` there is the design source of truth. Colours and type sizes come from `tokens/munafa.css`; DM Sans has no Hindi letters, so Noto Sans Devanagari (downloaded from Google Fonts at build time and self-hosted) fills in. Icons are inlined in `src/components/brand-icon.tsx` so they take the text colour; a test checks they match the files.
- **Bottom bar** (`src/components/bottom-bar.tsx`): 80px, above the phone's safe area. The gold mic is the only filled gold circle on screen.
- **Home, `/aaj`** (`src/components/home-view.tsx`): today's profit, sales and costs, the last 7 days, the change from yesterday, today's entries and the goal. **Suno** reads today's profit aloud in Hindi with the browser's speech (`src/lib/speech-hi.ts`, as in the ledger). It reads the same data as the ledger page (`getLedger`); the few sums are in `src/lib/home.ts`. No AI. Before today's first sale it shows costs, never a loss. The change is hidden when yesterday has no row or today has no sale; the goal is hidden when the vendor has none.
- **Corrections:** an entry edited in the ledger shows "badla gaya". The old amount isn't stored, so it can't be shown.
- **Bolo, `/bolo`** (`src/components/bolo.tsx`): the demo chat, recording with the gold mic. Tapping Bolo on any tab opens it and starts recording; opening the address directly doesn't. Leaving the page drops the recording.
- **Khata, Samjho, Profile** are placeholders; Khata links to the full ledger page.
- **Installing:** `src/app/manifest.ts` makes the site installable. The installed app opens `/aaj` with no browser bar. There is no offline mode.

## Demo page: "Try Munafa" (`/`)

A public page, no login, that lets anyone try Munafa as Raju, the demo vendor (`00000000-0000-0000-0000-000000000001`).

- Wider than 900px: a WhatsApp-style chat on the left and Raju's ledger on the right. On phones the chat is full screen; "Raju ka khata dekho" opens the ledger as a full-screen sheet.
- Send a message with one of three sample chips, the text box, or a voice note.
- **Voice notes:** tap the mic to start, tap again to stop; a timer shows `0:07 / 0:30` and recording stops on its own at 30 seconds (`src/components/use-recorder.ts`). The note shows as a voice bubble with a play button and its length, and under it, in small text, "Maine suna: …" so the vendor can check what was heard. Then the same read-back card and **Sahi hai**, saved with `source = voice`. If the mic is blocked or missing, the chat says so kindly and the text box and chips keep working. Recordings stay in the browser (object URLs, freed on reset).
- Each message goes to `/api/voice` Step A. If Munafa asks a question, the answer (typed or spoken) is sent with the thread: the original message and the question, never joined into one text. Only one question is asked per message. Then a read-back card lists the entries: **Badlo** makes the amounts editable, **Sahi hai** saves them with Step B. An amount still missing shows as an empty field, and an udhaar entry with no name gets a "Kiska?" field; **Sahi hai** stays off until they're filled.
- After saving, the chat shows `reply_hi` with `reply_en` below and a 🔊 button. The ledger refreshes and the new entries are highlighted for 2 seconds (on phones, when the ledger is opened).
- 🔊 reads a Devanagari version built from the summary numbers (`src/lib/speech-hi.ts`), because Hindi voices read Devanagari much better than Romanised Hindi. The ledger's 🔊 uses the same helper.
- "Demo reset karo" calls `POST /api/demo/reset` and refreshes the ledger.

The chat and layout are in `src/components/demo-chat.tsx` and `src/components/demo-shell.tsx`; the ledger is the same `LedgerView` component (`src/components/ledger-view.tsx`) the ledger page uses.

## `POST /api/demo/reset`

Calls the Supabase function `reset_demo()` with the secret key (the browser can't call it directly). Returns `{ "reset": true }`, or `{ "error": "..." }` with 500. Requests a browser marks as coming from another website (`Sec-Fetch-Site`) get 403.

The function's SQL is in `supabase/reset_demo.sql`; run it by hand in the Supabase SQL editor after changing it. It dates the demo entries from today in India: the 6 days before today have entries, today is empty. Udhaar and tips come from the first version of the function, kept in the database as `reset_demo_base()`. Dates are set when the demo is reset, so press "Demo reset karo" to bring an old demo up to date.

## Ledger page: `/ledger/<vendor_id>`

A mobile-first page (works at 360px) that reads the ledger on the server. Until vendor access (link and PIN) is built, only the demo vendor `00000000-0000-0000-0000-000000000001` is allowed; any other id shows "Not found". "Today" is always today in India (`Asia/Kolkata`).

Every number comes from the `daily_totals` and `udhaar_balances` views or from plain sums over `entries` rows (`src/lib/ledger-calc.ts`). There's no AI on this page and no hard-coded numbers.

Top of the page:
1. **Aaj ka munafa**: today's profit from `daily_totals`, green or red, with "Bikri ₹… − kharcha ₹…". With no row for today it shows "Aaj abhi koi entry nahi" and yesterday's profit. Before today's first sale it shows **Aaj ka kharcha ₹…** with "Bikri abhi baaki hai", in a neutral colour: never "nuksaan" before there's a sale. The 🔊 button reads it aloud in Hindi with the browser's speech synthesis.
2. **Sabse bada kharcha**: the item with the highest `stock_purchase` + `running_cost` total over today and the 6 days before (items grouped ignoring case; entries with no item grouped as "Maal" or "Kharcha"), with its share of those costs.
3. **Udhaar**: the total `owed_to_vendor` from `udhaar_balances`; tap to see names and amounts.

Below: a 7-day profit bar chart (full amounts like "₹1,080"; best day highlighted; days with no row, and today before its first sale, show "—"), the latest tip from `tips` (hidden if there is none), entries from the last 30 days (at most 200) grouped by day, and a progress bar toward the vendor's goal using this month's total profit.

Labels are Hindi by default; the हिं/EN toggle is remembered in the browser.

## `PATCH /api/entries/[id]` and `DELETE /api/entries/[id]`

Used by the entry editor on the ledger page. Both check that the entry exists and belongs to the demo vendor (404 otherwise).

- `PATCH` takes JSON `{ "item"?: string | null, "amount"?: number }`. `amount` must be a number ≥ 0; `item` is trimmed, at most 100 characters, and an empty value clears it. The row's `source` becomes `corrected`. Returns `{ "entry": { ... } }`.
- `DELETE` removes the entry. Returns `{ "deleted": true }`.

Errors return `{ "error": "..." }` with 400, 404, 413, 415 or 500. Logs hold only metadata.
