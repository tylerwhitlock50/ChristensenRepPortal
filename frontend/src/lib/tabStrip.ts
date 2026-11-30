/**
 * The horizontal tab strip (components/ui/SectionTabs.vue): where to scroll
 * so the active tab shows, and which edges to fade. Pure, so it is tested
 * without a browser.
 */
import type { RouteLocationRaw } from 'vue-router'

export interface SectionTab {
  to: RouteLocationRaw
  label: string
  /** Light only on an exact match (an index tab that is every child's prefix). */
  exact?: boolean
}

/**
 * The scrollLeft that brings an item fully into view with `pad` px to
 * spare, or null when it is already visible (so the strip doesn't jump).
 * `itemLeft` is the item's offset inside the scrolled content.
 */
export function revealScrollLeft(
  scrollLeft: number,
  viewWidth: number,
  itemLeft: number,
  itemWidth: number,
  pad = 16,
): number | null {
  if (itemLeft - pad < scrollLeft) return Math.max(0, itemLeft - pad)
  const overshoot = itemLeft + itemWidth + pad - (scrollLeft + viewWidth)
  if (overshoot > 0) return scrollLeft + overshoot
  return null
}

/** Which edges hide tabs: a 4 px tolerance absorbs sub-pixel widths. */
export function overflowEdges(
  scrollLeft: number,
  viewWidth: number,
  scrollWidth: number,
): { left: boolean; right: boolean } {
  return {
    left: scrollLeft > 4,
    right: scrollLeft + viewWidth < scrollWidth - 4,
  }
}

/** The CSS mask for those edges, or undefined when nothing is hidden. */
export function fadeMask(edges: { left: boolean; right: boolean }): string | undefined {
  if (edges.left && edges.right) {
    return 'linear-gradient(to right, transparent, #000 2.5rem, #000 calc(100% - 2.5rem), transparent)'
  }
  if (edges.right) return 'linear-gradient(to right, #000 calc(100% - 3rem), transparent)'
  if (edges.left) return 'linear-gradient(to right, transparent, #000 3rem)'
  return undefined
}
