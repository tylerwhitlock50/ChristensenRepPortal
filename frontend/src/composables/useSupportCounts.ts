import { computed } from 'vue'
import { useQuery } from '@tanstack/vue-query'
import type { SupabaseClient } from '@supabase/supabase-js'
import { supabase } from '@/lib/supabase'
import { useSessionStore } from '@/stores/session'

/**
 * The two counts behind the nav badges: questions waiting for an admin (the
 * Admin tab) and answers waiting for a rep (the "?" and the account menu).
 *
 * Their own module, not useSupport.ts, because AppShell reads them on every
 * page: importing useSupport there put the whole Help & support module —
 * articles, threads, mutations — in the entry chunk (scripts/check-bundle.mjs).
 * Keys stay under 'support' (useSupport's supportKeys root), so every support
 * mutation's invalidation refreshes them.
 */
const db = supabase as unknown as SupabaseClient

/**
 * Admin: how many questions are waiting — the badge on the Admin nav item.
 * Gated on isAdmin so a rep's shell never issues it (the policy would return
 * only their own rows, but the request is still wasted).
 */
export function useOpenSupportCount() {
  const session = useSessionStore()
  return useQuery({
    queryKey: ['support', 'open-count'] as const,
    enabled: computed(() => session.isSignedIn && session.isAdmin),
    queryFn: async (): Promise<number> => {
      const { count, error } = await db
        .from('support_requests')
        .select('id', { count: 'exact', head: true })
        .eq('status', 'open')
      if (error) throw error
      return count ?? 0
    },
    staleTime: 60_000,
    refetchInterval: 5 * 60_000,
  })
}

/**
 * Rep: how many of my questions have an answer waiting — the number on the
 * header's "?" and beside Help & support in the account menu. Answers only
 * ever showed on /help, so a rep who asked and moved on never saw them.
 *
 * A request stays 'answered' until the rep replies or marks it solved (the
 * support_messages trigger), so no read-tracking is needed. The key sits
 * under 'support' (useSupport's supportKeys root), so every support mutation
 * refreshes it.
 */
export function useMyAnsweredCount() {
  const session = useSessionStore()
  const userId = computed(() => session.user?.id ?? '')
  return useQuery({
    queryKey: computed(() => ['support', 'answered-count', userId.value] as const),
    enabled: computed(() => session.isSignedIn && !!userId.value),
    queryFn: async (): Promise<number> => {
      const { count, error } = await db
        .from('support_requests')
        .select('id', { count: 'exact', head: true })
        .eq('user_id', userId.value)
        .eq('status', 'answered')
      if (error) throw error
      return count ?? 0
    },
    staleTime: 60_000,
    refetchInterval: 5 * 60_000,
  })
}
