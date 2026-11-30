<script setup lang="ts">
import { computed } from 'vue'
import { useSessionStore } from '@/stores/session'
import { useFeatureFlags } from '@/composables/useAppSettings'
import SectionTabs from '@/components/ui/SectionTabs.vue'
import type { SectionTab } from '@/lib/tabStrip'

/**
 * The Orders shell — same tab-bar shape as AdminLayout/SalesIntelLayout.
 * The Entry Queue tab appears only for inside sales (order_entry) and
 * admins; the rep's pair is My Orders + New Order. Inside sales has all
 * three: since 20261113090000 they draft orders for any account too. For
 * them and admins the list is everyone's orders (opening on their own), so
 * the tab is just "Orders".
 */
const session = useSessionStore()
/** /orders also opens for Claude drafting alone; New Order is hand entry. */
const flags = useFeatureFlags()

const tabs = computed(() => {
  const items: { to: { name: string }; label: string }[] = []
  items.push({
    to: { name: 'orders' },
    label: session.isOrderEntry || session.isAdmin ? 'Orders' : 'My Orders',
  })
  if (flags.orders.value) {
    items.push({ to: { name: 'orders-new' }, label: 'New Order' })
  }
  if (session.isOrderEntry || session.isAdmin) {
    items.push({ to: { name: 'orders-queue' }, label: 'Entry Queue' })
  }
  return items
})

const sectionTabs = computed<SectionTab[]>(() =>
  tabs.value.map((t) => ({ ...t, exact: t.to.name === 'orders' })),
)
</script>

<template>
  <div class="space-y-5">
    <header class="flex flex-wrap items-baseline justify-between gap-2">
      <h1 class="u-display text-ink text-3xl">Orders</h1>
    </header>

    <!-- The index tab ('/orders') matches every child by prefix, so it
         lights only on exact match (exact); the real tabs use normal matching. -->
    <SectionTabs :tabs="sectionTabs" label="Order sections" />

    <RouterView />
  </div>
</template>
