# EBR Giveaways System

Tracks EBR's promo giveaways (caps, bags, umbrellas, tumblers…): what is in stock and in which box,
what came in, and who received what. It replaces the `EBR_Inventory_Giveaways.xlsm` workbook.

Same stack as the inventory system: React + Vite + TypeScript (`frontend/`), Express + TypeScript +
MongoDB (`backend/`), one Docker container on Render. Its user accounts are separate from the
inventory system's.

## How it works

- **Every user keeps their own stock**, in Giveaways, Office Supplies, Service Batteries or several of
  them. The admin picks which on the Users page (Giveaways only, unless changed); a section with
  records can't be taken away.
  Same screens and process, but each section has its own items, releases, stock entries and reports.
- **Everyone can view everyone's stock** (and download its reports) from the picker in the sidebar.
  It lists stock by its place, not its keeper: "Giveaways (Conference Room)", "Giveaways (Office)"
  (`STOCK_NAMES` in `backend/src/config/sections.ts`; stock not listed there shows its keeper's name).
  Only its owner and the admin can change it. For others it says "View only". Two users can have the
  same item (each with their own quantity).
- Item IDs are GA-00001 in Giveaways, OS-00001 in Office Supplies and SB-00001 in Service Batteries;
  release numbers are REL-00001. All users share these series, so a number only ever means one item or
  release. An item keeps its ID when it moves to another section: the first service batteries came
  from Office Supplies, so they are OS-00032 to OS-00057.
- **Service batteries** are lent out and come back: one item per battery, with its serial number in the
  name. Lending one is a release; when it's back, record it with Receive stock ("Returned by …").
- **Items** have an item ID, a name, a type and a box / plastic number.
- **Stock** is a ledger: *received* (IN), *released* (OUT) and *counts* (a physical count sets the
  balance). Balances are always recalculated from the whole ledger, so a back-dated or rolled-back
  entry never leaves a wrong balance (the workbook's main problem).
- Stock received can carry its BRR no., and a release its DR/OR no.; both are optional.
- **Releases** record who got the items, the DR/OR no., who requested it, who approved it and why.
  The items leave stock at once. There is no approval step in the system: the user asks in person
  first, then types the approver's name (required). Its details (recipient, DR/OR no., requested by,
  approved by, reason, notes) can be edited at any time; the release shows who last edited it, and the
  Activity log keeps the old and new values. Wrong items, quantities or date: void the release (with a
  reason), which puts the stock back, and record it again. A voided release can't be edited.
- Each section has its own release reasons (`backend/src/models/Release.ts` and
  `frontend/src/utils/releases.ts`).
- Nothing can take an item below 0 on any day.
- **Reports** (on screen or Excel): summary as of a day, stock movement for a period (a daily
  report is one day), and items released.
- **Activity log** (admin): who did what, kept for a year.

Roles: **Admin** looks after the system: manages users, imports workbooks, sees the Activity log,
and can change any user's stock. Admins keep no stock of their own. **Encoder** is a user with their
own stock: they add, receive, count and release items, and undo their own mistakes. They can view
everyone else's.

## Run it locally

Needs Node 22 and a MongoDB **replica set** (saves use transactions): MongoDB Atlas, or a local
`mongod --replSet rs0` after `rs.initiate()`.

```bash
cd backend
cp .env.example .env        # set MONGO_URI, JWT_SECRET, SEED_ADMIN_*
npm install
npm run seed:admin          # the first admin account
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

## Bring over the old workbook

The admin's **Import** page (sidebar) reads a workbook's Inventory sheet (the
`EBR_Inventory_Giveaways.xlsm` layout) and saves its items, every IN as stock received, and every
OUT as a release (one per recipient per day), into the user's section that is open in
the sidebar (one they keep): open the right user and section first, then import that user's file. **Check
file** shows what it holds and saves nothing; **Import** saves it all in one transaction. It only
goes into an **empty** section and refuses to save unless every item's balance equals the
workbook's last ENDING BALANCE. Everything is recorded as entered by that user.

The same from the command line (`backend/src/services/import.service.ts` does the work for both):

```bash
cd backend
npm run import:workbook -- /path/to/workbook.xlsm --user <username>   # dry run: report only
npm run import:workbook -- /path/to/workbook.xlsm --user <username> --section office --apply   # save
```

### Set every item's low stock alert at once

```bash
cd backend
npm run set:stock-alert               # dry run: alert at 2, every user, every section
npm run set:stock-alert -- --apply    # save
```

Options: `--alert <number>`, `--user <username>`, `--section giveaways|office|batteries`. It replaces alerts
already set to another number; the dry run lists those. Check the database name it prints first.

### Move items to another section

For items saved in the wrong section, e.g. service batteries among the office supplies. It moves the
user's items whose type starts with `--type`, with their stock entries and releases, and gives the user
the new section if they don't keep it yet. IDs, dates and balances stay the same.

```bash
cd backend
npm run move:section -- --user <username> --from office --to batteries --type "SERVICE BATTERY"           # dry run: lists them
npm run move:section -- --user <username> --from office --to batteries --type "SERVICE BATTERY" --apply   # save
```

It refuses to split a release that also has items that stay. To undo a move, swap `--from` and `--to`.

### Clear test data before the real import

The app has no wipe button on purpose. Clear a section from the command line (dry run first, and
check the database name it prints), for one user or for everyone (`--user all`). It deletes the
section's items, releases and stock entries, and restarts the numbers once none are in use;
accounts and the Activity log stay.

```bash
cd backend
npm run wipe:section -- --section giveaways --user all            # dry run: counts only
npm run wipe:section -- --section giveaways --user all --apply    # delete (no undo); then the same for the other sections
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

Then run `npm run seed:admin` once against the production database for the admin's account.

## Branches

`feature/*` → PR into `main`. CI runs the tests on every PR and every push to `main`.
