/**
 * Unit tests for lib/backLink.ts — the Back link on accounts, orders and Help.
 *
 * Run with:  npm run test:unit -- backLink
 */
import { backLabel, backPlan, isSafeAppPath, isUsableEntry, type BackEntry } from '../../src/lib/backLink'

let pass = 0
let fail = 0
function t(label: string, got: unknown, want: unknown) {
  const ok = JSON.stringify(got) === JSON.stringify(want)
  if (ok) {
    pass++
    console.log(`ok   ${label}`)
  } else {
    fail++
    console.log(`FAIL ${label}  got=${JSON.stringify(got)} want=${JSON.stringify(want)}`)
  }
}

const e = (name: string | null, title: string | null, extra: Partial<BackEntry> = {}): BackEntry => ({
  name,
  key: `${name}|`,
  title,
  isPublic: false,
  isBare: false,
  ...extra,
})
const inStock = e('intel-ats', 'In stock')
const openOrders = e('intel-open-orders', 'Open orders')
const login = e('login', 'Sign in', { isPublic: true })
const consent = e('oauth-consent', 'Connect Claude', { isBare: true })
const notFound = e('not-found', 'Not found', { isPublic: true })
const writer = e('order-edit', 'Edit Order')

/* ---- safe paths ------------------------------------------------------------ */
t('an app path', isSafeAppPath('/intel/ats?q=evoke'), true)
t('a protocol-relative URL is not', isSafeAppPath('//evil.example/x'), false)
t('a backslash trick is not', isSafeAppPath('/\\evil.example'), false)
t('a full URL is not', isSafeAppPath('https://evil.example'), false)
t('nothing is not', [isSafeAppPath(undefined), isSafeAppPath(null), isSafeAppPath(['/x'])], [false, false, false])

/* ---- which entries count --------------------------------------------------- */
t('a real page counts', isUsableEntry(inStock), true)
t('sign-in, consent and not-found do not', [isUsableEntry(login), isUsableEntry(consent), isUsableEntry(notFound)], [false, false, false])
t('an unmatched path does not', isUsableEntry(e(null, null)), false)
t('a skipped route does not', isUsableEntry(writer, ['orders-new', 'order-edit']), false)

/* ---- the plan -------------------------------------------------------------- */
t('no history (fresh tab, deep link) → fallback', backPlan(null, null), 'fallback')
t('came from a list → history', backPlan(inStock, null), 'history')
t('came from sign-in → fallback', backPlan(login, null), 'fallback')
t('came from the writer, skipped → fallback', backPlan(writer, null, ['order-edit']), 'fallback')
t('Help: came straight from ?from → history', backPlan(inStock, inStock), 'history')
t('Help: ?from is elsewhere → push it', backPlan(openOrders, inStock), 'explicit')
t('Help: ?from with no history → push it', backPlan(null, inStock), 'explicit')
t('Help: an unusable ?from falls back to history', backPlan(openOrders, login), 'history')

/* ---- the words ------------------------------------------------------------- */
t('names the page', backLabel(inStock, 'account'), 'Back to In stock')
t('an account target', backLabel(e('account', 'Account'), 'order-detail'), 'Back to account')
t('the same kind of page → plain Back', backLabel(e('account', 'Account'), 'account'), 'Back')
t('no title → plain Back', [backLabel(null, 'help'), backLabel(e('x', null), 'help')], ['Back', 'Back'])

console.log(`\n${pass} passed, ${fail} failed`)
if (fail) process.exit(1)
