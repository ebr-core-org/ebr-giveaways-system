# EBR Giveaways System

Tracks EBR's promo giveaways (caps, bags, umbrellas, tumblers…): what is in stock and in which box,
what came in, and who received what. It replaces the `EBR_Inventory_Giveaways.xlsm` workbook.

Same stack as the inventory system: React + Vite + TypeScript (`frontend/`), Express + TypeScript +
MongoDB (`backend/`), one Docker container on Render. Its user accounts are separate from the
inventory system's.

## How it works

- **Two sections: Giveaways and Office Supplies.** Same screens and process, separate items,
  releases, stock entries and reports. Each encoder works in the one section on their account; the
  manager sees both and switches in the sidebar. Item IDs are GA-00001 in Giveaways and OS-00001
  in Office Supplies; release numbers (REL-00001) are one series for both.
- **Items** have an item ID, a name, a type and a box / plastic number.
- **Stock** is a ledger: *received* (IN), *released* (OUT) and *counts* (a physical count sets the
  balance). Balances are always recalculated from the whole ledger, so a back-dated or rolled-back
  entry never leaves a wrong balance (the workbook's main problem).
- **Releases need the manager's approval.** An encoder files a request (who gets it, DR/OR no.,
  requested by, reason). It holds the stock, so the same pieces can't be promised twice. The
  manager approves (the stock goes out), rejects (with a reason), or releases directly. A wrong
  release can be voided, which puts the stock back.
- Nothing can take an item below 0 on any day, or promise more than is on hand.
- **Reports** (on screen or Excel): summary as of a day, stock movement for a period (a daily
  report is one day), and giveaways released.
- **Activity log** (manager): who did what, kept for a year.

Roles: **Manager (admin)** does everything. **Encoder** adds items, receives and counts stock, and
files release requests.

## Run it locally

Needs Node 22 and a MongoDB **replica set** (saves use transactions): MongoDB Atlas, or a local
`mongod --replSet rs0` after `rs.initiate()`.

```bash
cd backend
cp .env.example .env        # set MONGO_URI, JWT_SECRET, SEED_ADMIN_*
npm install
npm run seed:admin          # the first manager account
npm run dev                 # API on http://localhost:5000/api

cd ../frontend
npm install
npm run dev                 # app on http://localhost:5173 (proxies /api to the backend)
```

Turn on the pre-push checks once per clone: `git config core.hooksPath .githooks`

## Tests

```bash
cd backend && npm test      # unit + API tests on a throwaway in-memory MongoDB (never a real database)
cd frontend && npm test     # components, in a simulated browser
```

CI runs both, plus type checks, lint and the production build, on every PR to `main` and every push to `main`.

## Sections on an existing database

Data saved before sections existed has no section. Put it in Giveaways once (dry run first):

```bash
cd backend
npm run migrate:sections               # dry run: report only
npm run migrate:sections -- --apply    # save
```

## Bring over the old workbook

The manager's **Import** page (sidebar) reads a workbook's Inventory sheet (the
`EBR_Inventory_Giveaways.xlsm` layout) and saves its items, every IN as stock received, and every
OUT as an approved release (one per recipient per day), into the section that is open. **Check
file** shows what it holds and saves nothing; **Import** saves it all in one transaction. It only
goes into an **empty** section and refuses to save unless every item's balance equals the
workbook's last ENDING BALANCE. Pick who the releases are recorded as filed by; the manager is the
approver.

The same from the command line (`backend/src/services/import.service.ts` does the work for both):

```bash
cd backend
npm run import:workbook -- /path/to/workbook.xlsm --as <manager username>                                   # dry run: report only
npm run import:workbook -- /path/to/workbook.xlsm --as <manager username> --section office --filed-by <username> --apply   # save
```

### Clear test data before the real import

The app has no wipe button on purpose. Clear a section from the command line (dry run first, and
check the database name it prints). It deletes the section's items, releases and stock entries and
restarts its numbers; accounts and the Activity log stay.

```bash
cd backend
npm run wipe:section -- --section giveaways            # dry run: counts only
npm run wipe:section -- --section giveaways --apply    # delete (no undo)
```

Workbooks are git-ignored: they hold real names.

## Deploy (Render)

One Web Service from the repo's `Dockerfile`. Environment variables:

| Variable | Value |
| --- | --- |
| `MONGO_URI` | the Atlas connection string (a database user for this app only) |
| `MONGO_DB_NAME` | `ebr_giveaways` |
| `JWT_SECRET` | a long random string (see `.env.example`) |
| `CLIENT_ORIGIN` | the site's URL, e.g. `https://ebr-giveaways.onrender.com` |
| `TRUST_PROXY` | leave empty (production trusts Render's one proxy) |
| `VITE_SENTRY_DSN` | optional: the Sentry project's DSN, for error reports from the app (used when the app is built) |
| `VITE_APP_VERSION` | optional: the version shown with those error reports |

Then run `npm run seed:admin` once against the production database for the manager's account.

## Branches

`feature/*` → PR into `main`. CI runs the tests on every PR and every push to `main`.
