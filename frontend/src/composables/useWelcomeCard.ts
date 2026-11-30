import { computed, ref, watch } from 'vue'
import { useSessionStore } from '@/stores/session'
import { welcomeVisible } from '@/lib/welcome'

/**
 * The Overview's "New to the portal?" card (rules: lib/welcome.ts). Per user,
 * per device, in localStorage — a scratch note like My plan, not a record
 * anyone reads. Reps only (role 'rep', principals included), never while an
 * admin is viewing as someone: that is support work, not a first visit.
 */
const PREFIX = 'rep-portal:welcome:'

interface WelcomeState {
  firstSeenAt: number | null
  dismissed: boolean
}

function read(userId: string): WelcomeState {
  try {
    const raw = localStorage.getItem(PREFIX + userId)
    const parsed = raw ? (JSON.parse(raw) as Partial<WelcomeState>) : {}
    return {
      firstSeenAt: typeof parsed.firstSeenAt === 'number' ? parsed.firstSeenAt : null,
      dismissed: parsed.dismissed === true,
    }
  } catch {
    return { firstSeenAt: null, dismissed: false }
  }
}

function write(userId: string, state: WelcomeState) {
  try {
    localStorage.setItem(PREFIX + userId, JSON.stringify(state))
  } catch {
    /* private mode: the in-memory copy still works for this page load */
  }
}

export function useWelcomeCard() {
  const session = useSessionStore()
  const userId = computed(() => session.user?.id ?? '')
  const state = ref<WelcomeState>({ firstSeenAt: null, dismissed: false })
  watch(userId, (id) => (state.value = id ? read(id) : { firstSeenAt: null, dismissed: false }), {
    immediate: true,
  })

  const visible = computed(
    () =>
      !!userId.value &&
      session.role === 'rep' &&
      !session.isViewingAs &&
      welcomeVisible({
        createdAt: session.user?.created_at,
        firstSeenAt: state.value.firstSeenAt,
        dismissed: state.value.dismissed,
        now: Date.now(),
      }),
  )

  // Start this device's two weeks the first time the card actually shows.
  watch(
    visible,
    (shown) => {
      if (shown && state.value.firstSeenAt == null && userId.value) {
        state.value = { ...state.value, firstSeenAt: Date.now() }
        write(userId.value, state.value)
      }
    },
    { immediate: true },
  )

  function dismiss() {
    if (!userId.value) return
    state.value = { ...state.value, dismissed: true }
    write(userId.value, state.value)
  }

  return { visible, dismiss }
}
