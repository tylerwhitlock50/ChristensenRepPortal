/**
 * Unit tests for lib/welcome.ts — the Overview's "New to the portal?" card.
 *
 * Run with:  npm run test:unit -- welcome
 */
import { welcomeVisible } from '../../src/lib/welcome'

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

const DAY = 86_400_000
const now = Date.parse('2026-11-30T15:00:00Z')
const daysAgo = (n: number) => new Date(now - n * DAY).toISOString()
const v = (createdAt: string | null, firstSeenAt: number | null = null, dismissed = false) =>
  welcomeVisible({ createdAt, firstSeenAt, dismissed, now })

t('a login made this week, never seen: shown', v(daysAgo(3)), true)
t('dismissed: never again', v(daysAgo(3), now - DAY, true), false)
t('a login older than 60 days: not shown, even on a new phone', v(daysAgo(61)), false)
t('first shown 10 days ago on this device: still shown', v(daysAgo(20), now - 10 * DAY), true)
t('first shown 15 days ago: stops nagging', v(daysAgo(20), now - 15 * DAY), false)
t('no or unreadable created_at: not shown', [v(null), v('not a date')], [false, false])

console.log(`\n${pass} passed, ${fail} failed`)
if (fail) process.exit(1)
