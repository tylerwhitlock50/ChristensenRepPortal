/**
 * Screen state that lives in the address bar: filters, a search box, a
 * toggle. Pure — no router here, so it is unit-tested on its own; the
 * router wiring is composables/useQueryState.ts.
 *
 * Why the address bar: the pages are not kept alive (App.vue keys the
 * RouterView by view-as), so a rep who opens an order from a filtered list
 * and comes Back used to land on a list reset to its defaults. With the
 * state in the query, Back, forward, a reload and a pasted link all show
 * the same view.
 *
 * Rules:
 *   - A value equal to its default is left out of the URL, so a plain visit
 *     keeps a clean address.
 *   - A value that doesn't parse (an old bookmark, a hand-edited URL) reads
 *     as the default; it is never an error.
 *   - Every other key in the query is kept (Help's ?from, ?article, a page's
 *     own keys) — writes are patches, never whole queries.
 */
import { reactive, watch, type WatchStopHandle } from 'vue'

export type RawQueryValue = string | null | undefined | (string | null)[]
export type RawQuery = Record<string, RawQueryValue>
/** key → serialized value, or undefined to remove the key. */
export type QueryPatch = Record<string, string | undefined>

export interface QueryField<T> {
  key: string
  default: T
  /** undefined = not a value this field accepts (reads as the default). */
  parse(raw: string): T | undefined
  serialize(v: T): string
  /** Wait this long after the last change before writing (search boxes). */
  debounce?: number
}

const first = (v: RawQueryValue): string | undefined => {
  const x = Array.isArray(v) ? v[0] : v
  return typeof x === 'string' ? x : undefined
}

function isRealDate(s: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false
  const d = new Date(`${s}T00:00:00Z`)
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s
}

/** Field builders. Booleans are written 1 / 0. */
export const qp = {
  text(key: string, o: { debounce?: number; max?: number } = {}): QueryField<string> {
    const max = o.max ?? 200
    return {
      key,
      default: '',
      parse: (raw) => raw.slice(0, max),
      serialize: (v) => v.slice(0, max),
      debounce: o.debounce,
    }
  },
  bool(key: string, dflt: boolean): QueryField<boolean> {
    return {
      key,
      default: dflt,
      parse: (raw) => (raw === '1' ? true : raw === '0' ? false : undefined),
      serialize: (v) => (v ? '1' : '0'),
    }
  },
  enum<T extends string>(key: string, values: readonly T[], dflt: T): QueryField<T> {
    return {
      key,
      default: dflt,
      parse: (raw) => ((values as readonly string[]).includes(raw) ? (raw as T) : undefined),
      serialize: (v) => v,
    }
  },
  int(key: string, allowed: readonly number[], dflt: number): QueryField<number> {
    return {
      key,
      default: dflt,
      parse: (raw) => {
        if (!/^-?\d+$/.test(raw)) return undefined
        const n = Number(raw)
        return allowed.includes(n) ? n : undefined
      },
      serialize: (v) => String(v),
    }
  },
  /** A calendar day, YYYY-MM-DD; '' means none. 2026-02-30 is not a day. */
  date(key: string): QueryField<string> {
    return {
      key,
      default: '',
      parse: (raw) => (isRealDate(raw) ? raw : undefined),
      serialize: (v) => v,
    }
  },
}

/** The field's value in this query; missing or unreadable → its default. */
export function readField<T>(f: QueryField<T>, q: RawQuery): T {
  const raw = first(q[f.key])
  if (raw == null) return f.default
  const v = f.parse(raw)
  return v === undefined ? f.default : v
}

/** What to write for this value: undefined (drop the key) at the default. */
export function fieldPatch<T>(f: QueryField<T>, v: T): string | undefined {
  const s = f.serialize(v)
  return s === f.serialize(f.default) ? undefined : s
}

/** base with the patch applied; every key the patch doesn't name is kept. */
export function mergeQuery(base: RawQuery, patch: QueryPatch): RawQuery {
  const out: RawQuery = { ...base }
  for (const [k, v] of Object.entries(patch)) {
    if (v === undefined) delete out[k]
    else out[k] = v
  }
  return out
}

/** True when the two queries hold the same keys and values. */
export function sameQuery(a: RawQuery, b: RawQuery): boolean {
  const norm = (q: RawQuery) =>
    JSON.stringify(
      Object.keys(q)
        .filter((k) => q[k] !== undefined)
        .sort()
        .map((k) => [k, q[k]]),
    )
  return norm(a) === norm(b)
}

type AnyField = QueryField<any> // eslint-disable-line @typescript-eslint/no-explicit-any
export type QuerySchema = Record<string, AnyField>
export type QueryStateOf<S extends QuerySchema> = {
  [K in keyof S]: S[K] extends QueryField<infer T> ? T : never
}

export interface QueryStateDeps {
  /** The current route query (reactive: read inside a watch). */
  query: () => RawQuery
  /** The screen right now — the route without its query (lib/usage viewKey). */
  screen: () => string
  /** Hand a patch to the writer, for the screen it was made on. */
  write: (patch: QueryPatch, screen: string) => void
}

/**
 * A reactive object with one property per schema field, read from the query
 * at setup and written back on change. Assigning several properties at once
 * (Object.assign for "Reset filters") hands the writer several patches in the
 * same tick; the writer merges them into one navigation.
 *
 * When the query changes from outside — Back/forward on the same screen, a
 * header-search pick, a tab tap — the state follows, except for a field the
 * rep is still typing in (its debounce is pending) and except for the echo
 * of this object's own last write.
 */
export function createQueryState<S extends QuerySchema>(
  schema: S,
  deps: QueryStateDeps,
): { state: QueryStateOf<S>; dispose: () => void } {
  const screen = deps.screen()
  const initial = deps.query()
  const init: Record<string, unknown> = {}
  for (const name of Object.keys(schema)) init[name] = readField(schema[name], initial)
  const state = reactive(init) as QueryStateOf<S>
  const values = state as Record<string, unknown>

  const timers = new Map<string, ReturnType<typeof setTimeout>>()
  /** key → what this object last wrote for it (undefined = removed). */
  const lastSent = new Map<string, string | undefined>()
  let applying = false
  const stops: WatchStopHandle[] = []

  for (const name of Object.keys(schema)) {
    const f = schema[name]
    const send = () => {
      timers.delete(name)
      const patch = fieldPatch(f, values[name])
      lastSent.set(f.key, patch)
      deps.write({ [f.key]: patch }, screen)
    }
    stops.push(
      watch(
        () => values[name],
        () => {
          if (applying) return
          if (f.debounce) {
            const prev = timers.get(name)
            if (prev) clearTimeout(prev)
            timers.set(name, setTimeout(send, f.debounce))
          } else {
            send()
          }
        },
        { flush: 'sync' },
      ),
    )
  }

  stops.push(
    watch(deps.query, (q) => {
      if (deps.screen() !== screen) return
      applying = true
      try {
        for (const name of Object.keys(schema)) {
          const f = schema[name]
          if (timers.has(name)) continue
          const raw = first(q[f.key])
          const echo = lastSent.has(f.key) && lastSent.get(f.key) === raw
          lastSent.delete(f.key)
          if (echo) continue
          const next = readField(f, q)
          if (values[name] !== next) values[name] = next
        }
      } finally {
        applying = false
      }
    }),
  )

  return {
    state,
    dispose() {
      for (const stop of stops) stop()
      for (const h of timers.values()) clearTimeout(h)
      timers.clear()
    },
  }
}
