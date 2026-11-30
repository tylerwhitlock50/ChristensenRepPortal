<script setup lang="ts">
import { computed, ref, toRefs } from 'vue'
import type { ColumnDef } from '@tanstack/vue-table'
import { qp } from '@/lib/queryState'
import { useQueryState } from '@/composables/useQueryState'
import {
  BEST_SELLER_MIN_DEALERS,
  isBroadlyStocked,
  isGunRow,
  rollupBy,
  useGlobalProductSales,
  type GlobalSkuRow,
} from '@/composables/useIntel'
import { useDataFreshness } from '@/composables/useDataFreshness'
import DataGrid from '@/components/DataGrid.vue'
import AppCard from '@/components/ui/AppCard.vue'
import AsyncState from '@/components/ui/AsyncState.vue'
import StatTile from '@/components/ui/StatTile.vue'
import ExportMenu from '@/components/ui/ExportMenu.vue'
import type { ExportColumn } from '@/lib/xlsx'
import { exportTimestamp } from '@/lib/download'
import { count, share, shortDate } from '@/lib/format'

/**
 * Global intel — company-wide best sellers, top chamberings, family mix.
 * Aggregates only, by design and by construction: the definer RPC (033)
 * returns part-grain sums plus an account COUNT and nothing account-shaped.
 * Units and mix proportions only — no dollars. Reps may see what sells
 * company-wide, never company-level revenue.
 */
/* The window, search and toggles live in the address bar (useQueryState),
   so Back and a pasted link show the same list. Defaults stay out of it.
   gunsOnly: reps sell guns; component SKUs (OEM barrels etc.) dominate raw
   units and drown the mix, so the page defaults to firearms only; the toggle
   is the escape hatch for anyone who does want the whole catalog.
   excludeSmus: SMUs (dealer-exclusive runs) reach so few dealers they're
   noise on a best-sellers list; default them out. Grid-only — the mix cards
   and tiles keep every sale, and the toggle shows the full list on demand. */
const ui = useQueryState({
  months: qp.int('months', [3, 6, 12], 12),
  q: qp.text('q', { debounce: 300 }),
  guns: qp.bool('guns', true),
  hidesmu: qp.bool('hidesmu', true),
})
const { months, q: search, guns: gunsOnly, hidesmu: excludeSmus } = toRefs(ui)
const query = useGlobalProductSales(months)
const allRows = computed(() => query.data.value ?? [])
const rows = computed(() =>
  gunsOnly.value ? allRows.value.filter(isGunRow) : allRows.value,
)
const bestSellerRows = computed(() =>
  excludeSmus.value ? rows.value.filter(isBroadlyStocked) : rows.value,
)

const chamberings = computed(() => rollupBy(rows.value, 'chambering').slice(0, 10))
const families = computed(() => rollupBy(rows.value, 'product_family').slice(0, 10))

const totals = computed(() => ({
  qty: rows.value.reduce((a, r) => a + r.qty, 0),
  skus: rows.value.length,
}))

/** A row's (or rollup's) share of all units in the window. */
function unitShare(qty: number): number | null {
  return totals.value.qty > 0 ? qty / totals.value.qty : null
}

const columns: ColumnDef<GlobalSkuRow, any>[] = [
  { id: 'part_id', header: 'SKU', accessorKey: 'part_id' },
  { id: 'part_description', header: 'Description', accessorKey: 'part_description' },
  { id: 'product_family', header: 'Family', accessorKey: 'product_family' },
  { id: 'chambering', header: 'Chambering', accessorKey: 'chambering' },
  { id: 'qty', header: 'Units', accessorKey: 'qty' },
  // Share of units — sorts identically to qty, so reuse it as the accessor.
  { id: 'mix', header: 'Mix', accessorKey: 'qty' },
  { id: 'account_count', header: 'Dealers', accessorKey: 'account_count' },
]

const visible = ref<GlobalSkuRow[]>([])
/** The grid's search box, in words (DataGrid filtersChange). */
const gridFilters = ref<string[]>([])
/* A window with no sales unmounts the grid, and `visible` keeps the last
   window's rows: nothing on screen then, so nothing to download. */
const exportRows = computed(() => (rows.value.length ? visible.value : []))
const exportColumns: ExportColumn<GlobalSkuRow>[] = [
  { key: 'part_id', header: 'SKU', type: 'text' },
  { key: 'part_description', header: 'Description' },
  // "Product line", the name the other tabs' files and Tableau's Family use.
  { key: 'product_code', header: 'Product line', type: 'text' },
  { key: 'product_family', header: 'Family' },
  { key: 'chambering', header: 'Chambering' },
  { key: 'barrel_length', header: 'Barrel', type: 'text' },
  { key: 'qty', header: 'Units', type: 'number' },
  // unitShare() is already a 0–1 fraction, which is what 'percent' wants.
  {
    key: 'unit_share',
    header: 'Mix (share of units)',
    type: 'percent',
    format: (r) => unitShare(r.qty),
  },
  { key: 'account_count', header: 'Dealers', type: 'integer' },
]

/* What the downloaded sheet says about itself: the window, the toggles,
   and what "Mix" is a share of. */
const { loadedAt, dataThrough } = useDataFreshness()
const exportTitle = computed(() => `Company best sellers — last ${months.value} months`)
const exportFilenamePrefix = computed(() => `global-best-sellers-${months.value}m`)
const exportDescription = computed(
  () =>
    'Company-wide units invoiced by SKU, every territory aggregated — no dollars, no ' +
    `account detail. Mix is each SKU's share of all ${gunsOnly.value ? 'gun ' : ''}units ` +
    'invoiced in the window, including SKUs the dealer filter or search hides.',
)
const exportDetails = computed(() => [
  dataThrough.value && `Invoiced through ${shortDate(dataThrough.value)}`,
  loadedAt.value && `Data loaded ${exportTimestamp(new Date(loadedAt.value))}`,
  `Window: last ${months.value} months`,
  gunsOnly.value ? 'Guns only (parts and accessories hidden)' : 'Guns, parts and accessories',
  excludeSmus.value
    ? `${BEST_SELLER_MIN_DEALERS}+ dealers only (SMUs and dealer exclusives hidden)`
    : `Includes SKUs bought by fewer than ${BEST_SELLER_MIN_DEALERS} dealers`,
  ...gridFilters.value,
])
</script>

<template>
  <div class="space-y-4">
    <div class="flex flex-wrap items-center gap-2">
      <p class="text-muted text-sm">
        Company-wide units and mix — every territory, aggregated. No dollars,
        no account detail.
      </p>
      <label class="tap-target ml-auto flex items-center gap-2">
        <input
          v-model="gunsOnly"
          type="checkbox"
          class="size-5 shrink-0 rounded border-line-2"
        />
        <span class="text-ink-2 text-sm font-medium">Guns only</span>
      </label>
      <label>
        <span class="sr-only">Window</span>
        <select v-model.number="months" class="field">
          <option :value="3">Last 3 months</option>
          <option :value="6">Last 6 months</option>
          <option :value="12">Last 12 months</option>
        </select>
      </label>
    </div>

    <AsyncState
      :loading="query.isPending.value"
      :error="query.error.value"
      :has-data="query.data.value !== undefined"
      :updated-at="query.dataUpdatedAt.value"
      :empty="!query.isPending.value && rows.length === 0"
      empty-title="Nothing sold in this window"
      :rows="4"
      @retry="query.refetch()"
    >
      <div class="border-line bg-line grid grid-cols-2 gap-px border">
        <StatTile
          label="Company units"
          :value="count(totals.qty)"
          :sub="`last ${months} months`"
        />
        <StatTile label="SKUs sold" :value="count(totals.skus)" />
      </div>

      <div class="mt-4 grid gap-4 lg:grid-cols-2">
        <AppCard title="Top chamberings" :padded="false">
          <ul class="divide-line divide-y">
            <li
              v-for="c in chamberings"
              :key="c.label"
              class="flex items-center justify-between gap-3 px-4 py-2.5"
            >
              <span class="text-ink min-w-0 truncate text-[15px] font-semibold">
                {{ c.label }}
              </span>
              <span class="text-ink-2 shrink-0 text-sm tabular-nums">
                {{ count(c.qty) }} units · {{ share(unitShare(c.qty)) }} of mix
              </span>
            </li>
          </ul>
        </AppCard>
        <AppCard title="Top families" :padded="false">
          <ul class="divide-line divide-y">
            <li
              v-for="f in families"
              :key="f.label"
              class="flex items-center justify-between gap-3 px-4 py-2.5"
            >
              <span class="text-ink min-w-0 truncate text-[15px] font-semibold">
                {{ f.label }}
              </span>
              <span class="text-ink-2 shrink-0 text-sm tabular-nums">
                {{ count(f.qty) }} units · {{ share(unitShare(f.qty)) }} of mix
              </span>
            </li>
          </ul>
        </AppCard>
      </div>

      <AppCard :padded="false" class="mt-4">
        <template #header>
          <h2 class="u-label text-ink min-w-0 truncate">Best sellers</h2>
          <div class="flex flex-wrap items-center justify-end gap-2">
            <label
              class="tap-target flex items-center gap-2"
              :title="`Hide SKUs bought by fewer than ${BEST_SELLER_MIN_DEALERS} dealers (SMUs / dealer exclusives)`"
            >
              <input
                v-model="excludeSmus"
                type="checkbox"
                class="size-5 shrink-0 rounded border-line-2"
              />
              <span class="text-ink-2 text-sm font-medium">
                {{ BEST_SELLER_MIN_DEALERS }}+ dealers
              </span>
            </label>
            <ExportMenu
              :rows="exportRows"
              :columns="exportColumns"
              :title="exportTitle"
              :filename="exportFilenamePrefix"
              :description="exportDescription"
              :details="exportDetails"
              sheet-name="Best sellers"
              :disabled="query.isPlaceholderData.value"
            />
          </div>
        </template>
        <DataGrid
          :columns="columns"
          :data="bestSellerRows"
          :initial-sorting="[{ id: 'qty', desc: true }]"
          searchable
          search-placeholder="Filter by SKU, description, chambering…"
          v-model:global-filter="search"
          :get-row-id="(r: GlobalSkuRow) => r.part_key"
          class="p-3"
          @rows-change="visible = $event"
          @filters-change="gridFilters = $event"
        >
          <template #cell-qty="{ row }">
            <span class="tabular-nums">{{ count(row.qty) }}</span>
          </template>
          <template #cell-mix="{ row }">
            <span class="tabular-nums">{{ share(unitShare(row.qty)) }}</span>
          </template>
          <template #cell-account_count="{ row }">
            <span class="tabular-nums">{{ count(row.account_count) }}</span>
          </template>
          <template #card="{ row }">
            <div class="px-1">
              <p class="text-ink text-[15px] font-semibold">
                {{ row.part_id }} · {{ row.part_description }}
              </p>
              <p class="text-muted mt-0.5 text-xs">
                {{ row.product_family }} · {{ row.chambering }}
              </p>
              <p class="text-ink-2 mt-1 text-sm tabular-nums">
                {{ count(row.qty) }} units · {{ share(unitShare(row.qty)) }} of mix ·
                {{ count(row.account_count) }} dealers
              </p>
            </div>
          </template>
        </DataGrid>
      </AppCard>
    </AsyncState>
  </div>
</template>
