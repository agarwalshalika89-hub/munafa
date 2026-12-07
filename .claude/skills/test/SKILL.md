---
name: test
description: Test Munafa end to end (lint, type check, unit and route tests, build, Playwright smoke tests with screenshots at 360px and 1280px) and report pass/fail. Use before every pull request, and whenever the user asks to test, check or verify the app.
---

# Testing Munafa

Use this skill **before every pull request** and **whenever the user asks to test**. No real keys are needed: Supabase and Claude are mocked or faked in every step.

Run the steps in order from the repository root. If a step fails, keep going with the others where it makes sense (a failed lint doesn't stop the tests), so the report covers everything. Don't "fix" a failure by skipping, deleting or weakening a test.

## Steps

0. If `node_modules` is missing, run `npm ci`.
1. **Lint:** `npm run lint`
2. **Type check:** `npm run typecheck` (runs `next typegen` first, so route types like `PageProps` exist).
3. **Unit and route tests:** `npm test` (Vitest: `tests/unit/` and `tests/routes/`).
4. **Build:** `npm run build`
5. **Smoke tests:** `npm run test:e2e` (Playwright: `tests/e2e/`).
   - It starts the fake Supabase (`tests/e2e/fake-supabase.mjs`, port 54329) and a fresh production build on port 3210, with fake keys. Stop anything else on those ports first.
   - Every test runs at 360px (`phone-360`) and 1280px (`desktop-1280`).
   - Screenshots are saved under `test-results/` (gitignored). Look at a few of them, at least the demo page and the ledger at both widths, and mention anything that looks wrong.
   - Playwright 1.63.0 uses the browser already installed in cloud sessions. Don't run `playwright install`. On a machine without that browser, run `npx playwright install chromium` once.

## Report

End with a short report, one line per step:

```
Lint ........... ✅ pass
Type check ..... ✅ pass
Unit + routes .. ✅ 102 passed
Build .......... ✅ pass
Smoke (e2e) .... ❌ 17/18 passed: "chip → read-back …" [desktop-1280]
```

For each failure, quote the relevant error output (a few lines, not the whole log) and say what you think is wrong.

## Rules

- **Never commit one-off mocks, stubs or screenshots.** The committed test fixtures in `tests/` (like `tests/e2e/fake-supabase.mjs` and `tests/helpers/`) are part of the suite and fine to change. Anything else made for a quick check goes in the scratchpad, not the repo. `test-results/` and `playwright-report/` stay out of git.
- New behaviour gets a test: pure logic in `tests/unit/`, API routes in `tests/routes/`, page flows in `tests/e2e/smoke.spec.ts`.
- **If `src/lib/extract-prompt.ts` or `src/lib/extract.ts` changed**, remind the user to run the AI accuracy eval: open `/eval` on the Vercel preview of the pull request, enter the eval password and press Run. Code tests can't check what Claude actually answers.
