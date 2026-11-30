/**
 * Route names in the nav's words, for Admin › Usage. Kept out of
 * lib/usage.ts, which every page loads for tracking, so these labels stay off
 * the entry chunk (scripts/check-bundle.mjs).
 */

/** Section prefixes, so "Price Lists" under Intel and under Admin read apart. */
const SECTIONS: readonly [RegExp, string][] = [
  [/^intel-/, 'Intel'],
  [/^admin-/, 'Admin'],
  [/^orders?(-|$)/, 'Orders'],
]

/**
 * Pages that were retired after usage was logged against them, so old rows
 * still read in words. 'intel-backlog' became the By SKU cut of Open orders
 * (4becaee); its route name is gone, so the router has no title for it.
 */
const RETIRED_TITLES: Readonly<Record<string, string>> = {
  'intel-backlog': 'Backlog (retired)',
}

/**
 * A route name in the words the nav uses: "Intel › In stock". `titles` is
 * route name → meta.title (from the router); a retired page reads as
 * RETIRED_TITLES says, and any other page that no longer exists falls back
 * to its stored name.
 */
export function pageLabel(page: string | null | undefined, titles: Readonly<Record<string, string>>): string {
  if (!page) return 'Unknown'
  const title = titles[page] ?? RETIRED_TITLES[page] ?? page
  const section = SECTIONS.find(([re]) => re.test(page))?.[1]
  return section && title !== section ? `${section} › ${title}` : title
}
