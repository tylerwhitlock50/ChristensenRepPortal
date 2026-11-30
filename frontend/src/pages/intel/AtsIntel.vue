<script setup lang="ts">
import { computed, ref, toRefs } from 'vue'
import { useNow } from '@vueuse/core'
import type { ColumnDef } from '@tanstack/vue-table'
import {
  compareStockCategories,
  hasProductLine,
  isGunStockRow,
  stockCategory,
  useAtsList,
  type AtsRow,
} from '@/composables/useIntel'
import { useDataFreshness } from '@/composables/useDataFreshness'
import { isViewMissing, useTerritoryAccounts } from '@/composables/useOverview'
import { useAccountSkuGaps } from '@/composables/useAccountGaps'
import { useReorderCandidates } from '@/composables/useReorderCandidates'
import AccountPicker from '@/components/AccountPicker.vue'
import DataGrid from '@/components/DataGrid.vue'
import SkuProspectsSheet from '@/components/SkuProspectsSheet.vue'
import AppBadge from '@/components/ui/AppBadge.vue'
import AppCard from '@/components/ui/AppCard.vue'
import AsyncState from '@/components/ui/AsyncState.vue'
import StatTile from '@/components/ui/StatTile.vue'
import ProductLink from '@/components/ui/ProductLink.vue'
import ExportMenu from '@/components/ui/ExportMenu.vue'
import type { ExportColumn } from '@/lib/xlsx'
import { exportTimestamp } from '@/lib/download'
import { clockStamp, count } from '@/lib/format'
import { isAtsStale, newestLoadedAt } from '@/lib/stockFreshness'
import { useFeatureFlags } from '@/composables/useAppSettings'
import { trackAction } from '@/lib/usage'
import { qp } from '@/lib/queryState'
import { useQueryState } from '@/composables/useQueryState'

/**
 * ATS — what the company can actually sell right now, straight from the
 * ERP's certified calculation (erp.fact_available_to_sell, landed from
 * bi.vw_FactAvailableToSell, reloaded every 15 minutes on weekdays). On
 * hand is sellable SHIPPING stock — the rack locations R01–R09 once the ERP
 * view change of 2026-10-27 lands, SHIPPING net of R10 staging before it;
 * committed = allocated open orders; backlog = all open demand;
 * ATS is signed, so negatives mean oversold. The upstream model does not
 * (yet) certify inbound supply or a next-available date.
 *
 * Reps see it as "In stock": "ATS" is the ERP's word, not theirs. Routes and
 * names keep 'ats'.
 */
/* The page's search and toggles live in the address bar (useQueryState), so
   opening an account from here and coming Back finds the list as it was, and
   a pasted link shows the same view. Defaults stay out of the URL. The
   header search's product results land here with ?q=<SKU>&guns=0&group=0
   (GlobalSearchSheet): one SKU, which may be a part, shown flat and not
   hidden by "Guns only"; a second pick made from this page is followed. */
const ui = useQueryState({
  q: qp.text('q', { debounce: 300 }),
  guns: qp.bool('guns', true),
  group: qp.bool('group', true),
  instock: qp.bool('instock', true),
  acct: qp.text('acct'),
  show: qp.enum('show', ['new', 'reorders'] as const, 'new'),
})
const {
  q: search,
  guns: gunsOnly,
  group: byCategory,
  instock: inStockOnly,
  acct: gapAccountKey,
  show: gapMode,
} = toRefs(ui)
const query = useAtsList()
const allRows = computed(() => query.data.value ?? [])

/* ---- "show me the gaps for one dealer" ---------------------------------
   The catalog minus what the chosen account already buys. The account's
   history comes from the same RPC the account page's opportunity card uses
   (036), so the two screens can never disagree about what a dealer carries.

   The picker is fed from the territory rows the Overview already cached, so
   choosing an account costs one RPC and no book query.
------------------------------------------------------------------------- */
/* gapAccountKey (?acct=) is declared with the page's other URL state above. */

/**
 * Two questions about one dealer, one toggle: what could they START
 * carrying ("New to them" — the SKU-gap RPC's never-bought rows, which is
 * all this page used to show), and what do they already buy that we can
 * ship ("Reorders" — report_reorder_candidates, the account card's first
 * list; on a database without it, the gap RPC's bought-before rows).
 * (?show=, declared above.)
 */

const reordersQuery = useReorderCandidates(
  () => (gapMode.value === 'reorders' ? gapAccountKey.value : ''),
  50,
)
const reordersFromGaps = computed(
  () => gapMode.value === 'reorders' && reordersQuery.unavailable.value,
)
// 100, not the card's 25: this page lays the suggestions over the whole
// catalog, and a rep scrolling a "gaps" list of 25 reads it as everything.
const gapsQuery = useAccountSkuGaps(
  computed(() => (gapMode.value === 'new' || reordersFromGaps.value ? gapAccountKey.value : '')),
  100,
)
const accountsQuery = useTerritoryAccounts()

const accounts = computed(() =>
  [...(accountsQuery.data.value ?? [])].sort((a, b) =>
    (a.customer_name ?? a.customer_key).localeCompare(
      b.customer_name ?? b.customer_key,
    ),
  ),
)

const gapAccountName = computed(() => {
  const a = accounts.value.find((x) => x.customer_key === gapAccountKey.value)
  return a?.customer_name || gapAccountKey.value || 'this account'
})

/**
 * The RPC returns a RANKED SHORTLIST of what this dealer does not carry —
 * guns only, in stock, bought by 4+ dealers, top N by breadth — not the
 * complement of their history, so the filtered grid is "suggestions", never
 * "everything they lack", and the copy below says so. On error or while
 * loading, fall through to the whole catalog rather than showing an empty
 * grid — a rep who picked an account and got nothing would read that as
 * "no stock", not "still loading".
 */
const gapKeys = computed(() => {
  if (!gapAccountKey.value) return null
  if (gapMode.value === 'reorders' && !reordersFromGaps.value) {
    if (reordersQuery.data.value === undefined) return null
    return new Set(reordersQuery.rows.value.map((r) => r.part_key))
  }
  const rowsOut = gapsQuery.data.value
  if (!rowsOut) return null
  const wantBought = gapMode.value === 'reorders'
  return new Set(rowsOut.filter((r) => r.bought_before === wantBought).map((r) => r.part_key))
})

/** Reorders that are due now get a badge in the grid. */
const dueKeys = computed(
  () =>
    new Set(
      gapMode.value === 'reorders' && gapAccountKey.value
        ? reordersQuery.rows.value.filter((r) => r.is_due).map((r) => r.part_key)
        : [],
    ),
)

/** The query behind the current account filter, for its status line. */
const filterQuery = computed(() =>
  gapMode.value === 'reorders' && !reordersFromGaps.value ? reordersQuery : gapsQuery,
)

/* "Who should I call?" — one sheet for the page, opened from any row. */
const prospectPart = ref<AtsRow | null>(null)
const prospectsOpen = ref(false)
function whoToCall(row: AtsRow) {
  trackAction('who_to_call', { what: row.part_id ?? row.part_key })
  prospectPart.value = row
  prospectsOpen.value = true
}

/**
 * "Guns only", default on (G07). A domestic rep sells rifles off this list;
 * the parts, accessories and barreled actions that share the warehouse
 * (isGunStockRow: the Global page's gun test, minus FG-BARACT) made it read
 * as 66 sellable SKUs when the rack held about 20 guns. Unlike "In stock
 * only" this narrows the tiles too — the question the page answers is "how
 * many guns can I sell", and a tile counting cleaning kits answers a
 * different one. Not remembered between visits, like the page's other
 * toggles: a visit from the nav starts on the rep's list. Back restores the
 * toggle from the URL (?guns=0), and a header-search pick arrives with it
 * off so a part or stock the rep picked there is not hidden behind an empty
 * grid. (Declared above with the page's other URL state.)
 */

const rows = computed(() => {
  const scoped = gapKeys.value
    ? allRows.value.filter((r) => gapKeys.value!.has(r.part_key))
    : allRows.value
  return gunsOnly.value ? scoped.filter(isGunStockRow) : scoped
})

/**
 * Default-on per rep feedback: the list is "what can I sell", and a page of
 * zeros isn't that. The tiles keep counting the full set so "Out of stock"
 * stays truthful — and tapping that tile flips this off to show them.
 * (?instock=0, declared above.)
 */

const displayRows = computed(() =>
  inStockOnly.value ? rows.value.filter((r) => r.ats_qty > 0) : rows.value,
)

/**
 * "By category", default on (rep feedback, 2026-11): the list split into a
 * section per product family — Evoke, Ridgeline FFT, Mesa… — with barreled
 * actions and components last, each headed by its SKU and unit count. On a
 * phone the Family dropdown was the only way to get there, and half of the
 * field reads this page on a phone. Off gives back the one flat list, best
 * sellers first. A SKU that arrives from the header search starts flat
 * (?group=0): one row needs no sections. (Declared above.)
 */
/** Units a section can sell: oversold SKUs count as zero, like the tile. */
const unitsIn = (list: AtsRow[]) => list.reduce((a, x) => a + Math.max(0, x.ats_qty), 0)

/* ---- "Stock as of 9:15 AM" ---------------------------------------------
   Stock loads every 15 minutes on weekdays, so the page says which load it
   is showing: v_data_freshness.ats_loaded_at (the last time the table was
   confirmed against the ERP), or, on a database without that column, the
   rows' own loaded_at. Ember once three loads in a row are missing during
   loading hours (lib/stockFreshness.ts) — a rep quoting availability off a
   list that stopped updating at 7 AM should see it before the dealer does.
------------------------------------------------------------------------- */
const { atsLoadedAt } = useDataFreshness()
const now = useNow({ interval: 60_000 })
const stockAsOf = computed(() => atsLoadedAt.value ?? newestLoadedAt(allRows.value))
const stockStale = computed(() => isAtsStale(stockAsOf.value, now.value))
const STALE_HINT =
  'Stock normally reloads every 15 minutes on weekdays. ' +
  'This list has not been updated for over 45 minutes.'

/* Product line (dim_part.product_code, 20261027090200) beside Family — the
   column Tableau calls Family. Hidden until the view carries it. */
const showProductLine = computed(() => hasProductLine(allRows.value))

/** Feed-not-landed reads differently from a real failure. */
const feedMissing = computed(() => isViewMissing(query.error.value))

const totals = computed(() => {
  const r = rows.value
  return {
    sellable: r.filter((x) => x.ats_qty > 0).length,
    units: r.reduce((a, x) => a + Math.max(0, x.ats_qty), 0),
    out: r.filter((x) => x.ats_qty <= 0).length,
  }
})

/* "Order now" — a door into the order writer with the SKU carried along.
   Exists only while the orders feature is on; the /orders routes redirect
   away when it's off, so a dead link would be worse than none. */
const flags = useFeatureFlags()

const columns = computed<ColumnDef<AtsRow, any>[]>(() => [
  { id: 'part_id', header: 'SKU', accessorKey: 'part_id', meta: { filter: 'text' } },
  { id: 'part_description', header: 'Description', accessorKey: 'part_description' },
  {
    id: 'product_family',
    header: 'Family',
    accessorKey: 'product_family',
    meta: { filter: 'select' },
  },
  ...(showProductLine.value
    ? [
        {
          id: 'product_code',
          header: 'Product line',
          accessorKey: 'product_code',
          meta: { filter: 'select' },
        } as ColumnDef<AtsRow, any>,
      ]
    : []),
  {
    id: 'chambering',
    header: 'Chambering',
    accessorKey: 'chambering',
    meta: { filter: 'select' },
  },
  // Reps read UPCs to dealers, and the search box only looks in columns
  // (TanStack searches column values, not row fields), so a UPC typed there
  // found nothing while the UPC was CSV-only (G08, G26).
  { id: 'upc', header: 'UPC', accessorKey: 'upc' },
  // "Available", the word every other screen uses for this number (Before
  // you call, Ready to ship, the header search) — beside "On hand", "In
  // stock" read as a second name for the same thing.
  { id: 'ats_qty', header: 'Available', accessorKey: 'ats_qty' },
  { id: 'on_hand_qty', header: 'On hand', accessorKey: 'on_hand_qty' },
  { id: 'committed_qty', header: 'Committed', accessorKey: 'committed_qty' },
  // "Open orders", not "Backlog" (rep feedback, 2026-11): it is every unit
  // on an open customer order, company-wide — the number Available subtracts.
  { id: 'backlog_qty', header: 'Open orders', accessorKey: 'backlog_qty' },
  { id: 'who', header: '', enableSorting: false } as ColumnDef<AtsRow, any>,
  ...(flags.orders.value
    ? [{ id: 'order', header: '', enableSorting: false } as ColumnDef<AtsRow, any>]
    : []),
])

/** "18 available", "None available", or "Oversold by 3" when below zero. */
function availableText(qty: number): string {
  if (qty < 0) return `Oversold by ${count(-qty)}`
  if (qty === 0) return 'None available'
  return `${count(qty)} available`
}

const visible = ref<AtsRow[]>([])
/** The grid's own search + column filters, in words (DataGrid filtersChange). */
const gridFilters = ref<string[]>([])
const exportColumns = computed<ExportColumn<AtsRow>[]>(() => [
  { key: 'part_id', header: 'SKU', type: 'text' },
  { key: 'part_description', header: 'Description' },
  { key: 'product_family', header: 'Family' },
  ...(showProductLine.value
    ? [
        { key: 'product_code', header: 'Product line' },
        { key: 'product_code_description', header: 'Product line description' },
      ]
    : []),
  { key: 'chambering', header: 'Chambering' },
  { key: 'barrel_length', header: 'Barrel', type: 'text' },
  // Text on purpose: a UPC is an identifier, and Excel would show a number
  // as 8.4E+11.
  { key: 'upc', header: 'UPC', type: 'text' },
  { key: 'ats_qty', header: 'Available qty', type: 'number' },
  { key: 'on_hand_qty', header: 'On hand', type: 'number' },
  { key: 'committed_qty', header: 'Committed', type: 'number' },
  { key: 'backlog_qty', header: 'Open orders', type: 'number' },
])

/* The account pick only narrows the rows once that account's history has
   loaded (gapKeys). While it loads, and after it fails, `rows` is the whole
   catalog: the file must not be labeled as one dealer's list then. */
const accountFilterApplied = computed(() => !!gapAccountKey.value && gapKeys.value !== null)
/** Picked, still loading: the grid is about to change under the rep. */
const accountFilterLoading = computed(
  () => !!gapAccountKey.value && gapKeys.value === null && filterQuery.value.isPending.value,
)

/* What the downloaded sheet says about itself: title, what the numbers
   mean, which stock load it is, and every toggle that narrowed it. */
const exportTitle = computed(() =>
  accountFilterApplied.value
    ? gapMode.value === 'new'
      ? `In stock — new to ${gapAccountName.value}`
      : `In stock — reorders for ${gapAccountName.value}`
    : 'In stock — available to sell',
)
const exportFilenamePrefix = computed(() =>
  accountFilterApplied.value
    ? `in-stock-${gapMode.value === 'new' ? 'new-to' : 'reorders'}-${gapAccountKey.value}`
    : 'in-stock',
)
const EXPORT_DESCRIPTION =
  'Company-wide availability by SKU. Available = sellable on-hand stock minus open ' +
  'customer orders; a negative number means oversold. Open orders = units on open ' +
  'customer orders, all customers. Committed = the part of those already allocated ' +
  'to a specific order.'
const exportDetails = computed(() => [
  stockAsOf.value ? `Stock as of ${exportTimestamp(new Date(stockAsOf.value))}` : null,
  // The page turns its stamp ember and warns; the file must say it too.
  stockStale.value &&
    'Stock is not updating (no load for over 45 minutes): check before you promise stock',
  inStockOnly.value ? 'In stock only (out-of-stock SKUs hidden)' : 'Includes out-of-stock SKUs',
  gunsOnly.value
    ? 'Guns only (parts, accessories and barreled actions hidden)'
    : 'Guns, parts and accessories',
  accountFilterApplied.value
    ? gapMode.value === 'new'
      ? `Account: ${gapAccountName.value} — top in-stock suggestions they have never bought`
      : `Account: ${gapAccountName.value} — in-stock items they have bought before`
    : gapAccountKey.value &&
      `Account filter not applied (${gapAccountName.value}'s history did not load): whole catalog`,
  byCategory.value && 'Grouped by category',
  ...gridFilters.value,
])
</script>

<template>
  <div class="space-y-4">
    <!-- The feed is a separate deployment step (ERP view + ETL entry); say
         so instead of erroring while it's on the way. -->
    <AppCard v-if="feedMissing" title="In stock">
      <p class="text-ink-2 text-[15px] leading-relaxed">
        The in-stock feed hasn't landed yet. Once the ERP-side view
        (<code>bi.vw_FactAvailableToSell</code>) ships and the next load
        runs, this page fills in on its own.
      </p>
    </AppCard>

    <AsyncState
      v-else
      :loading="query.isPending.value"
      :error="query.error.value"
      :has-data="query.data.value !== undefined"
      :updated-at="query.dataUpdatedAt.value"
      :empty="!query.isPending.value && allRows.length === 0"
      empty-title="No stock data yet"
      empty-body="The table exists but the ERP stock load hasn't filled it. Check back after the next load."
      :rows="4"
      @retry="query.refetch()"
    >
      <p
        v-if="stockAsOf"
        class="mb-2 text-xs"
        :class="stockStale ? 'text-accent font-semibold' : 'text-muted'"
        :title="stockStale ? STALE_HINT : undefined"
      >
        Stock as of {{ clockStamp(stockAsOf, now) }}<template v-if="stockStale">
          · not updating, check before you promise stock</template>
      </p>
      <div class="border-line bg-line grid grid-cols-3 gap-px border">
        <StatTile label="Sellable SKUs" :value="count(totals.sellable)" />
        <StatTile label="Units available" :value="count(totals.units)" />
        <!-- The out-of-stock rows are hidden by default (toggle below), so
             this tile is also the way to see them. -->
        <button
          type="button"
          class="block h-full w-full text-left"
          :title="inStockOnly ? 'Show the out-of-stock rows' : 'Hide the out-of-stock rows'"
          @click="inStockOnly = !inStockOnly"
        >
          <StatTile
            class="h-full transition-colors hover:bg-canvas"
            label="Out of stock"
            :value="count(totals.out)"
            :tone="totals.out > 0 ? 'alert' : 'default'"
          />
        </button>
      </div>

      <!--
        "What can I sell THIS dealer?" — the catalog filtered to what the
        chosen account does not already carry. Same one-click shape as the
        account dropdown on Open orders, but answering the opposite
        question. Without it this page is territory-agnostic: it can say what
        is in stock, but not who to put it in front of.
      -->
      <AppCard :padded="false" class="mt-4">
        <template #header>
          <h2 class="u-label text-ink">Available to sell</h2>
          <ExportMenu
            :rows="visible"
            :columns="exportColumns"
            :title="exportTitle"
            :filename="exportFilenamePrefix"
            :description="EXPORT_DESCRIPTION"
            :details="exportDetails"
            sheet-name="In stock"
            :disabled="accountFilterLoading"
          />
        </template>

        <div class="border-line space-y-2 border-b p-3">
          <div class="flex flex-wrap items-center gap-2">
            <button
              type="button"
              class="tap-target font-label inline-flex items-center px-4 text-[13px] font-semibold tracking-[0.1em] uppercase"
              :class="
                inStockOnly
                  ? 'bg-ink text-canvas'
                  : 'border-line-2 text-ink-2 border bg-transparent'
              "
              :aria-pressed="inStockOnly"
              @click="inStockOnly = !inStockOnly"
            >
              In stock only
            </button>
            <button
              type="button"
              class="tap-target font-label inline-flex items-center px-4 text-[13px] font-semibold tracking-[0.1em] uppercase"
              :class="
                gunsOnly
                  ? 'bg-ink text-canvas'
                  : 'border-line-2 text-ink-2 border bg-transparent'
              "
              :aria-pressed="gunsOnly"
              @click="gunsOnly = !gunsOnly"
            >
              Guns only
            </button>
            <button
              type="button"
              class="tap-target font-label inline-flex items-center px-4 text-[13px] font-semibold tracking-[0.1em] uppercase"
              :class="
                byCategory
                  ? 'bg-ink text-canvas'
                  : 'border-line-2 text-ink-2 border bg-transparent'
              "
              :aria-pressed="byCategory"
              @click="byCategory = !byCategory"
            >
              By category
            </button>
            <span v-if="!inStockOnly" class="text-muted text-[13px]">
              showing {{ count(totals.out) }} out-of-stock too
            </span>
          </div>
          <AccountPicker
            v-model="gapAccountKey"
            :accounts="accounts"
            placeholder="Filter for one account…"
          />
          <div
            v-if="gapAccountKey"
            class="border-line flex w-fit border"
            role="group"
            aria-label="What to show for this account"
          >
            <button
              type="button"
              class="tap-target font-label px-4 text-[13px] font-semibold tracking-[0.12em] uppercase"
              :class="gapMode === 'new' ? 'bg-ink text-canvas' : 'text-muted'"
              :aria-pressed="gapMode === 'new'"
              @click="gapMode = 'new'"
            >
              New to them
            </button>
            <button
              type="button"
              class="tap-target font-label px-4 text-[13px] font-semibold tracking-[0.12em] uppercase"
              :class="gapMode === 'reorders' ? 'bg-ink text-canvas' : 'text-muted'"
              :aria-pressed="gapMode === 'reorders'"
              @click="gapMode = 'reorders'"
            >
              Reorders
            </button>
          </div>
          <p v-if="gapAccountKey" class="text-muted text-[13px]">
            <template v-if="filterQuery.isPending.value">
              {{ gapMode === 'new' ? "Working out what they don't carry…" : 'Finding what they reorder…' }}
            </template>
            <template v-else-if="filterQuery.error.value">
              Couldn't load that account's history — showing the whole catalog.
            </template>
            <template v-else-if="gapMode === 'new'">
              Top {{ count(rows.length) }} suggestions for {{ gapAccountName }}
              — in stock, carried by 4+ dealers, never bought here. Not a full
              list of what they don't carry.
            </template>
            <template v-else>
              {{ count(rows.length) }} in-stock {{ rows.length === 1 ? 'item' : 'items' }}
              {{ gapAccountName }} has bought before<template v-if="dueKeys.size">,
              {{ count(dueKeys.size) }} due for a reorder</template>.
            </template>
          </p>
        </div>

        <DataGrid
          :columns="columns"
          :data="displayRows"
          :initial-sorting="[{ id: 'ats_qty', desc: true }]"
          searchable
          search-placeholder="Filter by SKU, description, chambering, UPC…"
          v-model:global-filter="search"
          :get-row-id="(r: AtsRow) => r.part_key"
          :group-by="byCategory ? stockCategory : undefined"
          :group-order="compareStockCategories"
          class="p-3"
          @rows-change="visible = $event"
          @filters-change="gridFilters = $event"
        >
          <template #group="{ group, rows: inGroup }">
            <span class="u-label text-ink">{{ group }}</span>
            <span class="text-muted ml-2 text-[13px] whitespace-nowrap">
              {{ count(inGroup.length) }} {{ inGroup.length === 1 ? 'SKU' : 'SKUs' }} ·
              {{ count(unitsIn(inGroup)) }} available
            </span>
          </template>
          <!-- The picture lives on the website — the family page. -->
          <template #cell-part_id="{ row }">
            <ProductLink :family="row.product_family">{{ row.part_id }}</ProductLink>
            <AppBadge v-if="dueKeys.has(row.part_key)" tone="good" class="ml-2">Due</AppBadge>
          </template>
          <template #cell-who="{ row }">
            <button
              type="button"
              class="btn-ghost text-[13px] whitespace-nowrap"
              @click="whoToCall(row)"
            >
              Who should I call?
            </button>
          </template>
          <!-- The grid can be empty because of the in-stock toggle, not the
               data — say so, or a searched-for out-of-stock SKU reads as
               "doesn't exist". -->
          <template #empty>
            <p class="text-muted py-10 text-center text-[15px]">
              <template v-if="inStockOnly && gunsOnly">
                No gun in stock matches. Turn off "In stock only" or "Guns
                only" to see more.
              </template>
              <template v-else-if="inStockOnly">
                Nothing in stock matches. Turn off "In stock only" to include
                out-of-stock SKUs.
              </template>
              <template v-else-if="gunsOnly">
                No gun matches. Turn off "Guns only" to include parts and
                accessories.
              </template>
              <template v-else>Nothing to show.</template>
            </p>
          </template>
          <template #cell-order="{ row }">
            <RouterLink
              :to="{ name: 'orders-new', query: { sku: row.part_id ?? undefined } }"
              class="btn-ghost text-[13px] whitespace-nowrap"
            >
              Order now
            </RouterLink>
          </template>
          <template #cell-ats_qty="{ row }">
            <span
              class="font-semibold tabular-nums"
              :class="row.ats_qty <= 0 ? 'text-accent' : 'text-ink'"
            >
              {{ row.ats_qty < 0 ? availableText(row.ats_qty) : count(row.ats_qty) }}
            </span>
          </template>
          <template #cell-on_hand_qty="{ row }">
            <span class="tabular-nums">{{ count(row.on_hand_qty) }}</span>
          </template>
          <template #cell-committed_qty="{ row }">
            <span class="tabular-nums">{{ count(row.committed_qty) }}</span>
          </template>
          <template #cell-backlog_qty="{ row }">
            <span class="tabular-nums">{{ count(row.backlog_qty) }}</span>
          </template>
          <template #card="{ row }">
            <div class="px-1">
              <div class="flex items-start justify-between gap-3">
                <p class="text-ink min-w-0 text-[15px] font-semibold">
                  {{ row.part_id }} · {{ row.part_description }}
                </p>
                <AppBadge v-if="dueKeys.has(row.part_key)" tone="good" class="shrink-0">Due</AppBadge>
              </div>
              <p class="text-muted mt-0.5 text-xs">
                {{ row.product_family }} · {{ row.chambering }}<template v-if="row.upc">
                  · UPC {{ row.upc }}</template>
              </p>
              <p class="mt-1 text-sm tabular-nums" :class="row.ats_qty <= 0 ? 'text-accent' : 'text-ink-2'">
                {{ availableText(row.ats_qty) }} · {{ count(row.on_hand_qty) }} on hand<template
                  v-if="row.backlog_qty > 0"> · {{ count(row.backlog_qty) }} on open orders</template>
                <ProductLink :family="row.product_family" fallback="none">
                  · see it
                </ProductLink>
              </p>
              <div class="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1">
                <button
                  type="button"
                  class="btn-ghost text-[13px]"
                  @click="whoToCall(row)"
                >
                  Who should I call?
                </button>
                <RouterLink
                  v-if="flags.orders.value"
                  :to="{ name: 'orders-new', query: { sku: row.part_id ?? undefined } }"
                  class="text-ink text-sm font-semibold underline decoration-dotted underline-offset-2"
                >
                  Order now
                </RouterLink>
              </div>
            </div>
          </template>
        </DataGrid>
        <!-- The four numbers in one line: "Backlog" beside "Committed" read
             as two names for one thing (rep feedback, 2026-11). -->
        <p class="border-line text-muted border-t p-3 text-[13px] leading-relaxed">
          <span class="text-ink-2 font-semibold">Available</span> = on hand minus open orders.
          <span class="text-ink-2 font-semibold">Open orders</span> = units customers have
          ordered that have not shipped, across every account.
          <span class="text-ink-2 font-semibold">Committed</span> = the part of those already
          allocated to a specific order.
        </p>
      </AppCard>
    </AsyncState>

    <SkuProspectsSheet v-model:open="prospectsOpen" :part="prospectPart" />
  </div>
</template>
