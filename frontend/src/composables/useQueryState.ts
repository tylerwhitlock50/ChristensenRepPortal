import { onScopeDispose } from 'vue'
import { useRoute, useRouter, type LocationQueryRaw, type Router } from 'vue-router'
import {
  createQueryState,
  mergeQuery,
  sameQuery,
  type QueryPatch,
  type QuerySchema,
  type QueryStateOf,
  type RawQuery,
} from '@/lib/queryState'
import { viewKey } from '@/lib/usage'

/**
 * Router wiring for lib/queryState.ts: a page's filters and search box kept
 * in the address bar, so Back, a reload or a pasted link shows the same view.
 *
 *   const filters = useQueryState({
 *     acct: qp.text('acct'),
 *     late: qp.bool('late', false),
 *   })
 *
 * Every write goes through one writer for the whole app:
 *   - router.replace, never push: changing a filter is not a new place to
 *     go Back to;
 *   - patches made in the same tick are merged into one navigation, and each
 *     is laid over the query of a navigation still in flight, so two quick
 *     writes can't wipe each other's keys;
 *   - a patch made for a screen the rep has since left is dropped, so a
 *     search box's late debounced write never lands on the next page.
 */

let pending: QueryPatch | null = null
let pendingScreen = ''
let pendingRouter: Router | null = null
/** The query of our own replace that hasn't settled yet. */
let inflight: RawQuery | null = null

function flush() {
  const patch = pending
  const router = pendingRouter
  const screen = pendingScreen
  pending = null
  pendingRouter = null
  if (!patch || !router) return
  const current = router.currentRoute.value
  if (viewKey(current) !== screen) return
  const base = inflight ?? (current.query as RawQuery)
  const query = mergeQuery(base, patch)
  if (sameQuery(query, current.query as RawQuery)) return
  inflight = query
  void router
    .replace({ path: current.path, query: query as LocationQueryRaw, hash: current.hash })
    .finally(() => {
      if (inflight === query) inflight = null
    })
}

/** Queue a patch for `screen`; flushed once at the end of the tick. */
export function writeQuery(router: Router, patch: QueryPatch, screen: string) {
  if (pending && pendingScreen !== screen) pending = null
  const first = pending === null
  pending = { ...(pending ?? {}), ...patch }
  pendingScreen = screen
  pendingRouter = router
  if (first) queueMicrotask(flush)
}

/** The shared writer, for a page that sets query keys by hand (Accounts' sort). */
export function useQueryWriter(): (patch: QueryPatch) => void {
  const router = useRouter()
  return (patch) => writeQuery(router, patch, viewKey(router.currentRoute.value))
}

/** A reactive object of query-backed fields; see lib/queryState.ts. */
export function useQueryState<S extends QuerySchema>(schema: S): QueryStateOf<S> {
  const route = useRoute()
  const router = useRouter()
  const { state, dispose } = createQueryState(schema, {
    query: () => route.query as RawQuery,
    screen: () => viewKey(route),
    write: (patch, screen) => writeQuery(router, patch, screen),
  })
  onScopeDispose(dispose)
  return state
}
