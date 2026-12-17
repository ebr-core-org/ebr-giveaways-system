// Reads the old EBR_Inventory_Giveaways.xlsm ledger into items, stock-in entries and releases,
// for scripts/import-workbook.ts. Pure: no database, so it's unit-tested (test/unit/workbook.test.ts).

// One row of the workbook's Inventory sheet (columns A–H), as text.
export interface WorkbookRow {
  row: number
  name: string // A: ITEM CODE
  box: string // B: BOX/PLASTIC NUMBER
  type: string // C: TYPE / DESIGN
  date: string // D: DATE (mm/dd/yyyy, sometimes a long date string)
  customer: string // E: CUSTOMER NAME
  txn: string // F: IN / OUT
  quantity: string // G
  ending: string // H: ENDING BALANCE (typed by the workbook's macro)
}

export interface PlannedItem {
  key: string
  name: string
  typeDesign: string
  boxNo: string
  // The workbook's last ENDING BALANCE for the item: the import must arrive at the same number.
  expectedBalance: number | null
  rows: number[]
  // Whether a dated entry has been read yet (the old macro's "no previous balance" rule).
  hasEntries?: boolean
}

export interface PlannedIn {
  key: string
  row: number
  date: Date
  quantity: number
  source: string
}

export interface PlannedRelease {
  date: Date
  recipient: string
  refNo: string
  notes: string
  customer: string
  lines: { key: string; quantity: number; row: number }[]
}

export interface Plan {
  items: PlannedItem[]
  ins: PlannedIn[]
  releases: PlannedRelease[]
  problems: string[]
  // Things fixed on the way in, for the report.
  fixes: string[]
}

const tidy = (value: string) => value.trim().replace(/\s+/g, ' ')
// The same item whatever the case or spacing ("Key Holder" / "Key holder").
export const itemKey = (name: string, type: string, box: string) => [name, type, box].map((v) => tidy(v).toLowerCase()).join('|')

// "08/14/2026" or "8/14/26" → that calendar day at UTC midnight. Also takes the long form a
// few rows hold ("Mon Sep 28 2026 08:00:00 GMT+0800 (Philippine Standard Time)"), read as a
// Manila calendar day. null when it can't be read.
export function parseWorkbookDate(text: string): { date: Date; fixed: boolean } | null {
  const value = text.trim()
  const short = /^(\d{1,2})\/(\d{1,2})\/(\d{2}|\d{4})$/.exec(value)
  if (short) {
    const [m, d] = [Number(short[1]), Number(short[2])]
    const y = short[3].length === 2 ? 2000 + Number(short[3]) : Number(short[3])
    const date = new Date(Date.UTC(y, m - 1, d))
    if (date.getUTCMonth() !== m - 1 || date.getUTCDate() !== d) return null
    return { date, fixed: false }
  }
  const parsed = new Date(value)
  if (!value || Number.isNaN(parsed.getTime())) return null
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Manila', year: 'numeric', month: '2-digit', day: '2-digit' }).format(parsed)
  const [y, m, d] = parts.split('-').map(Number)
  return { date: new Date(Date.UTC(y, m - 1, d)), fixed: true }
}

// "Laila Tutor (DR#53222)" → recipient "Laila Tutor", refNo "DR#53222".
// "Ycaera (For Atty. Cartegena)" → recipient "Ycaera", notes "For Atty. Cartegena".
export function splitCustomer(customer: string): { recipient: string; refNo: string; notes: string } {
  const text = tidy(customer)
  const match = /^(.*?)\s*\(([^()]*)\)\s*$/.exec(text)
  if (!match || !match[1]) return { recipient: text, refNo: '', notes: '' }
  const inside = match[2].trim()
  if (/^(DR|OR|BRR|SI)\s*#?\s*\d+$/i.test(inside)) return { recipient: match[1], refNo: inside.replace(/\s+/g, ''), notes: '' }
  return { recipient: match[1], refNo: '', notes: inside }
}

const isBlank = (row: WorkbookRow) => !row.date && !row.txn && !row.quantity

export function planImport(rows: WorkbookRow[]): Plan {
  const items = new Map<string, PlannedItem>()
  // How each item was first written, to report rows merged into it.
  const firstSpelling = new Map<string, string>()
  const ins: PlannedIn[] = []
  const releases = new Map<string, PlannedRelease>()
  const problems: string[] = []
  const fixes: string[] = []

  for (const row of rows) {
    const name = tidy(row.name)
    if (!name) continue
    const box = tidy(row.box) === '-' ? '' : tidy(row.box)
    const key = itemKey(name, row.type, box)
    const spelling = `"${name}" / "${tidy(row.type)}"`
    let item = items.get(key)
    if (!item) {
      item = { key, name, typeDesign: tidy(row.type).toUpperCase(), boxNo: box, expectedBalance: null, rows: [] }
      items.set(key, item)
      firstSpelling.set(key, spelling)
    } else if (firstSpelling.get(key) !== spelling) {
      fixes.push(`Row ${row.row}: ${spelling} merged into ${firstSpelling.get(key)} (same except for capitals or spaces)`)
    }
    item.rows.push(row.row)
    if (isBlank(row)) continue

    const where = `Row ${row.row} (${name})`
    const parsedDate = parseWorkbookDate(row.date)
    if (!parsedDate) {
      problems.push(`${where}: date "${row.date}" can't be read`)
      continue
    }
    if (parsedDate.fixed) fixes.push(`${where}: date "${row.date}" read as ${parsedDate.date.toISOString().slice(0, 10)}`)
    const quantity = Number(row.quantity)
    if (!Number.isInteger(quantity) || quantity < 1) {
      problems.push(`${where}: quantity "${row.quantity}" is not a whole number of at least 1`)
      continue
    }
    if (row.ending !== '' && !Number.isNaN(Number(row.ending))) item.expectedBalance = Number(row.ending)

    let txn = row.txn.trim().toUpperCase()
    // The old macro: an item's first entry, with no balance before it, becomes its starting
    // balance whatever its type. Kept, so balances match the workbook; reported for a check.
    if (!item.hasEntries && txn === 'OUT') {
      fixes.push(`${where}: first entry is an OUT of ${quantity} with nothing in stock; the workbook counted it as ${quantity} on hand, so it's imported as stock in. CHECK THIS ROW.`)
      txn = 'IN'
    }
    item.hasEntries = true
    if (txn === 'IN') {
      ins.push({ key, row: row.row, date: parsedDate.date, quantity, source: tidy(row.customer) })
    } else if (txn === 'OUT') {
      const customer = tidy(row.customer) || 'Unknown recipient'
      // One release per recipient per day, like the workbook's batches (Ma'am Manel's 18 lines on 12/15).
      const releaseKey = `${parsedDate.date.toISOString()}|${customer.toLowerCase()}`
      let release = releases.get(releaseKey)
      if (!release) {
        release = { date: parsedDate.date, customer, ...splitCustomer(customer), lines: [] }
        releases.set(releaseKey, release)
      }
      const existing = release.lines.find((l) => l.key === key)
      if (existing) existing.quantity += quantity
      else release.lines.push({ key, quantity, row: row.row })
    } else {
      problems.push(`${where}: transaction type "${row.txn}" is neither IN nor OUT`)
    }
  }

  return { items: [...items.values()], ins, releases: [...releases.values()].sort((a, b) => a.date.getTime() - b.date.getTime()), problems, fixes }
}
