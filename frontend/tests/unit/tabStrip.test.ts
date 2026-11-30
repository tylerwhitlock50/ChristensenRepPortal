/**
 * Unit tests for lib/tabStrip.ts — the Sales Intel / Orders / Admin tab
 * strip: reveal the active tab, fade the edge that hides more.
 *
 * Run with:  npm run test:unit -- tabStrip
 */
import { fadeMask, overflowEdges, revealScrollLeft } from '../../src/lib/tabStrip'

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

// A 390px strip; tabs ~120px wide.
t('a visible tab does not move the strip', revealScrollLeft(0, 390, 16, 120), null)
t('a tab past the right edge scrolls just enough (+16 pad)', revealScrollLeft(0, 390, 500, 120), 246)
t('a tab past the left edge scrolls back to it (−16 pad)', revealScrollLeft(300, 390, 136, 120), 120)
t('never below zero', revealScrollLeft(50, 390, 8, 120), 0)
t('a tab cut off by a few px still reveals', revealScrollLeft(0, 390, 260, 120), 6)

t('desktop: everything fits, no fade', overflowEdges(0, 1200, 900), { left: false, right: false })
t('phone at the start: more to the right', overflowEdges(0, 390, 820), { left: false, right: true })
t('scrolled to the end: more to the left', overflowEdges(430, 390, 820), { left: true, right: false })
t('in the middle: both', overflowEdges(200, 390, 820), { left: true, right: true })
t('sub-pixel slack is not overflow', overflowEdges(0, 390, 393), { left: false, right: false })

t('no fade when nothing is hidden', fadeMask({ left: false, right: false }), undefined)
t('right edge fades out', fadeMask({ left: false, right: true }), 'linear-gradient(to right, #000 calc(100% - 3rem), transparent)')
t('left edge fades in', fadeMask({ left: true, right: false }), 'linear-gradient(to right, transparent, #000 3rem)')

console.log(`\n${pass} passed, ${fail} failed`)
if (fail) process.exit(1)
