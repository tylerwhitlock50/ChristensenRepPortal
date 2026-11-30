/**
 * The Back link at the top of an account, an order and Help
 * (components/ui/BackLink.vue): where it goes and what it says. Pure, so the
 * rules are tested without a router.
 *
 * Why a link at all: the portal installs as a home-screen app, and on an
 * iPhone that app has no Back button. And going *back* — not to a fixed
 * page — returns the rep to the list they came from with its search,
 * filters and scroll intact (they live in the URL, lib/queryState.ts).
 */

/** An app path we may navigate to: '/…', never '//host' or '/\host'. */
export function isSafeAppPath(p: unknown): p is string {
  return typeof p === 'string' && p.startsWith('/') && !p.startsWith('//') && !p.startsWith('/\\')
}

/** What the router says about a path (router.resolve), reduced to what matters. */
export interface BackEntry {
  /** Route name; null when nothing matched. */
  name: string | null
  /** The screen, without its query (lib/usage viewKey). */
  key: string
  title: string | null
  isPublic: boolean
  isBare: boolean
}

/**
 * A history entry is worth going back to unless it is a sign-in or
 * single-purpose screen (public / bare: /login, the OAuth consent), the
 * not-found page, or a route the caller names in `skip` (the order writer,
 * which pushes the order page after a save).
 */
export function isUsableEntry(e: BackEntry | null, skip: readonly string[] = []): e is BackEntry {
  return (
    !!e &&
    !!e.name &&
    e.name !== 'not-found' &&
    !e.isPublic &&
    !e.isBare &&
    !skip.includes(e.name)
  )
}

export type BackPlan = 'history' | 'explicit' | 'fallback'

/**
 * history  — router.back(): the previous entry is a real page (and, with an
 *            explicit target, the same screen as it), so filters and scroll
 *            come back with it.
 * explicit — push the explicit target (Help's ?from=, when the rep didn't
 *            come straight from there).
 * fallback — push the page's fallback: a fresh tab, a deep link, a link
 *            opened from an email.
 */
export function backPlan(
  previous: BackEntry | null,
  explicit: BackEntry | null,
  skip: readonly string[] = [],
): BackPlan {
  const prevOk = isUsableEntry(previous, skip)
  if (explicit && isUsableEntry(explicit, skip)) {
    return prevOk && previous.key === explicit.key ? 'history' : 'explicit'
  }
  return prevOk ? 'history' : 'fallback'
}

/** "Back to In stock"; plain "Back" when the target is this same kind of page. */
export function backLabel(target: BackEntry | null, currentName: string | null): string {
  if (!target?.name || !target.title) return 'Back'
  if (target.name === currentName) return 'Back'
  if (target.name === 'account') return 'Back to account'
  return `Back to ${target.title}`
}
