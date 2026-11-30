/**
 * Unit tests for lib/queryState.ts — filters and search boxes kept in the
 * address bar so Back restores them.
 *
 * Run with:  npm run test:unit -- queryState
 */
import { effectScope, nextTick, ref } from 'vue'
import {
  createQueryState,
  fieldPatch,
  mergeQuery,
  qp,
  readField,
  sameQuery,
  type QueryPatch,
  type RawQuery,
} from '../../src/lib/queryState'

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
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

/* ---- codecs ---------------------------------------------------------------- */
const guns = qp.bool('guns', true)
t('bool: missing reads the default', readField(guns, {}), true)
t('bool: 0 and 1', [readField(guns, { guns: '0' }), readField(guns, { guns: '1' })], [false, true])
t('bool: junk reads the default', readField(guns, { guns: 'yes' }), true)
t('bool: the default is left out', fieldPatch(guns, true), undefined)
t('bool: off is written 0', fieldPatch(guns, false), '0')

const show = qp.enum('show', ['all', 'new', 'reorders'] as const, 'all')
t('enum: a known value', readField(show, { show: 'new' }), 'new')
t('enum: an unknown value reads the default', readField(show, { show: 'gone' }), 'all')

const months = qp.int('months', [3, 6, 12], 12)
t('int: an allowed value', readField(months, { months: '6' }), 6)
t('int: not allowed / not a number', [readField(months, { months: '7' }), readField(months, { months: '6x' })], [12, 12])
t('int: the default is left out', fieldPatch(months, 12), undefined)

const from = qp.date('from')
t('date: a real day', readField(from, { from: '2026-11-30' }), '2026-11-30')
t('date: Feb 30 is not a day', readField(from, { from: '2026-02-30' }), '')
t('date: not a date', readField(from, { from: '11/30/2026' }), '')

const q = qp.text('q', { max: 5 })
t('text: first value of a repeated key', readField(q, { q: ['abc', 'def'] }), 'abc')
t('text: capped', readField(q, { q: 'abcdefgh' }), 'abcde')
t('text: null reads empty', readField(q, { q: null }), '')
t('text: empty is left out', fieldPatch(q, ''), undefined)

/* ---- merging --------------------------------------------------------------- */
t(
  'merge keeps every key the patch does not name',
  mergeQuery({ from: '/intel/ats', article: 'getting-started', q: 'old' }, { q: 'new', guns: undefined }),
  { from: '/intel/ats', article: 'getting-started', q: 'new' },
)
t('merge removes a key patched to undefined', mergeQuery({ a: '1', b: '2' }, { a: undefined }), { b: '2' })
t('same query ignores key order', sameQuery({ a: '1', b: '2' }, { b: '2', a: '1' }), true)
t('same query sees a changed value', sameQuery({ a: '1' }, { a: '2' }), false)

/* ---- the reactive state ---------------------------------------------------- */
function harness(initial: RawQuery, screenName = 'intel-ats|') {
  const query = ref<RawQuery>(initial)
  const screen = ref(screenName)
  const writes: { patch: QueryPatch; screen: string }[] = []
  const scope = effectScope()
  const made = scope.run(() =>
    createQueryState(
      {
        q: qp.text('q', { debounce: 20 }),
        guns: qp.bool('guns', true),
        acct: qp.text('acct'),
        show: qp.enum('show', ['all', 'new'] as const, 'all'),
      },
      {
        query: () => query.value,
        screen: () => screen.value,
        write: (patch, s) => writes.push({ patch, screen: s }),
      },
    ),
  )!
  return { query, screen, writes, state: made.state, stop: () => (made.dispose(), scope.stop()) }
}

{
  const h = harness({ q: 'evoke', guns: '0' })
  t('reads the URL at setup', { ...h.state }, { q: 'evoke', guns: false, acct: '', show: 'all' })
  h.state.guns = true
  t('a toggle writes at once, default removed', h.writes, [{ patch: { guns: undefined }, screen: 'intel-ats|' }])
  h.stop()
}

{
  const h = harness({})
  Object.assign(h.state, { acct: 'SCHE', show: 'new' })
  t('several fields at once → one patch each, same tick', h.writes.map((w) => w.patch), [
    { acct: 'SCHE' },
    { show: 'new' },
  ])
  h.stop()
}

{
  const h = harness({})
  h.state.q = 'm'
  h.state.q = 'me'
  h.state.q = 'mes'
  t('typing waits for the debounce', h.writes.length, 0)
  await sleep(40)
  t('then writes once, the last value', h.writes.map((w) => w.patch), [{ q: 'mes' }])
  h.stop()
}

{
  const h = harness({})
  h.state.q = 'rid'
  // The rep is mid-typing when a stale query arrives: their box must not jump.
  h.query.value = { q: 'r' }
  await nextTick()
  t('a query change does not overwrite a field mid-typing', h.state.q, 'rid')
  await sleep(40)
  t('the typed value is still written', h.writes.map((w) => w.patch), [{ q: 'rid' }])
  h.stop()
}

{
  const h = harness({ acct: 'SCHE' })
  h.query.value = { acct: 'CABE', show: 'new' }
  await nextTick()
  t('Back / a header-search pick on the same screen is followed', [h.state.acct, h.state.show], ['CABE', 'new'])
  t('following it writes nothing back', h.writes.length, 0)
  h.stop()
}

{
  const h = harness({})
  h.state.acct = 'SCHE'
  h.query.value = { acct: 'SCHE' }
  await nextTick()
  t('the echo of our own write changes nothing', [h.state.acct, h.writes.length], ['SCHE', 1])
  h.query.value = {}
  await nextTick()
  t('a later change back to the default is followed', h.state.acct, '')
  h.stop()
}

{
  const h = harness({ acct: 'SCHE' })
  h.screen.value = 'account|customerKey=X'
  h.query.value = {}
  await nextTick()
  t('a query on another screen is ignored', h.state.acct, 'SCHE')
  h.stop()
}

{
  const h = harness({})
  h.state.q = 'late'
  h.stop()
  await sleep(40)
  t('leaving the page cancels a pending debounced write', h.writes.length, 0)
}

console.log(`\n${pass} passed, ${fail} failed`)
if (fail) process.exit(1)
