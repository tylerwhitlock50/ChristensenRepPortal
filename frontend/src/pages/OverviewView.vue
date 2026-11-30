<script lang="ts">
/**
 * Module scope on purpose — this block runs once per page load, while
 * `<script setup>` below re-runs on every mount. See the Sales Brief note
 * there for why the auto-generate guard has to outlive the component.
 *
 * Keyed by user id: on a shared truck iPad rep B signs in after rep A in
 * the same tab, and a single "done today" flag would hand B a stale brief
 * all day.
 */
const lastAutoBrief = new Map<string, string>()
</script>

<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { format, isBefore, startOfDay } from 'date-fns'
import { useSessionStore } from '@/stores/session'
import {
  largestMovers,
  territoryTotals,
  useTerritoryAccounts,
} from '@/composables/useOverview'
import { useAiBrief, useGenerateAiBrief } from '@/composables/useAiBrief'
import { useGoalRollup } from '@/composables/useAccountGoals'
import { deltaLabel } from '@/composables/useAccountMetrics'
import SalesBriefCard from '@/components/SalesBriefCard.vue'
import CallListCard from '@/components/CallListCard.vue'
import FreshnessStamp from '@/components/FreshnessStamp.vue'
import AppCard from '@/components/ui/AppCard.vue'
import AppButton from '@/components/ui/AppButton.vue'
import { useWelcomeCard } from '@/composables/useWelcomeCard'
import AsyncState from '@/components/ui/AsyncState.vue'
import StatTile from '@/components/ui/StatTile.vue'
import { money } from '@/lib/format'
import RecentActivityCard from '@/components/RecentActivityCard.vue'
import AgencyPulseCard from '@/components/AgencyPulseCard.vue'

/**
 * The morning briefing (data-first restructure). Top to bottom on a phone:
 * Metrics → who stands out today (the call list) → AI Interpretation →
 * Movers → Recent activity, each row a way into the account. A rep should
 * answer "how is my territory doing, who deserves a call, what changed" in
 * 20 seconds without leaving this page.
 *
 * The call list leads because it is the part a rep acts on from a parking
 * lot; it replaces the old six-row "Worth investigating" card, whose rules
 * (worthInvestigating) are now its fallback and its reason chips.
 */

const session = useSessionStore()
/* "New to the portal?" for a new rep's first two weeks (lib/welcome.ts). */
const welcome = useWelcomeCard()

const accountsQuery = useTerritoryAccounts()

const rows = computed(() => accountsQuery.data.value ?? [])
const totals = computed(() => territoryTotals(rows.value))
const movers = computed(() => largestMovers(rows.value))

/**
 * `largestMovers` returns up and down separately and the card used to
 * concatenate them into one list, leaving a sign and a colour as the only
 * thing telling a riser from a faller. "Who is up, who is down" is the
 * question the card exists to answer, so it gets two labelled groups.
 * Empty sides drop out rather than render a heading over nothing.
 */
const moverGroups = computed(() =>
  [
    { key: 'up', label: 'Up the most', rows: movers.value.up },
    { key: 'down', label: 'Down the most', rows: movers.value.down },
  ].filter((g) => g.rows.length > 0),
)

/* ---- Sales Brief --------------------------------------------------------
   Auto-generates ONCE A DAY when there is no brief or it predates today; the
   Edge Function's context hash makes a same-data regenerate a free cached
   return, so "every morning" costs one real generation per actual data
   change. Manual Regenerate stays available.

   The guard is module-scoped, and that is the point. As a ref inside setup it
   reset on every mount, so a rep bouncing Overview → Account → Overview fired
   a generation each time — and when generation came back insufficient_data or
   errored, the stored brief stayed stale, so it fired again on the next visit
   and the one after that, forever. Module scope makes it once per page load
   instead of once per navigation; a hard reload re-arming it is fine.
------------------------------------------------------------------------- */
const briefQuery = useAiBrief('territory.brief')
const generate = useGenerateAiBrief()
const briefNotice = ref('')
const briefError = ref('')

async function runBrief() {
  briefNotice.value = ''
  briefError.value = ''
  try {
    const result = await generate.mutateAsync({ action: 'territory.brief' })
    if (result.status === 'cached') {
      briefNotice.value = 'Nothing has changed since the last brief.'
    } else if (result.status === 'cooldown') {
      const mins = Math.max(1, Math.ceil((result.retry_after_seconds ?? 60) / 60))
      briefNotice.value = `Just refreshed. You can regenerate in about ${mins} min.`
    } else if (result.status === 'insufficient_data') {
      briefNotice.value =
        result.message ?? 'Not enough territory activity to brief yet.'
    }
  } catch (e) {
    // Same rule as AsyncState's hasData: a failed refresh over a brief that
    // is already on screen keeps it, with a quiet line instead of the alert.
    if (briefQuery.brief.value) {
      briefNotice.value = "Couldn't refresh the brief. Showing the last one."
    } else {
      briefError.value = (e as Error).message
    }
  }
}

watch(
  () => briefQuery.isSuccess.value,
  (ready) => {
    if (!ready) return
    // Generating caches a row, so it is a write. Viewing as a rep shows the
    // rep's existing brief and stops there.
    if (!session.canWrite) return
    const userId = session.user?.id
    if (!userId) return
    const today = format(new Date(), 'yyyy-MM-dd')
    if (lastAutoBrief.get(userId) === today) return
    const generatedAt = briefQuery.brief.value?.generated_at
    const staleBrief =
      !generatedAt || isBefore(new Date(generatedAt), startOfDay(new Date()))
    if (!staleBrief) return
    // Claimed before the await, not after: a generation that fails must not
    // re-fire on the next navigation. Regenerate is one tap away.
    lastAutoBrief.set(userId, today)
    void runBrief()
  },
  { immediate: true },
)

/* A principal's book is the agency's: every account its reps carry. Empty
   almost always means the agency on their profile is missing or wrong, not
   that the agency sells nothing — say so, rather than "check your rep
   assignment", which points at the wrong field. */
const emptyBody = computed(() =>
  session.isPrincipal
    ? `Your book is every account the ERP assigns to reps who bill through ${session.repGroupVendorId}, and none came back. If that seems wrong, ask your admin to check the rep group vendor on your profile.`
    : 'Your book is empty. If that seems wrong, ask your admin to check your rep assignment.',
)

/* ---- header -------------------------------------------------------------- */
const firstName = computed(() => session.displayName.split('@')[0].split(' ')[0])
const greeting = computed(() => {
  const h = new Date().getHours()
  if (h < 12) return 'Morning'
  if (h < 17) return 'Afternoon'
  return 'Evening'
})

/* ---- Goal tile ------------------------------------------------------------
   Driven by v_my_goal_rollup, like every other goal surface (BookGoalCard,
   the account page): the rep's own goal beats the ERP figure per account,
   and pace is seasonal rather than a straight line. The ERP sum over the
   territory rows is only the fallback for when the rollup has nothing —
   otherwise this tile and the Today page could disagree about the same
   book. */
const goalRollup = useGoalRollup()
const rollup = computed(() => {
  const r = goalRollup.data.value
  return r && r.accounts_with_goal > 0 ? r : null
})

const goalValue = computed(() => {
  if (rollup.value) return money(rollup.value.target_total)
  return totals.value.goal > 0 ? money(totals.value.goal) : '—'
})

const goalSub = computed(() => {
  const r = rollup.value
  if (r) {
    const attainment = Math.round(r.attainment_pct ?? 0)
    if (r.expected_pct == null) return `${attainment}% of goal`
    const points = attainment - Math.round(r.expected_pct)
    const pace =
      points === 0
        ? 'on pace'
        : points > 0
          ? `${points}% ahead of pace`
          : `${Math.abs(points)}% behind pace`
    return `${attainment}% of goal · ${pace}`
  }
  const t = totals.value
  if (t.goalPct == null) return undefined
  return `${Math.round(t.goalPct)}% of goal · ERP goals`
})
</script>

<template>
  <div class="space-y-5">
    <header>
      <p class="font-label text-muted text-xs font-semibold tracking-[0.16em] uppercase">
        {{ format(new Date(), 'EEEE, MMMM d') }}
      </p>
      <h1 class="u-display text-ink mt-1 text-3xl">
        {{ greeting }}, {{ firstName }}
      </h1>
      <FreshnessStamp class="mt-1" />
    </header>

    <!-- A new rep's first two weeks (lib/welcome.ts): where to start, and
         Getting started. No accent: accent means late here. -->
    <AppCard v-if="welcome.visible.value" title="New to the portal?">
      <p class="text-ink-2 text-[15px] leading-relaxed">
        Three places to start: <strong>Overview</strong> (this page) for how your territory
        is doing and who is worth a call; <strong>Intel › In stock</strong> for what you can
        sell today; <strong>Accounts</strong> for any dealer's full picture. The
        <strong>?</strong> at the top of every screen opens Help.
      </p>
      <div class="mt-3 flex flex-wrap gap-2">
        <RouterLink
          class="btn-secondary"
          :to="{ name: 'help', query: { article: 'getting-started', from: '/' } }"
        >
          Read Getting started
        </RouterLink>
        <AppButton variant="ghost" @click="welcome.dismiss()">Got it</AppButton>
      </div>
    </AppCard>

    <AsyncState
      :loading="accountsQuery.isPending.value"
      :error="accountsQuery.error.value"
      :has-data="accountsQuery.data.value !== undefined"
      :updated-at="accountsQuery.dataUpdatedAt.value"
      :empty="!accountsQuery.isPending.value && rows.length === 0"
      empty-title="No accounts yet"
      :empty-body="emptyBody"
      :rows="4"
      @retry="accountsQuery.refetch()"
    >
      <!-- 1 · Territory Health -->
      <section aria-label="Territory health">
        <div class="border-line bg-line grid grid-cols-2 gap-px border md:grid-cols-4">
          <StatTile
            label="Revenue YTD"
            :value="money(totals.revenueYtd)"
            :sub="`${deltaLabel(totals.deltaPct)} vs last year (${money(totals.revenuePriorYtd)})`"
          />
          <StatTile label="Goal" :value="goalValue" :sub="goalSub" />
          <!-- Two views of the same open orders: everything still owed, and
               the slice of it that is already late. -->
          <!-- The way into the line list behind the number (Sales Intel ›
               Open orders), the same tap-the-tile move as In stock's
               "Out of stock". -->
          <RouterLink
            :to="{ name: 'intel-open-orders' }"
            class="block h-full"
            title="See every open order line"
          >
            <StatTile
              class="hover:bg-canvas h-full transition-colors"
              label="Open Orders"
              :value="money(totals.openOrderValue)"
              sub="All still-owed order value"
            />
          </RouterLink>
          <StatTile
            label="Past promise"
            :value="money(totals.backlogAmount)"
            sub="Open order value past its promise date"
            :tone="totals.backlogAmount > 0 ? 'alert' : 'default'"
          />
        </div>
      </section>

      <!-- A principal runs reps as well as accounts: who is carrying the
           year, and who has gone quiet, before the call list. -->
      <AgencyPulseCard v-if="session.isPrincipal" class="mt-5" />

      <!-- 2 · Worth a call today, then 3 · the analyst's read and 4 · the
           movers. A phone stacks them in that order: the list a rep acts on
           first. From lg the list takes the left column and the brief and
           movers stack beside it. -->
      <div class="mt-5 grid gap-5 lg:grid-cols-2 lg:items-start">
        <CallListCard class="lg:row-span-2" />

        <SalesBriefCard
          :brief="briefQuery.brief.value"
          :generating="generate.isPending.value"
          :notice="briefNotice"
          :error="briefError"
          :read-only="!session.canWrite"
          @regenerate="runBrief"
        />

        <AppCard title="Largest movers" :padded="false">
          <div v-if="moverGroups.length === 0" class="p-4">
            <p class="text-muted text-[15px]">No year-over-year movement yet.</p>
          </div>
          <!-- template wrapper so v-else isn't sharing an element with v-for -->
          <template v-else>
            <section
              v-for="(group, i) in moverGroups"
              :key="group.key"
              :class="i > 0 ? 'border-line border-t' : ''"
            >
              <h3 class="u-label bg-canvas border-line border-b px-4 py-2">
                {{ group.label }}
              </h3>
              <ul class="divide-line divide-y">
                <li v-for="m in group.rows" :key="m.customer_key">
                  <RouterLink
                    :to="{ name: 'account', params: { customerKey: m.customer_key } }"
                    class="hover:bg-canvas flex items-center justify-between gap-3 px-4 py-3"
                  >
                    <span class="min-w-0">
                      <span class="text-ink block truncate text-[15px] font-semibold">
                        {{ m.customer_name || m.customer_key }}
                      </span>
                      <span class="text-muted block text-xs">
                        {{ money(m.revenue_ytd) }} YTD · was
                        {{ money(m.revenue_prior_ytd) }}
                      </span>
                    </span>
                    <!-- money(), not money().slice(1): the dollar sign came off
                         to save width, which left "+12,400" sitting in a column
                         of "$45,200" and reading like a unit-less count. -->
                    <span
                      class="shrink-0 text-[15px] font-bold tabular-nums"
                      :class="m.delta > 0 ? 'text-brand' : 'text-accent'"
                    >
                      {{ m.delta > 0 ? '+' : '−' }}{{ money(Math.abs(m.delta)) }}
                    </span>
                  </RouterLink>
                </li>
              </ul>
            </section>
          </template>
        </AppCard>
      </div>

      <!-- 5 · Recent activity: shipped, new orders, promise dates that moved -->
      <RecentActivityCard class="mt-5" />
    </AsyncState>
  </div>
</template>
