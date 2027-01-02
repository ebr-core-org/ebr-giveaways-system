# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

EBR's promo giveaways and office supplies tracker: React + Vite (`frontend/`), Express 5 + Mongoose (`backend/`), both TypeScript, shipped as one Docker container on Render where Express serves the built frontend. `README.md` has the business rules, the maintenance scripts and the deploy variables.

## Commands

There is no root `package.json`; run everything from `backend/` or `frontend/`.

```bash
# backend/
npm run dev                 # API on :5000
npm run typecheck           # app + scripts, then test/ (separate tsconfig)
npm run build               # production compile to dist/
npm test                    # unit + integration
npm run test:unit           # no database, fast
npm run test:integration    # in-memory MongoDB replica set (downloads a binary the first time)
npx vitest run --project integration test/integration/releases.test.ts   # one file
npx vitest run --project unit test/unit/ledger.test.ts -t "part of name" # one test

# frontend/
npm run dev                 # app on :5173, proxies /api to :5000 (override with API_PROXY_TARGET)
npm run lint                # only the frontend has ESLint
npm run typecheck
npm test
npx vitest run src/features/stock/ReceivePanel.test.tsx                  # one file
npm run build
```

CI runs all of the above on PRs to `main`. The opt-in pre-push hook (`git config core.hooksPath .githooks`) runs type checks, backend unit tests and frontend tests, not the integration tests.

## Database safety

`backend/.env` may point at the live production database, and its database name is the same as the local default (`ebr_giveaways`). `npm run dev` and everything in `backend/scripts/` use it, and starting the server also runs the startup migrations in `server.ts`. Check where `MONGO_URI` points before running either. The import, wipe, move-section and stock-alert scripts are dry runs without `--apply`; `seed:admin` has no dry run.

Tests are isolated: `test/setup/env.ts` overrides every env variable before app code loads, and `test/helpers/db.ts` refuses non-local hosts. A new variable in `src/config/env.ts` needs a value in `test/setup/env.ts` too.

MongoDB must be a replica set, because saves use transactions.

## Architecture

### Scope: owner + section

All stock data belongs to one user (`owner`) and one `section` (`giveaways`, `office` or `batteries`). This runs through the whole app:

- The sidebar's choice lives in `SectionProvider`, which passes it to `api/client.ts`; an interceptor sends it on every request as the `X-Owner` and `X-Section` headers. `AppLayout` remounts the page when it changes.
- `requireAuth` (`middleware/auth.ts`) turns the headers into `req.owner` and `req.section`. `req.user` is who is signed in; `req.owner` is whose stock it is. They differ when viewing someone else's stock or when the admin helps.
- Routes add `viewStock` (anyone signed in) or `changeStock` (the owner or an admin). All routes are in `routes/index.ts`.
- Controllers spread `scopeOf(req)` into every query and every new Item, Release and Transaction. Leaving it out leaks or misfiles another user's stock. Records outside the scope are a 404.
- Show stock by its place, not its keeper: `stockName()` in `config/sections.ts`, sent to the frontend by `GET /api/owners`.
- In the UI, hide editing with `canEdit` from `useSection()`; the server enforces it regardless.

### Stock ledger

`Transaction` is the source of truth: IN (received), OUT (only from a release), ADJUST (a physical count, which *sets* the balance). `Item.balance`, `transactionCount`, `lastTransaction*`, each entry's `endingBalance` and a count's `adjustment` are derived; only `services/stock.service.ts` writes them. `walkLedger` there is the one pure implementation of the stock rules; reports call it directly and the import goes through `recalculateItem`. Always read entries in `Transaction.LEDGER_ORDER` (by day, then in the order they were saved), since a count makes the order matter.

Every stock change follows the same pattern (see `controllers/releases.controller.ts`):

1. Validate with `utils/parse.ts`, and reserve numbers with `nextId` *outside* the transaction (inside, concurrent saves would conflict on the counter). Gaps in the numbers are therefore normal. The workbook import deliberately reserves inside, so a dry run gives the numbers back. Each series (`GA-`, `OS-`, `SB-`, `REL-`) is shared by all users. An item keeps its ID when `move:section` moves it, so never work out the section from the prefix.
2. In `inTransaction`, write the records, passing `session` to every query.
3. Call `settleItems(itemIds, session)`. It recalculates the whole ledger and throws a 409, undoing everything, if an item would go below 0 on any day, past days included. (The import calls `recalculateItem` itself, to report every problem instead of stopping at the first.)
4. Call `record(req, …, session)` for the activity log. New actions go in `ACTIONS` in `models/AuditLog.ts`; the log is append-only.

OUT entries are undone by voiding their release, never by deleting them from the ledger.

### Dates

Ledger and release dates are calendar days stored as UTC midnight. Use `parseDay`, `parsePastDay` and `today` in the backend, and `formatDate` and `todayInputValue` in the frontend. "Today" follows the server's time zone, `Asia/Manila` in production and tests.

### Kept in step by hand

Nothing checks these pairs, so change both sides:

- `backend/src/config/roles.ts` and `frontend/src/utils/roles.ts`
- `backend/src/config/sections.ts` and `frontend/src/utils/sections.ts`
- release `REASONS` in `backend/src/models/Release.ts` and `frontend/src/utils/releases.ts`
- backend models and `frontend/src/api/types.ts`
- admin routes in `frontend/src/App.tsx` and the links in `Sidebar.tsx`

## Conventions

- Backend: throw `HttpError(status, message)` from handlers; Express 5 forwards async errors to `errorHandler`. The UI shows `message` to users as is, so write it for them.
- The backend compiles to CommonJS. Models use `export = Object.assign(mongoose.model(…), { CONSTANTS })`, so constants come from the model (`Release.REASONS`).
- Changing an index or removing a field needs a startup migration, since MongoDB keeps old indexes and data (see `indexes.service.ts`, `approvalCleanup.service.ts`).
- Frontend: all API calls go in `api/endpoints.ts`, and pages load data with `hooks/useQuery.ts` (there is no query library). List filters and open panels live in the URL's search params.
- Component CSS uses only the variables in `styles/tokens.css`; the dark theme overrides the colours there.
- Frontend tests sit next to the code and fake the API with MSW (`server.use(…)`); a request without a handler is an error. Backend integration tests make requests with `as(user, section?, owner?)` and should give items stock through the API so the ledger is real.
- Some comments point to files that no longer exist (`TESTING.md`, a frontend/backend contract test) or use old `.js`/`.jsx` names for files that are now TypeScript.
- Workbooks (`*.xlsm`, `*.xlsx`) hold real names and are git-ignored; never commit them.
