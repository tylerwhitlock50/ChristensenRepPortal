<script setup lang="ts">
import { useRoute } from 'vue-router'
import FreshnessStamp from '@/components/FreshnessStamp.vue'
import SectionTabs from '@/components/ui/SectionTabs.vue'
import type { SectionTab } from '@/lib/tabStrip'
import { TABLEAU_ARTICLE_SLUG } from '@/lib/helpLinks'

/**
 * The Sales Intel shell — one nav entry fans out into the report tabs, the
 * same shape as AdminLayout. "Intel", not "Reports": reports are accounting;
 * this section exists to make a rep smarter before a customer conversation.
 * Every child page follows the same flow: metrics up top, then the detail
 * grid — with a slot in the middle where per-report Sales Briefs (AI
 * Actions) land as they ship.
 *
 * Open orders and Shipments are the two book lists outside reps used to pull
 * from Tableau (G03, G04): every open line and every packlist in the book,
 * filterable and exportable, so Tableau can go away for them.
 *
 * There is no "Backlog" tab: it showed the open order lines added up by SKU,
 * which is now the By SKU cut inside Open orders (one list, one set of
 * filters, one total). /intel/backlog redirects there.
 */
/* In the order reps use them (Admin › Usage, Nov 2026): In stock is the
   most-used page in the portal, so it comes first and /intel lands on it
   (router). "ATS" is the ERP's word; reps read "In stock". The route keeps
   'ats'. */
const tabs: SectionTab[] = [
  { to: { name: 'intel-ats' }, label: 'In stock' },
  { to: { name: 'intel-sku' }, label: 'SKU Sales' },
  { to: { name: 'intel-open-orders' }, label: 'Open orders' },
  { to: { name: 'intel-shipments' }, label: 'Shipments' },
  { to: { name: 'intel-global' }, label: 'Global' },
  { to: { name: 'intel-price-lists' }, label: 'Price Lists' },
]

/* The question every rep coming off Tableau asks first (G10). Opens the help
   article in place, the same way the header's "?" reaches Help: ?article=
   expands it, ?from= keeps the way back. */
const route = useRoute()
</script>

<template>
  <div class="space-y-5">
    <header class="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
      <h1 class="u-display text-ink text-3xl">Sales Intel</h1>
      <div class="flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <FreshnessStamp />
        <RouterLink
          :to="{
            name: 'help',
            query: { article: TABLEAU_ARTICLE_SLUG, from: route.fullPath },
          }"
          class="text-ink-2 text-xs underline decoration-dotted underline-offset-2"
        >
          Why don't these match Tableau?
        </RouterLink>
      </div>
    </header>

    <SectionTabs :tabs="tabs" label="Sales intel sections" />

    <RouterView />
  </div>
</template>
