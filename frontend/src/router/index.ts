import {
  createRouter,
  createWebHistory,
  START_LOCATION,
  type RouteLocationNormalized,
} from 'vue-router'
import { until } from '@vueuse/core'
import { useSessionStore } from '@/stores/session'
import {
  ensureSettings,
  isFeatureEnabled,
  type FeatureKey,
} from '@/composables/useAppSettings'
import { ensureOnMcpOrderList } from '@/composables/useMcpOrderUsers'
import { isMcpOrdersUserAllowed, ordersSectionOpen } from '@/lib/ordersGate'
import { landedOnQueueThisTab, rememberQueueLanding } from '@/lib/queueLanding'
import { safeRedirect } from '@/lib/legalStatus'

declare module 'vue-router' {
  interface RouteMeta {
    /** Reachable without a session. Everything else requires one. */
    public?: boolean
    /**
     * Needs a session like any other page, but renders without the app's
     * navigation: a single-purpose screen someone lands on from outside the
     * portal (the OAuth consent screen).
     */
    bare?: boolean
    adminOnly?: boolean
    /** Rep-group principals only; an admin is sent to /admin/agencies. */
    principalOnly?: boolean
    /**
     * Route exists only while this app_settings flag is enabled; disabled
     * flags redirect to the Overview. Lets hidden capture features (Today,
     * Tasks) come back with a toggle instead of a deploy.
     */
    feature?: FeatureKey
    /**
     * Route exists while ANY of these flags is enabled. /orders uses it: the
     * draft review + submit screens serve hand entry (feature.orders) and
     * Claude-drafted orders (feature.mcp_orders) alike. A child's own
     * `feature` still applies on top (vue-router merges parent + child meta).
     */
    featureAny?: FeatureKey[]
    /**
     * A rep's own working page that the read-only role (inside sales,
     * session.isReadOnlyRole) can do nothing on: Today's recommendations and
     * the Tasks list. Not in their nav; a bookmark or typed URL lands on the
     * Overview instead of a page of buttons the database refuses.
     */
    notForReadOnlyRole?: boolean
    /** Not a page view in Admin › Usage (the agreement screen). */
    untracked?: boolean
    title?: string
  }
}

const router = createRouter({
  history: createWebHistory(import.meta.env.BASE_URL),
  scrollBehavior: (_to, _from, saved) => saved ?? { top: 0 },
  routes: [
    {
      path: '/login',
      name: 'login',
      component: () => import('@/pages/LoginView.vue'),
      meta: { public: true, title: 'Sign in' },
    },
    {
      // Public: the rep arriving here is by definition signed out, and the
      // recovery link in the email is the only credential they have.
      path: '/reset-password',
      name: 'reset-password',
      component: () => import('@/pages/ResetPasswordView.vue'),
      meta: { public: true, title: 'Set a new password' },
    },
    {
      // The Terms of Use and the Privacy Policy, readable by anyone at any
      // time: linked from the sign-in screen, the agreement screen and the
      // account menu (lib/legal.ts, 20261124090000).
      path: '/terms',
      name: 'terms',
      component: () => import('@/pages/LegalDocumentView.vue'),
      props: { docKey: 'terms' },
      meta: { public: true, title: 'Terms of Use' },
    },
    {
      path: '/privacy',
      name: 'privacy',
      component: () => import('@/pages/LegalDocumentView.vue'),
      props: { docKey: 'privacy' },
      meta: { public: true, title: 'Privacy Policy' },
    },
    {
      // The click-wrap. Signed in, no navigation: until the person agrees to
      // the current Terms of Use and Privacy Policy, the guard below sends
      // every other signed-in page here, carrying the page they asked for.
      path: '/agreements',
      name: 'agreements',
      component: () => import('@/pages/AgreementsView.vue'),
      meta: { title: 'Terms & Privacy', bare: true, untracked: true },
    },
    {
      // The morning briefing IS the app's front door (data-first restructure):
      // territory health, the AI sales brief, movers, worth-investigating.
      path: '/',
      name: 'overview',
      component: () => import('@/pages/OverviewView.vue'),
      meta: { title: 'Overview' },
    },
    {
      // A principal's agency at a glance: how each rep is tracking, who is
      // using the portal, the big orders. Admins reach the same page under
      // /admin/agencies with an agency picker.
      path: '/agency',
      name: 'agency',
      component: () => import('@/pages/AgencyView.vue'),
      meta: { title: 'Agency', principalOnly: true },
    },
    {
      // The old landing page, kept intact behind the recommendations flag.
      path: '/today',
      name: 'today',
      component: () => import('@/pages/TodayView.vue'),
      meta: { title: 'Today', feature: 'feature.recommendations', notForReadOnlyRole: true },
    },
    {
      path: '/tasks',
      name: 'tasks',
      component: () => import('@/pages/TasksView.vue'),
      meta: { title: 'Tasks', feature: 'feature.tasks', notForReadOnlyRole: true },
    },
    {
      // "Where's my order?" — searchable by the dealer's PO, our order
      // number, or a tracking number, across the whole book.
      path: '/lookup',
      name: 'lookup',
      component: () => import('@/pages/LookupView.vue'),
      meta: { title: 'Find an order' },
    },
    {
      path: '/accounts',
      name: 'accounts',
      component: () => import('@/pages/AccountsView.vue'),
      meta: { title: 'Accounts' },
    },
    {
      path: '/accounts/:customerKey',
      name: 'account',
      component: () => import('@/pages/AccountView.vue'),
      props: true,
      meta: { title: 'Account' },
    },
    {
      path: '/intel',
      component: () => import('@/pages/intel/SalesIntelLayout.vue'),
      // In stock is the most-used page in the portal (Admin › Usage, Nov
      // 2026), so the Intel tab lands there, and it is the first tab.
      redirect: { name: 'intel-ats' },
      children: [
        {
          path: 'sku-sales',
          name: 'intel-sku',
          component: () => import('@/pages/intel/SkuSalesIntel.vue'),
          meta: { title: 'SKU Sales' },
        },
        {
          // "Backlog" was its own tab: the open order lines added up by SKU.
          // It is now the By SKU cut of Open orders; old links and
          // bookmarks land there.
          path: 'backlog',
          redirect: { name: 'intel-open-orders', query: { view: 'sku' } },
        },
        {
          // Every open order line in the book (G03) — the Tableau open-order
          // list, by account and order, or added up by SKU (?view=sku).
          path: 'open-orders',
          name: 'intel-open-orders',
          component: () => import('@/pages/intel/OpenOrdersIntel.vue'),
          meta: { title: 'Open orders' },
        },
        {
          // Every packlist line in the book for a date range (G04).
          path: 'shipments',
          name: 'intel-shipments',
          component: () => import('@/pages/intel/ShipmentsIntel.vue'),
          meta: { title: 'Shipments' },
        },
        {
          path: 'ats',
          name: 'intel-ats',
          component: () => import('@/pages/intel/AtsIntel.vue'),
          meta: { title: 'In stock' },
        },
        {
          path: 'global',
          name: 'intel-global',
          component: () => import('@/pages/intel/GlobalIntel.vue'),
          meta: { title: 'Global' },
        },
        {
          // Always on — a read-only reference surface like the rest of
          // Intel, deliberately NOT behind feature.orders.
          path: 'price-lists',
          name: 'intel-price-lists',
          component: () => import('@/pages/intel/PriceListsView.vue'),
          meta: { title: 'Price Lists' },
        },
      ],
    },
    {
      path: '/orders',
      component: () => import('@/pages/orders/OrdersLayout.vue'),
      // The list, detail, queue and draft editor serve both hand entry and
      // Claude-drafted orders, so either flag opens the section. Writing a new
      // order by hand (orders-new) still needs feature.orders, below.
      meta: { featureAny: ['feature.orders', 'feature.mcp_orders'] },
      children: [
        {
          path: '',
          name: 'orders',
          component: () => import('@/pages/orders/OrderListView.vue'),
          meta: { title: 'My Orders' },
        },
        {
          path: 'new',
          name: 'orders-new',
          component: () => import('@/pages/orders/OrderWriterView.vue'),
          meta: { title: 'New Order', feature: 'feature.orders' },
        },
        {
          path: 'queue',
          name: 'orders-queue',
          component: () => import('@/pages/orders/OrderQueueView.vue'),
          meta: { title: 'Entry Queue' },
        },
        {
          path: ':id(\\d+)',
          name: 'order-detail',
          component: () => import('@/pages/orders/OrderDetailView.vue'),
          props: true,
          meta: { title: 'Order' },
        },
        {
          path: ':id(\\d+)/edit',
          name: 'order-edit',
          component: () => import('@/pages/orders/OrderWriterView.vue'),
          props: true,
          meta: { title: 'Edit Order' },
        },
      ],
    },
    {
      // Help & support: the guides, the question box, and the rep's own
      // threads. Reached from the "?" in the header on every screen.
      path: '/help',
      name: 'help',
      component: () => import('@/pages/HelpView.vue'),
      meta: { title: 'Help' },
    },
    {
      // Reached from the account menu, not the nav bar: a rep sets this up
      // once and never comes back, so it does not earn a tab.
      path: '/connect',
      name: 'connect',
      component: () => import('@/pages/ConnectView.vue'),
      meta: { title: 'Connect Claude' },
    },
    {
      // Where Supabase Auth sends someone who is connecting Claude or ChatGPT
      // with OAuth (Dashboard → Authentication → OAuth Server → authorization
      // path; the two must match). Signed-in only: the guard below takes a
      // signed-out visitor through /login and back here with the query
      // intact, which is the whole "preserve authorization_id" step of the
      // flow.
      path: '/oauth/consent',
      name: 'oauth-consent',
      component: () => import('@/pages/OAuthConsentView.vue'),
      meta: { title: 'Connect an app', bare: true },
    },
    {
      // Also from the account menu. The signed-out half of this (the link in
      // the reset email) lives at /reset-password above.
      path: '/change-password',
      name: 'change-password',
      component: () => import('@/pages/ChangePasswordView.vue'),
      meta: { title: 'Change password' },
    },
    {
      path: '/admin',
      component: () => import('@/pages/admin/AdminLayout.vue'),
      // adminOnly on the parent covers every child — vue-router merges parent
      // meta into to.meta, so the guard below keeps working unchanged.
      meta: { adminOnly: true },
      redirect: { name: 'admin-execution' },
      children: [
        {
          path: 'execution',
          name: 'admin-execution',
          component: () => import('@/pages/admin/AdminExecutionView.vue'),
          meta: { title: 'Execution' },
        },
        {
          path: 'goals',
          name: 'admin-goals',
          component: () => import('@/pages/admin/AdminGoalsView.vue'),
          meta: { title: 'Goals' },
        },
        {
          path: 'reports',
          name: 'admin-reports',
          component: () => import('@/pages/admin/AdminReportsView.vue'),
          meta: { title: 'Reports' },
        },
        {
          // The principal's Agency page, for any agency (?vendor=).
          path: 'agencies',
          name: 'admin-agencies',
          component: () => import('@/pages/AgencyView.vue'),
          meta: { title: 'Agencies' },
        },
        {
          path: 'users',
          name: 'admin-users',
          component: () => import('@/pages/admin/AdminUsersView.vue'),
          meta: { title: 'Users' },
        },
        {
          path: 'missions',
          name: 'admin-missions',
          component: () => import('@/pages/admin/AdminMissionsView.vue'),
          meta: { title: 'Missions', feature: 'feature.recommendations' },
        },
        {
          path: 'price-lists',
          name: 'admin-price-lists',
          component: () => import('@/pages/admin/AdminPriceListsView.vue'),
          meta: { title: 'Price Lists' },
        },
        {
          path: 'activity',
          name: 'admin-activity',
          component: () => import('@/pages/admin/AdminActivityView.vue'),
          meta: { title: 'Activity' },
        },
        {
          // What the team looks at: page views by page, person and account.
          path: 'usage',
          name: 'admin-usage',
          component: () => import('@/pages/admin/AdminUsageView.vue'),
          meta: { title: 'Usage' },
        },
        {
          path: 'support',
          name: 'admin-support',
          component: () => import('@/pages/admin/AdminSupportView.vue'),
          meta: { title: 'Support' },
        },
        {
          path: 'settings',
          name: 'admin-settings',
          component: () => import('@/pages/admin/AdminSettingsView.vue'),
          meta: { title: 'Settings' },
        },
      ],
    },
    {
      path: '/:pathMatch(.*)*',
      name: 'not-found',
      component: () => import('@/pages/NotFoundView.vue'),
      meta: { public: true, title: 'Not found' },
    },
  ],
})

/**
 * True when the navigation is carrying a password-recovery credential.
 *
 * Supabase sends the rep wherever the project's auth settings say: the
 * `redirectTo` we asked for when it is on the allow-list, otherwise the Site
 * URL, which is the root of this app. The recovery credential rides along
 * either way, so the rep must reach /reset-password with it no matter where
 * the email dropped them. Recovery is the only email-link flow this app has
 * (admin-create-user sets credentials directly, with no invite), so any auth
 * credential or auth error in the URL can only be a reset.
 *
 * Four shapes, because which arrives depends on the email template and the
 * flow type rather than on anything in this repo:
 *
 *   token hash  ?token_hash=…&type=recovery        (templates/recovery.html)
 *   PKCE        ?code=<uuid>
 *   implicit    #access_token=…&type=recovery
 *   failure     #error=access_denied&error_code=otp_expired&…
 *
 * The failure shape is what a rep sees when a mail scanner opened the link
 * first and consumed the one-time token; without this it bounced through
 * /login with the error silently dropped.
 */
function carriesRecoveryCredential(to: RouteLocationNormalized): boolean {
  const q = to.query
  if (typeof q.token_hash === 'string' && q.type === 'recovery') return true
  if (typeof q.code === 'string') return true
  const h = new URLSearchParams(to.hash.replace(/^#/, ''))
  if (h.get('type') === 'recovery' && h.has('access_token')) return true
  if (h.has('error_code') || h.has('error')) return true
  return false
}

/**
 * The flag list for a guard, but never a navigation that hangs on it: with
 * no signal (or the offline open, where queries wait for the network) the
 * read can sit unanswered, and a tap that never goes anywhere reads as a
 * broken app. Past this, the guard fails closed exactly as it does on an
 * error. Normally this is a cache hit and costs nothing.
 */
const SETTINGS_WAIT_MS = 8_000
function settingsForGuard() {
  return Promise.race([
    ensureSettings(),
    new Promise<never>((_, reject) =>
      setTimeout(() => reject(new Error('Feature flags did not load')), SETTINGS_WAIT_MS),
    ),
  ])
}

/**
 * A featureAny key is open when its flag is on, except Claude order drafting,
 * which opens the Orders section only to a user it is for (a row in
 * public.mcp_order_users, or inside sales, who work the queue either way).
 * Hand entry (feature.orders) is open to everyone it is on for. The own-row
 * read is skipped when the flag is off and fails closed on error
 * (ensureOnMcpOrderList). Inside sales can be on the allow-list like anyone
 * else (20261113090000), so the row is read for them too: it is the same
 * cached read useMcpOrders() makes, and what the Connect page words itself by.
 */
async function featureOpen(
  settings: Awaited<ReturnType<typeof ensureSettings>>,
  key: FeatureKey,
): Promise<boolean> {
  if (key !== 'feature.mcp_orders') return isFeatureEnabled(settings, key)
  const session = useSessionStore()
  const mcpOrdersOn = isFeatureEnabled(settings, 'feature.mcp_orders')
  const userId = session.user?.id ?? null
  const onList = mcpOrdersOn ? await ensureOnMcpOrderList(userId) : false
  return ordersSectionOpen({
    ordersOn: false,
    mcpOrdersOn,
    mcpUserAllowed: isMcpOrdersUserAllowed(onList, userId),
    isOrderEntry: session.isOrderEntry,
  })
}

router.beforeEach(async (to, from) => {
  if (to.name !== 'reset-password' && carriesRecoveryCredential(to)) {
    return {
      name: 'reset-password',
      query: to.query,
      hash: to.hash,
      replace: true,
    }
  }

  const session = useSessionStore()

  // main.ts awaits init() before mounting, but a deep link that arrives during
  // a token refresh can still reach the guard first.
  if (!session.ready) await until(() => session.ready).toBe(true)

  if (to.meta.public) {
    // Don't strand a signed-in user on the login screen.
    if (to.name === 'login' && session.isSignedIn) return { name: 'overview' }
    return true
  }

  if (!session.isSignedIn) {
    return { name: 'login', query: { redirect: to.fullPath } }
  }

  // Nobody uses the portal without agreeing to the current Terms of Use and
  // Privacy Policy: admins, principals and inside sales too, and before any
  // of the role and feature checks below, so the page they asked for rides
  // along and those checks still apply once they have agreed. A screen that
  // is already open when the status changes is moved by useLegalGate().
  if (to.name === 'agreements') {
    return session.legalAccepted ? safeRedirect(to.query.redirect) : true
  }
  if (!session.legalAccepted) {
    return { name: 'agreements', query: { redirect: to.fullPath } }
  }

  if (to.meta.adminOnly && !session.isAdmin) {
    return { name: 'overview' }
  }

  // An admin has every agency, so their copy of this page lives in the
  // admin section, where the agency is picked.
  if (to.meta.principalOnly && !session.isPrincipal) {
    return session.isAdmin ? { name: 'admin-agencies' } : { name: 'overview' }
  }

  if (to.meta.notForReadOnlyRole && session.isReadOnlyRole) {
    return { name: 'overview' }
  }

  // Inside sales (order_entry) reads every account (20261113090000), so the
  // Overview is a real page for them and must stay reachable from the nav.
  // Their day still starts in the entry queue, so ARRIVING at the root lands
  // there: the app's first navigation (a cold open) or the one out of the
  // sign-in screen. Once per tab (lib/queueLanding.ts): after that a reload,
  // a restored tab or a sign-in after an expiry on the Overview stays on the
  // Overview, and any in-app navigation to it (its tab, the wordmark) always
  // did. Signing out clears the flag, so the next sign-in in this tab lands
  // on the queue again. Redirect only when the Orders section is open to
  // them: otherwise the queue route would bounce straight back here and loop.
  // Out of the agreement screen counts too: it sits between the sign-in and
  // the first page.
  const arriving =
    from === START_LOCATION || from.name === 'login' || from.name === 'agreements'
  if (to.name === 'overview' && session.isOrderEntry && arriving && !landedOnQueueThisTab()) {
    try {
      const settings = await settingsForGuard()
      // The same rule that opens the Orders section (featureAny below).
      if (
        (await featureOpen(settings, 'feature.orders')) ||
        (await featureOpen(settings, 'feature.mcp_orders'))
      ) {
        rememberQueueLanding()
        return { name: 'orders-queue' }
      }
    } catch {
      // Settings unreachable — fail closed onto the Overview like the
      // feature guard below does.
    }
  }

  if (to.meta.feature || to.meta.featureAny?.length) {
    // One round trip per session (ensureQueryData caches); a disabled feature
    // lands on the Overview rather than a dead page. If the settings table
    // itself is unreachable, fail closed to the Overview too.
    try {
      const settings = await settingsForGuard()
      const any = to.meta.featureAny ?? []
      let anyOpen = false
      for (const key of any) {
        if (await featureOpen(settings, key)) {
          anyOpen = true
          break
        }
      }
      if (any.length && !anyOpen) {
        return { name: 'overview' }
      }
      if (to.meta.feature && !isFeatureEnabled(settings, to.meta.feature)) {
        // Inside a section that is open (e.g. /orders/new with only Claude
        // drafting on), land on the section rather than leaving it.
        return to.name === 'orders-new' ? { name: 'orders' } : { name: 'overview' }
      }
    } catch {
      return { name: 'overview' }
    }
  }

  return true
})

router.afterEach((to) => {
  document.title = to.meta.title ? `${to.meta.title} · Rep Portal` : 'Rep Portal'
})

export default router
