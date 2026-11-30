<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useRoute } from 'vue-router'
import { fadeMask, overflowEdges, revealScrollLeft, type SectionTab } from '@/lib/tabStrip'

/**
 * A section's tab strip (Sales Intel, Orders, Admin): one row of links that
 * scrolls sideways when it doesn't fit.
 *
 * At 390px Sales Intel shows about two and a half of its six tabs, so the
 * strip (1) scrolls the active tab into view — a rep landing on Price Lists
 * sees it lit — and (2) fades the edge that hides more tabs, so a cut-off
 * tab reads as "more this way". Neither shows on a desktop, where every tab
 * fits.
 *
 * Revealing scrolls the strip itself (scrollTo), never scrollIntoView: that
 * would also scroll the window and undo the position Back just restored.
 */
const props = defineProps<{ tabs: readonly SectionTab[]; label: string }>()

const route = useRoute()
const strip = ref<HTMLElement | null>(null)
const edges = ref({ left: false, right: false })

function measure() {
  const el = strip.value
  if (!el) return
  edges.value = overflowEdges(el.scrollLeft, el.clientWidth, el.scrollWidth)
}

function reveal() {
  const el = strip.value
  const active = el?.querySelector<HTMLElement>('[aria-current="page"]')
  if (!el || !active) return measure()
  const left = revealScrollLeft(el.scrollLeft, el.clientWidth, active.offsetLeft, active.offsetWidth)
  if (left !== null) {
    const smooth = !window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    el.scrollTo({ left, behavior: smooth ? 'smooth' : 'auto' })
  }
  measure()
}

const maskStyle = computed(() => {
  const mask = fadeMask(edges.value)
  return mask ? { maskImage: mask, WebkitMaskImage: mask } : undefined
})

onMounted(() => {
  void nextTick(reveal)
  // Tab widths settle once the condensed face has loaded.
  void document.fonts?.ready.then(reveal)
  window.addEventListener('resize', measure)
})
onBeforeUnmount(() => window.removeEventListener('resize', measure))
watch(
  () => route.name,
  () => void nextTick(reveal),
)
watch(
  () => props.tabs.length,
  () => void nextTick(reveal),
)

const tabClass =
  'tap-target font-label text-muted hover:text-ink flex shrink-0 items-center border-b-2 border-transparent px-4 text-[13px] font-semibold tracking-[0.14em] uppercase'
const activeClass = '!text-ink !border-accent'
</script>

<template>
  <nav
    ref="strip"
    class="border-line relative -mx-4 flex overflow-x-auto border-b px-4"
    :style="maskStyle"
    :aria-label="label"
    @scroll.passive="measure"
  >
    <RouterLink
      v-for="tab in tabs"
      :key="tab.label"
      :to="tab.to"
      :class="tabClass"
      :active-class="tab.exact ? '' : activeClass"
      :exact-active-class="activeClass"
    >
      {{ tab.label }}
    </RouterLink>
  </nav>
</template>
