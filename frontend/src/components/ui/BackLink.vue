<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useRoute, useRouter, type RouteLocationRaw } from 'vue-router'
import { backLabel, backPlan, isSafeAppPath, type BackEntry } from '@/lib/backLink'
import { viewKey } from '@/lib/usage'

/**
 * "← Back to In stock" at the top of an account, an order or Help.
 *
 * Goes *back* when the previous entry is a real page (router.back(), so the
 * list comes back with its filters, search and scroll), else to `fallback`
 * (a fresh tab, a deep link, a link from an email). With `to` — Help's
 * ?from= — it goes back when the rep came straight from there, else to `to`.
 * The rules are lib/backLink.ts.
 *
 * A real link (href) underneath, so Cmd-click and middle-click still open
 * the right page in a new tab. Thumb-sized (tap-target): in the iPhone
 * home-screen app it is the only Back there is.
 */
const props = withDefaults(
  defineProps<{
    fallback: RouteLocationRaw
    /** An explicit target path (validated: an app path only). */
    to?: string | null
    /** Route names never to go back to. */
    skip?: string[]
    /** dark = on the ink header (the account page). */
    tone?: 'light' | 'dark'
  }>(),
  { to: null, skip: () => [], tone: 'light' },
)

const route = useRoute()
const router = useRouter()

/* vue-router keeps the previous entry's path in history.state.back; a
   replace (a filter written to the URL) keeps it. Re-read per navigation. */
const previousPath = ref<string | null>(null)
watch(
  () => route.fullPath,
  () => {
    const back = (window.history.state as { back?: unknown } | null)?.back
    previousPath.value = isSafeAppPath(back) ? back : null
  },
  { immediate: true },
)

function entryFor(location: RouteLocationRaw | null): BackEntry | null {
  if (!location) return null
  const r = router.resolve(location)
  return {
    name: typeof r.name === 'string' ? r.name : null,
    key: viewKey(r),
    title: typeof r.meta.title === 'string' ? r.meta.title : null,
    isPublic: !!r.meta.public,
    isBare: !!r.meta.bare,
  }
}

const explicitPath = computed(() => (isSafeAppPath(props.to) ? props.to : null))
const previous = computed(() => entryFor(previousPath.value))
const explicit = computed(() => entryFor(explicitPath.value))
const plan = computed(() => backPlan(previous.value, explicit.value, props.skip))

const targetLocation = computed<RouteLocationRaw>(() =>
  plan.value === 'history'
    ? previousPath.value!
    : plan.value === 'explicit'
      ? explicitPath.value!
      : props.fallback,
)
const href = computed(() => router.resolve(targetLocation.value).href)
const label = computed(() =>
  backLabel(entryFor(targetLocation.value), typeof route.name === 'string' ? route.name : null),
)

function onClick(e: MouseEvent) {
  if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) {
    return
  }
  e.preventDefault()
  if (plan.value === 'history') router.back()
  else void router.push(targetLocation.value)
}

const toneClass = computed(() =>
  props.tone === 'dark' ? 'text-[#C9C5BB] hover:text-canvas' : 'text-ink-2 hover:text-ink',
)
</script>

<template>
  <a
    :href="href"
    class="tap-target font-label -ml-2 inline-flex max-w-full items-center gap-1.5 px-2 text-[13px] font-semibold tracking-[0.14em] uppercase"
    :class="toneClass"
    @click="onClick"
  >
    <svg
      class="size-4 shrink-0"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      stroke-width="2"
      stroke-linecap="round"
      stroke-linejoin="round"
      aria-hidden="true"
    >
      <path d="M15 18l-6-6 6-6" />
    </svg>
    <span class="truncate">{{ label }}</span>
  </a>
</template>
