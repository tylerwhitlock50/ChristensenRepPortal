# mcp — the sales team's MCP endpoint

An [MCP](https://modelcontextprotocol.io) server over the rep portal, so a rep
can point Claude at their own sales data and ask questions in English.

```
https://<project-ref>.supabase.co/functions/v1/mcp
```

Read-only, apart from gated order **drafting** (see "Order drafting, gated"
below): twenty-one read tools, plus ten order tools that only a pilot user
on the order-drafting allow-list ever sees. No new access model: a credential
identifies a user, and that user's existing RLS decides everything they can
see.

People connect by **signing in** (OAuth, since `20261116120000`): one
connector address for the whole team, with nothing secret in it, and each
person approves Claude as themselves. The older `crp_` tokens still work.

---

## The one-paragraph version of the security design

The function resolves the incoming credential to a `user_id` with **one**
`service_role` call (`mcp_oauth_resolve` for an OAuth access token it has
verified, `mcp_token_resolve` for a `crp_` token; neither returns account
data), then mints a **five-minute `authenticated` JWT** for that user and does
every read through an ordinary supabase-js client carrying it. From that point it is
indistinguishable from the SPA — same anon key, same PostgREST, same policies,
same `my_customer_keys()`.

That is the whole point. The obvious alternative — read with `service_role` and
filter by the rep's book in TypeScript — would put a **second implementation of
the access rules** in a language with no RLS, which is exactly what the
`010_access_performance.sql` header and `_shared/supabase.ts` argue against. Not
one tool in `tools.ts` carries a customer-scoping predicate; `search_accounts`
selects from `v_account_list` unfiltered and gets precisely the caller's book,
because the view is `security_invoker`.

If you change one thing in this directory, do not make it that.

---

## Deploy

```bash
supabase functions deploy mcp --no-verify-jwt
supabase secrets set MCP_JWT_SECRET=<Settings → API → JWT Secret>
supabase secrets set PORTAL_URL=https://carms.app
```

`PORTAL_URL` is the portal's origin. Set it: draft previews, order status,
the order lists and both document tools add `portal_url` = this +
`/orders/<id>`, and the document flow's last resort ("give the user the portal
link, they drop the file on the order page", for a file the model cannot
send inline) is only a link the user can click when it is set. Without it the tools carry only `portal_path`.

`--no-verify-jwt` for the same reason as every other function here: the
gateway's check would reject an MCP token, which is not a Supabase JWT. The
function authenticates every request itself before reading anything, and an
unauthenticated request gets a `401` from our own code.

### MCP_JWT_SECRET

The project's HS256 JWT secret — the same key PostgREST already validates every
browser token against. It is **not** auto-injected like
`SUPABASE_SERVICE_ROLE_KEY`; set it explicitly. Without it the function returns
`500 missing_env` rather than failing halfway through a request.

**If this project has migrated to asymmetric JWT signing keys and revoked the
legacy secret**, HS256 tokens stop validating and this function stops working
in one specific way: auth succeeds, every read comes back `401` from PostgREST.
The fix is to sign with the current key instead — swap `mintUserJwt()` in
`_shared/mcpAuth.ts` for ES256/RS256 against the active private key. Nothing
else in the design changes; the signing algorithm is the only assumption.

### Optional

| Variable | Default | What it does |
|---|---|---|
| `MCP_DISABLED_TOOLS` | *(empty)* | Comma-separated tool names to turn off without a deploy. |
| `MCP_ALLOWED_ORIGIN` | `*` | CORS origin. Pin it if browser-based MCP clients are ever the only consumers. |
| `MCP_PUBLIC_URL` | *(from the request)* | The endpoint's public URL, as people type it into Claude. Only to pin it: by default it is the origin the request arrived on plus `/functions/v1/mcp`. |
| `MCP_AUTH_ISSUER` | `SUPABASE_URL` + `/auth/v1` | The Auth issuer: what the metadata document advertises and what every OAuth token's `iss` must equal. Set it for `supabase functions serve` (there `SUPABASE_URL` is a Docker-internal address) or behind a custom domain (Auth keeps issuing as the project domain). |

`MCP_DISABLED_TOOLS` exists mainly for `list_contacts`. `ai-account-summary`
deliberately keeps contact PII out of a model's context (see the PII note in
`../README.md`); a rep asking "who do I call at this dealer" is a different
question from bulk-feeding a prompt, so the tool ships enabled — but that
judgement should be reversible from the dashboard, not from a pull request.

---

## How a rep connects

### By signing in (OAuth)

The connector address is the bare endpoint, the same for everyone:

```
https://<project-ref>.supabase.co/functions/v1/mcp
```

**Claude (web, desktop, phone).** Add it as a custom connector. On a Team or
Enterprise plan an owner adds it once under the organization's connectors, and
each member then presses **Connect**. Claude sends the member to the portal's
consent screen (`/oauth/consent`); they sign in if needed, check it says
Claude, and approve. Each person is connected as themselves, so each sees
their own book.

**Claude Code.**

```bash
claude mcp add --transport http rep-portal https://<project-ref>.supabase.co/functions/v1/mcp
```

then `/mcp` inside Claude Code, pick `rep-portal`, sign in.

**ChatGPT.** Add the same address as a custom MCP connector with OAuth.
ChatGPT registers itself as a client, so dynamic client registration (step 3
below) should be on. The consent screen then reads "Access goes to ChatGPT ·
chatgpt.com". Which of its two callbacks ChatGPT uses is its own choice (the
stable one only when the authorization server sends `iss` in its replies,
RFC 9207); the consent screen accepts both and no other path on chatgpt.com.
What ChatGPT reads goes to OpenAI under that person's own ChatGPT account.

Connected apps are listed on **account menu → Connect Claude** (`/connect`),
with when each was last used and a **Disconnect** button. Disconnecting is
immediate (see "Revoking" below).

#### What happens, and who does what

```
Claude                       mcp function                Supabase Auth              portal
  │  POST (no credential)        │                            │                       │
  ├─────────────────────────────>│                            │                       │
  │  401  WWW-Authenticate: Bearer resource_metadata="…/mcp/oauth-protected-resource"
  │<─────────────────────────────┤                            │                       │
  │  GET …/mcp/oauth-protected-resource                       │                       │
  ├─────────────────────────────>│  {resource, authorization_servers:[…/auth/v1]}     │
  │  discovery, (registration), /oauth/authorize + PKCE       │                       │
  ├──────────────────────────────────────────────────────────>│  302 /oauth/consent?authorization_id=…
  │                              │                            ├──────────────────────>│
  │                              │                            │   sign in, Approve    │
  │  code → /oauth/token → access token (+ refresh token)     │<──────────────────────┤
  │<──────────────────────────────────────────────────────────┤                       │
  │  POST  Authorization: Bearer <access token>               │                       │
  ├─────────────────────────────>│ verify, mcp_oauth_resolve, mint 5-minute JWT, RLS  │
```

- **Supabase Auth is the authorization server.** It runs the flow, stores
  clients, consents and sessions, and issues and refreshes tokens. Nothing in
  this repo implements OAuth endpoints.
- **The portal hosts the consent screen** (`frontend/src/pages/OAuthConsentView.vue`).
  It decides by the redirect URI, not the app's name: with dynamic
  registration anyone can register an app called "Claude", but Auth only
  ever sends an approval to the exact redirect URI the app registered.
  Claude's callback (`https://claude.ai/api/mcp/auth_callback`), ChatGPT's
  two connector callbacks (`https://chatgpt.com/connector_platform_oauth_redirect`
  and `https://chatgpt.com/connector/oauth/<callback id>`) and loopback
  addresses (Claude Code, the MCP Inspector) can be approved; anything else
  is refused unless listed in the portal's `VITE_MCP_OAUTH_REDIRECTS`.
- **This function is the resource server.** It publishes where to sign in
  (RFC 9728 metadata, at `…/mcp/oauth-protected-resource` and the same under
  `/.well-known/`; the host root is not ours to serve, so the 401 names the
  document's real address) and checks the token it is handed
  (`_shared/oauthToken.ts`): signature against the project's published keys
  (ES256/RS256) or the legacy secret (HS256), issuer, expiry, and that it is
  a token issued **to an OAuth client** (`client_id` claim). A portal session
  JWT is refused. Then `mcp_oauth_resolve` checks the grant's session still
  exists and the profile is active.

#### One-time setup (Supabase dashboard)

Nothing here can be done from a migration. In the project dashboard:

1. **Authentication → URL Configuration → Site URL** is the portal's origin
   (`https://carms.app`). Auth sends people to *Site URL + authorization path*.
2. **Authentication → OAuth Server**: enable it, and set the **authorization
   path** to `/oauth/consent`.
3. Let Claude identify itself. Either, or both:
   - **Register one client** (tighter; recommended for the team connector).
     Authentication → OAuth Apps → add a client named `Claude`, type
     **Public**, redirect URI `https://claude.ai/api/mcp/auth_callback`.
     When adding the connector in Claude, choose **Use your own OAuth client**
     and paste the client ID. Everyone in the organization then shares that
     one client, and approves it once.
   - **Dynamic client registration** (zero configuration in the client). Turn
     it on under OAuth Server. Claude ("Register automatically"), Claude Code
     and the MCP Inspector then register themselves. It also lets anyone on
     the internet register a client: the consent screen's redirect check is
     what stands in the way, and registered clients pile up under OAuth Apps
     (Claude registers a new one per fresh connection), so look at that list
     now and then.
4. Deploy, in this order: the migration (`20261116120000_mcp_oauth.sql`), the
   functions (all five: `_shared/supabase.ts` changed), then the portal.

Check it from a terminal before trying Claude:

```bash
URL=https://<project-ref>.supabase.co/functions/v1/mcp

# 401, and a pointer to the metadata document
curl -si -X POST "$URL" -H 'Content-Type: application/json' \
  -d '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{}}' | grep -i '^HTTP\|www-authenticate'

# the document: this URL as `resource`, the project's Auth as authorization server
curl -s "$URL/oauth-protected-resource"

# Auth's side: 200 once the OAuth server is enabled (404 while it is off)
curl -s -o /dev/null -w '%{http_code}\n' \
  https://<project-ref>.supabase.co/auth/v1/.well-known/oauth-authorization-server
```

The MCP Inspector (`npx @modelcontextprotocol/inspector`, Streamable HTTP,
the URL above) runs the whole flow from a browser; it needs dynamic
registration, or its redirect URI registered on a client.

#### An OAuth token works here and nowhere else

The access token Supabase Auth gives Claude is an ordinary user JWT with a
`client_id` claim. Auth cannot bind a token to one resource yet (`aud` is
always `authenticated`), so left alone, that token would be a portal session
for the Data API: it could submit an order or mint a `crp_` token, which a
`crp_` token itself never could. `20261116120000` section 5 closes that:

| Where | What refuses the raw token |
|---|---|
| Data API (PostgREST) | `postgrest_pre_request()`, registered on the `authenticator` role: any request whose JWT has a `client_id` gets `403 oauth_client_token`. Reads and RPCs included. |
| Any table write, by any path | `block_writes_while_impersonating()` (the trigger already on every RLS table) also raises `oauth_client_read_only`. Second layer: it holds if the pre-request setting is ever lost. |
| Storage | A restrictive policy on `storage.objects`. |
| The other Edge Functions | `_shared/supabase.ts` `bearerToken()`: `403 oauth_client_token`. |
| Auth's own account endpoints | Supabase Auth refuses OAuth client tokens on them itself. |

Not covered: Realtime. A token holder could subscribe to changes on rows the
user can already read.

This function is unaffected: the JWT it mints has `app_metadata.provider =
'mcp'` and no `client_id`, which is also why every existing guard ("Claude
never submits") applies to an OAuth connection unchanged.

**Do not drop or rename `postgrest_pre_request()`** without first clearing
`pgrst.db_pre_request` on the `authenticator` role: PostgREST calls it by name
on every Data API request. Because every request runs it, apply the migration
to dev and run `supabase/tests/20261116_mcp_oauth.sql` there before prod. To
switch the check off (the trigger and Storage layers stay):

```sql
alter role authenticator reset pgrst.db_pre_request;
notify pgrst, 'reload config';
```

#### Revoking

A person disconnects an app on `/connect` (`supabase.auth.oauth.revokeGrant`).
Auth marks the consent revoked and deletes the grant's sessions and refresh
tokens. `mcp_oauth_resolve` looks for that session on every request and
`mcp_orders_gate` looks again inside the request, so the still-unexpired
access token stops working on its next call, not at the end of its hour.
Deactivating the profile does the same, as it does for tokens. An admin can
remove a client altogether under Authentication → OAuth Apps.

#### What OAuth does not change

Who may draft orders is still the user's row in `mcp_order_users` plus
`feature.mcp_orders`, whatever they connected with. Supabase Auth has no
custom scopes yet, so there is no per-connection "this one may draft"
choice; the consent screen says what the connection will be able to do for
that person. `mcp_tokens.scopes` stays unused.

### Terms of Use and Privacy Policy

Nothing is read for someone who has not agreed to the current Terms of Use
and Privacy Policy (`mcp/legal.ts`, migration
`20261124090000_legal_agreements.sql`). On `tools/call` the endpoint asks
`legal_status()` as the caller, once per HTTP request; until
`all_accepted` is true every tool answers with an `isError` result telling
the person to open the portal and agree. `initialize` and `tools/list` still
answer, so the connector stays connected. There is no tool to agree, and
`accept_legal_documents()` refuses an MCP session outright: only the
person, in the portal. A database without the migration has nothing to
agree to (the function is missing: the gate is open); every other failure
fails closed. A new version of either document closes the gate again until
the person agrees to it in the portal. The database holds the same line for
every MCP session (`postgrest_pre_request()` refuses the minted JWT's reads
outside `legal_status`), so an `mcp` function deployed before this gate
still cannot read for someone who has not agreed; redeploy it with the
migration anyway, for the plain-English refusal:
`supabase functions deploy mcp --no-verify-jwt`.

### With a token (the older way)

From **account menu → Connect Claude** (`/connect`). The page mints a token,
shows the plaintext **once**, and hands over both connection forms. Existing
connections made this way keep working; prefer signing in for new ones.

**claude.ai (web or desktop)** — Settings → Connectors → Add custom connector,
paste the URL form:

```
https://<project-ref>.supabase.co/functions/v1/mcp?token=crp_…
```

**Claude Code / anything with a headers block** — the secret never enters a
URL:

```bash
claude mcp add --transport http rep-portal \
  https://<project-ref>.supabase.co/functions/v1/mcp \
  --header "Authorization: Bearer crp_…"
```

The token is also accepted as `x-mcp-token`, and as a trailing path segment
(`/functions/v1/mcp/crp_…`) for clients that mangle query strings.

A `401` for a bad `crp_` token carries no OAuth pointer: that connector's
address contains the token, so it is not the address the metadata document
describes, and a client that tried to sign in from it would fail.

### On putting a secret in a URL

It was a real trade, taken deliberately before OAuth: a claude.ai connector
could then carry a credential only in its URL, and a sales team that cannot
connect is a feature that does not exist. What made it acceptable is that the
credential is per-user, expiring, revocable on its own from `/connect`, and
scoped to data its holder can already see. Signing in removes the trade: the
connector address holds no credential at all.

**Since 2026-11-11 the transport does not matter.** A token in a URL works
exactly like one in a header, and token scopes no longer gate anything: once a
user is on the order-drafting allow-list (and `feature.mcp_orders` is on),
*any* valid token of theirs — including an existing read-only one pasted into
a claude.ai connector URL — exposes the order tools. The tradeoff: **a leaked
connector URL lets whoever holds it read that user's book and create drafts
as them.** It can never submit an order (only a person in the portal can,
after ticking the review box), and revoking the token on the Connect page
ends it immediately. `mcp_tokens.scopes` (and the JWT's informational
`mcp_scopes` claim) are unused. Anyone still on a URL token should move to
signing in.

**For an admin or inside-sales user the blast radius is the whole company,
not one book.** Their RLS reads every account, so a leaked URL token of theirs
reads every account, order, note and contact; if they are on the
order-drafting list it can also stage hand-priced drafts (a `unit_price` of 0
included) for any customer under the raised caps, mint upload URLs for any
order, and fetch 10-minute links to every order's PO documents. It still
cannot submit, and an issued upload URL or document link outlives a revoked
token until it expires. Nothing in this function treats those tokens
differently (`tokenVia` is informational). So: admins and inside sales should
connect by signing in, replace any URL connector they still have, and revoke
a token on `/connect` the moment a URL may have leaked.

---

## Tools

All read-only (the order tools are separate — see below), all scoped
automatically. `whoami` first — it reports
`data_through`, the newest invoice date in the warehouse, which is what "today"
means for every other answer, plus when orders/shipments/invoices
(`etl_loaded_at`, hourly on weekdays) and stock (`ats_loaded_at`, every 15
minutes on weekdays) were last loaded.

| Tool | Reads | Answers |
|---|---|---|
| `whoami` | `v_account_list`, `v_data_freshness` | Who am I, how big is my book, how fresh is this |
| `search_accounts` | `v_account_list` | Name → `customer_key` |
| `get_account` | `v_account_summary`, `account_signals`, `v_account_goal_progress`, `recommendations` | Everything about one account, in one call |
| `get_account_sku_sales` | `v_sku_sales_by_account` | What they buy, pivoted by year — dropped SKUs, mix shift |
| `get_account_revenue_trend` | `v_account_revenue_monthly` | The month-by-month line — seasonality, momentum, when a slowdown started |
| `get_account_sku_gaps` | `report_account_sku_gaps()` | In-stock SKUs this dealer doesn't carry, ranked by dealer breadth |
| `get_territory_summary` | `v_territory_account_yoy`, `v_my_goal_rollup` | How am I doing; growers, decliners, gone quiet |
| `list_territory_accounts` | `v_territory_account_yoy` | Rank the book by any revenue/backlog measure |
| `get_sku_sales` | `v_territory_sku_sales` | What sells across the whole territory |
| `get_sales_summary` | `report_sales_by_month()` | Sales this month / last month / QTD / the monthly trend, book or one account |
| `list_backlog` | `v_backlog_by_sku` | What customers are owed, and when it ships |
| `check_availability` | `v_ats_list` | Company-wide stock / available-to-sell |
| `list_orders` | `v_account_recent_order_headers`, `v_account_order_lines` | Order history and one order's lines (paged: `limit` 50 there, `offset`, `has_more`) |
| `list_shipments` | `v_account_recent_shipment_headers`, `v_account_shipment_lines` | Did it ship, where is it, tracking number; `shipped_value` is packlist value, not revenue |
| `lookup_order` | `lookup_orders()` | Which order is PO 44182 / tracking 1Z…, across the whole book; an order or PO number equal to the term comes first, marked `exact: true` (the match is a substring one: `PORTAL-12` also finds `PORTAL-123`) |
| `get_goal_progress` | `v_account_goal_progress`, `v_my_goal_rollup` | Goal attainment and seasonal pace |
| `list_recommendations` | `recommendations` | The generated work list, with why-now |
| `list_account_activity` | `notes`, `actions`, `visits` | What the team has actually done there |
| `list_contacts` | `v_account_contacts`, `erp.dim_customer` | Who to call (ERP + rep-entered), ranked like the portal: buyer first, billing/AP last, with a `best_contact` |
| `find_dealers_for_sku` | `v_sku_sales_by_account` | Which dealers in my book bought this SKU (or its family + chambering) — who to call when it lands in stock |
| `get_global_product_sales` | `report_global_product_sales()` | Company-wide units, for benchmarking |

### Prompts

`prompts/list` offers three ready-made questions (`mcp/prompts.ts`): **Pre-call
brief** (`account`), **Plan my week** (optional `focus`) and **What can I sell
from today's stock** (optional `account`). Each is only a user message naming
the tools to use and the house rules (invoiced vs booked, dates not day counts,
observations not instructions); it reads nothing itself.

`list_contacts` ranks with `_shared/contacts.ts`, a copy of
`frontend/src/lib/contacts.ts`; `_shared/contacts.test.ts` fails if the two
rank the same rows differently (`deno test --allow-env supabase/functions/`).

Two deliberate omissions:

- **No write tools beyond order drafts.** Logging a call or closing a
  recommendation are portal actions with outcome constraints and triggers
  behind them (`005`, `016`, `020`). Exposing them through a chat client is a
  separate decision with its own audit story, not a bonus feature of a read
  endpoint. Order drafting was that decision, made on its own (below).
- **No company-level revenue.** `get_global_product_sales` returns units and
  counts only, because `033_global_intel_units_only.sql` says reps see
  company-wide units and never company-wide dollars. The function it calls
  structurally cannot return either dollars or customer keys.

### Context sizing

`tools/list` is ~4k tokens. Every list tool caps `limit`. Ranking and totals
happen in Postgres; the only client-side aggregation left is the SKU pivots,
which page under a unique ORDER BY and a hard row cap and report `has_more`
(more SKUs than `limit`) separately from `capped_at` (the source-row ceiling
was hit — totals may undercount). Nothing silently returns a prefix. Nulls are
stripped from every row and money is rounded to cents.

---

## Transport

Streamable HTTP, **stateless, JSON only**. One POST carries one JSON-RPC
message and gets one JSON response. No sessions, no SSE, no server-initiated
messages — all optional in the spec, and none of them useful to a
query-the-warehouse server. Statelessness is what lets this be an Edge Function
at all: any instance can answer any request, because the only state is the
bearer token the client sends every time.

- `GET` → `405` (we never open a stream)
- `DELETE` → `204` (nothing to tear down, but erroring on a client's tidy-up is rude)
- Notifications → `202`, no body
- Protocol versions: `2025-06-18`, `2025-03-26`, `2024-11-05`; we answer in the
  client's if we know it
- Batch arrays are still handled, though the protocol dropped them in
  `2025-06-18`

A tool that fails returns a **successful** JSON-RPC response with
`isError: true` and a message telling the model what to do differently.
JSON-RPC `error` objects are reserved for protocol problems — an unknown method
or an unknown tool name.

---

## Order drafting, gated

`mcp/orderTools.ts` lets Claude draft orders in the portal. It never submits:
a person opens the draft, ticks "I've reviewed this order and it is correct",
and submits it there (`submit_order(p_order_id, p_acknowledged)`). Nothing
here touches the ERP; Tyler's middleware reads submitted orders from
`v_orders_ready_for_erp`.

| Tool | Calls | Annotations |
|---|---|---|
| `get_order_context` | `order_context(p_customer_key)` + contact ranking from `_shared/contacts.ts` (same as `list_contacts`) | read-only |
| `search_order_products` | `order_product_search(p_customer_key, p_query, p_limit)` | read-only |
| `resolve_order_parts` | `order_resolve_parts(p_customer_key, p_items)` — PO item numbers / UPCs / descriptions → parts, whole catalog | read-only |
| `create_order_draft` | `mcp_create_order_draft(p)` — optional PO header fields and the PO's contact (matched in SQL); optional `documents[]` uploaded after the RPC | write, idempotent (keyed) |
| `update_order_draft` | `mcp_update_order_draft(p_order_id, p)` | write |
| `cancel_order_draft` | `mcp_cancel_order_draft(p_order_id)` | write, destructive |
| `get_order_status` | `orders` / `order_lines` / `order_qc_results` under RLS (the header includes `notes` and `customer_contact_key`, so an update can send them back), plus the order's documents (names and sizes, best effort) | read-only |
| `list_my_order_drafts` | `orders` where `user_id` = caller (`scope: "mine"`, the default), or every order RLS shows (`scope: "everyone"`, admin and inside sales only, owners named by `order_owner_names()`); rows carry `erp_order_number` | read-only |
| `list_order_documents` | storage `order-documents` list of `<order id>/` + one `createSignedUrls` call (10-minute links, `link_error` per file, newest 100 and `has_more`) | read-only |
| `attach_order_document` | with `content_base64` / `content_text`: storage `upload('<order id>/<epoch ms>-<name>')` under the caller's JWT (5 MB, bytes checked); without: `createSignedUploadUrl(...)`, a one-time upload URL and the exact `content_type` to PUT with (needs direct Storage egress) | write |

**Admin pricing (20261112120000).** For an admin caller (`caller.role ===
'admin'`) the create/update schemas also take a per-line `unit_price` and an
order-level `price_override_reason`, so a distributor PO (ATS, SMUs, special
pricing, parts on no price list) can be staged as it was sent. The database
decides: `mcp_order_apply` refuses a price from anyone but an admin (or, since
`20261113090000`, inside sales: `can_price_orders()`), puts every
line whose price is not the published one on the reserved "Admin price (off
list)" list with `price_source = 'admin'`, stages an item number that matches
no part as `part_unresolved`, and records the PO's item number/description,
the customer's last paid price and a description check per line. The preview
leads with UNMATCHED PARTS / DESCRIPTION CHECK / HAND PRICING warnings.
`submit_order` refuses unmatched lines, and admin-priced ones unless an admin
(or inside sales, on their own order) submits with the acknowledgement. In the
portal an admin can set or reset a
line's price (`admin_set_order_line_price`) or remove it; the order writer
does not open such drafts (it would reprice them).

**Matching a PO (`resolve_order_parts`, 20261114090000).** Each item is
`{ref?, upc?, description?}` (at least one; a JSON number is sent as its
digits). Matches, best first: exact part id, UPC (`order_upc_norm`: digits,
leading zeros off; a 12-14 digit ref counts as one), the customer's own item
number, the same digits, then, for at most the first 20 items nothing else
matched, the description (`not_searched` past that). `upc_check` per item
says whether the UPC agrees with the number; a UPC naming another part makes
the item `ambiguous` (`check_reasons: ["upc_disagrees"]`). A number match is
`check_description` only when the PO description conflicts with the part
(`order_desc_conflicts`: chambering, length, material, model, in
`check_reasons`), and `mcp_order_apply` sets `description_mismatch` by the
same rule. The tool's `summary` adds `not_searched`, `upc_disagrees`,
`upc_not_found` and `upc_only`.

**Duplicates (20261114090000).** Besides the portal probe
(`possible_duplicate:<order id>`: same PO or same lines within
`duplicate_window_days`), `mcp_order_apply` refuses a PO already on an ERP
order of the same account (`erp.fact_order_line`, e.g. an EDI order) within
`erp_duplicate_window_days` (default 180): `possible_duplicate_erp:<ERP
order id>`, with `erp_orders` in the detail. It runs before any line is
priced. POs compare by `order_po_norm` (letters and digits, a leading PO and
leading zeros dropped); cancelled ERP orders and POs with fewer than 3
digits (WARRANTY, SHOT SHOW) never match. Test drafts are checked by both
probes; an earlier test draft never blocks a real one. The preview carries an
`erp_po_match` alert and leads with an `ALREADY IN THE ERP` warning. At
submit, a Claude-drafted order whose PO is on an ERP order not named in its
stored warnings (one that loaded after the draft was reviewed) is refused
(`erp_duplicate_unreviewed`) until it is cancelled or updated with
`allow_duplicate`. Portal-typed orders are not probed.

**The PO's contact and header (20261114090000).** create/update take, all
optional and as printed on the PO: `contact_email`, `contact_name`,
`contact_phone`, `po_date` and `cancel_date` (YYYY-MM-DD), `payment_terms`,
`ship_via`, `vendor_number`, `ship_to_location`, `po_total`, and per line
`buyer_part_number` (the customer's own item number, Visual's
CUSTOMER_PART_ID on EDI orders) and `upc`. Unlike `notes`, an update that
leaves one out keeps it; `null` clears it (the edge function forwards the
null, and the schemas allow it). With no `customer_contact_key`, SQL matches
the PO contact to the account's ERP contacts (`order_match_contact`: email,
then name + phone; a billing or internal contact, per
`order_contact_excluded`, the SQL copy of `_shared/contacts.ts`, is never
chosen; a name or phone alone only lists candidates). Matching runs in SQL on
the raw arguments, so a retry's idempotency hash never depends on the contact
load. No match is not a refusal: the contact is staged (`po_contact_*`), the
preview raises `contact_not_on_file`, and `submit_order` writes it as the
order's contact text (`contact_source = 'po'`, no key). A key the user gave
is kept on an update that leaves it out; `customer_contact_key: null` drops
it. Preview alerts: `contact_not_on_file`, `contact_differs_from_po`,
`terms_mismatch` (PO terms vs the account's `ar_terms_rule_id`, normalised by
`order_terms_canon`; terms never reach the ERP), `po_total_mismatch`,
`cancel_date_passed` (hard: `submit_order` refuses it), `cancel_date_soon`,
`cancel_before_ship_date`, `ship_to_location_mismatch` (and a ship-to
confirmation refusal names the matching `suggested_ship_to_key`),
`upc_mismatch`, `buyer_part_conflict`, and `upc_suggests` on
`unmatched_parts`. The preview carries `po` and `po_contact` blocks only when
set; `get_order_status` returns the new columns (nulls dropped). An order
with only part + qty drafts exactly as before.

**Response size (20261114090000 section 5).** Above 25 lines,
create/update return a summary by default (`preview_detail: "summary" |
"full"`, never forwarded to SQL): counts, alerts, warnings, `stock_short`
(`[part_id, ats_qty, qty_ordered]` tuples), `line_defaults` and only the
lines with `issues` (at most 25; `issue_line_count`, `lines_omitted`, a
`note`). Hand pricing and short stock are not line issues. Lines are trimmed
in both modes (`line` position; nulls, defaults and repeated prices dropped).
SQL collapses more than 3 per-part Stock / inactive sentences and per-line
`price_mismatch` alerts and sentences into one each (and caps alert strings
at 600 characters); the edge function does the same for older previews and
stored drafts. `get_order_status` pages lines (`line_limit` 50, `line_offset`,
`has_more`); `list_orders(order_id)` pages an ERP order's lines with `limit`
(50 there) / `offset`. **Contract change:** `orders.mcp_warnings`, and so
`v_orders_ready_for_erp.mcp_warnings`, now holds one Stock sentence naming up
to 10 short parts instead of one per part; tell the middleware owner.

**Inside sales** (`profiles.role = 'order_entry'`, `20261113090000`). Inside
sales reads every account (`my_customer_keys()` returns them all, so every read
tool here answers for the whole company) and changes nothing outside orders
(a trigger refuses the write with `read_only_role`). For orders they are
treated like an admin: their create/update schemas take `unit_price` and
`price_override_reason` (`can_price_orders()` in SQL), and they may draft for
any customer. **Inside sales prices and submits only their own drafts; an
admin submits anyone's.** In the portal a non-admin sets a hand price
(`admin_set_order_line_price`) only on an order they own (`not_owner`
otherwise), and a hand-priced order is submitted, after the acknowledgement,
by an admin or by the inside-sales owner. Over MCP the question does not
arise: update and cancel reach only the caller's own MCP drafts. A
hand-priced order may carry the same part on two lines at different prices
(10 paid and 1 at `unit_price: 0`). `whoami` reports `role: inside_sales`
and says the same in its `access_note`.

**No PO.** A customer PO is asked for every time. When the user says the
customer gave none, `no_po_confirmed: true` saves the draft without one (a
`no_customer_po` alert names the reference) and `submit_order` stamps
`PORTAL-<order id>` as the PO, which is what the order loader writes to
Visual's `CUSTOMER_PO_REF`. A PO already on a draft is never dropped by an
update: one that leaves it out is refused (`po_would_be_removed`), and only a
person removes a PO, in the portal. A `PORTAL-<id>` reference is never
accepted as a PO, and a PO or PO item number sent as a JSON number is
forwarded as its digits.

**Documents.** Files live in the private `order-documents` bucket (objects
are `<order id>/<epoch ms>-<name>`; storage RLS: whoever can read the order
can read and add its documents). The name and the accepted types are the
portal's own rule: `mcp/orderDocuments.ts` is a copy of
`frontend/src/lib/orderDocuments.ts`, and `orderDocuments.test.ts` fails if
the two differ. An extension the bucket does not take is refused before
anything is read. `attach_order_document` has two modes:

- **Inline (the usual one).** The model sends the file in the call:
  `content_base64` (any accepted type) or `content_text` (`.csv`/`.txt`/
  `.eml`), 5 MB at most (`MCP_INLINE_MAX_BYTES`). The server checks it
  (`orderDocuments.ts`, MCP-only section: strict base64, the size estimated
  before decoding, a magic-byte sniff of the declared type; text types are
  refused only on a NUL byte) and uploads it with `ctx.db`, the caller-JWT
  client, never service_role. So "add order documents" decides, and
  `owner_id` is the caller. The object carries Storage metadata
  `{source: 'mcp', sha256}`. A file already on the order with the same
  name, size and sha256 is a retry (`already_attached`); a revised file of
  the same name and size is stored. Storage errors are matched on
  the string `statusCode` or the message, never on `error.status` (always
  400): RLS gives `document_not_allowed`, and size or type are refusals.
  This is the path for a model that can reach this server but not Storage
  (claude.ai chat).
- **Signed URL.** With neither content field, the tool returns a one-time
  signed upload URL and the exact `content_type`. The PUT must send that
  type as `Content-Type`: Storage checks only that header, and a missing or
  different one gets a 415. It needs a client that can reach Storage
  directly, and it is kept for files over 5 MB. Here the audit's `ok` means
  a URL was issued, not that a file arrived.

`create_order_draft` also takes `documents: [{file_name, content_base64 |
content_text}]`, at most 3 and 5 MB in all. They are checked before the
RPC: a bad file means nothing is saved. They are uploaded after it,
outside its transaction. A Storage failure leaves the draft saved, with
`documents[i].attached: false` and a `document_not_attached: …` warning
string. `update_order_draft` refuses `documents`. The schema's
`additionalProperties` is not enforced server-side, so the handler refuses
explicitly rather than dropping the field.

The audit (`mcp_tool_calls.args`) never holds document bytes: only
`content_*_chars`, plus the stored `object_name`, `bytes` and `sha256`.
`index.ts` refuses a request body over 8 MB with 413 (`requestBody.ts`:
the declared length or a counted stream). An order the caller cannot see
is an `order_not_found` refusal, logged against no order.

`get_order_status` lists `documents` (name, size, added_at; the newest 20),
best effort (`documents_error`). `list_order_documents` returns names, sizes
and 10-minute links from one signing request (a file whose link could not
be made carries `link_error`), newest 100 with `has_more`. The order loader
shows the same files to the person keying the order.

**Who sees them.** All ten are listed and callable only when both hold;
otherwise they are absent from `tools/list` and `tools/call` calls them
unknown:

1. `app_settings` row `feature.mcp_orders` is enabled (independent of
   `feature.orders`, which is hand entry in the portal);
2. the caller has a row in `public.mcp_order_users` (the allow-list an
   admin manages under Admin → Feature flags → Claude order drafting; RLS
   lets a user read only their own row, and an MCP session can never add or
   remove one).

Any valid credential qualifies: an OAuth connection, or a `crp_` token in a
header or a URL, whatever scopes it carries (see "On putting a secret in a
URL").

`toolsFor(caller, setting, onList)` decides this as a pure function;
`index.ts` feeds it one read of `feature.mcp_orders` and one read of the
caller's own `mcp_order_users` row per HTTP request, both through the
caller's own client and both failing closed. Nothing is cached at module scope, but `listChanged` is
false, so a client sees a flag change when it reconnects. `whoami` reports
`capabilities: {mcp_orders, order_drafting}` and, when drafting is off,
why. The server instructions gain an "Ordering" paragraph only when the tools
are listed. Postgres enforces the same gate again in `mcp_orders_gate()`
(flag, account active, allow-list, and that the JWT is an MCP session whose
`app_metadata.mcp_token_id` names a live token of the caller's, or whose
`mcp_oauth_connection_id` names a connection of the caller's with its Auth
session still present); hiding the tools is a convenience, not the boundary.

**No money from a rep, no FFL from anyone.** No rep input schema has a price
or FFL field, the RPC payload is built from a whitelist, and a rep's call that
sends `unit_price`, `price`, `ffl_license_number` (or similar) at the top
level or on a line is refused before anything reaches the database. An admin
or inside sales may send a line's `unit_price` and nothing else money-shaped
(see "Admin pricing"). Prices are otherwise resolved server-side; the FFL is
the one on file, or a person types it in the portal.

**Confirmations, enforced in Postgres** (`20261112090000`, after test draft
#345 picked its own ship-to and SKU, had no PO, and showed $1,566.67 where the
user said $1,485). `mcp_order_apply` refuses a create or update unless:

| Rule | Field | Refusal (choices in the error DETAIL) |
|---|---|---|
| another active account the caller can see has the same name (`customer_name_key`) | `customer_confirmed: true` | `customer_confirmation_required` — the accounts |
| more than one orderable ship-to | `ship_to_key` + `ship_to_confirmed: true` | `ship_to_confirmation_required` — ship-tos with FFL number, expiry, current |
| the account's main address (`<cust>\|CUST`) while it has ship-tos (only when `feature.order_main_address_ship_to` is on) | `ship_to_key` + `ship_to_confirmed: true` | `ship_to_confirmation_required` — the choices include the main address (`kind: customer_address`, `label`) |
| no orderable ship-to and no usable main address | — (fix the address in the ERP) | `no_orderable_ship_to` — refused before anything is saved (`20261114090000`) |
| every line, always (the server can't know which search a part came from) | `lines[].part_confirmed: true` | `part_confirmation_required` — per line, the part and its priced siblings (RH/LH/Ti…) |
| always, unless the user said the customer gave none | `po_number`, or `no_po_confirmed: true` | `po_confirmation_required` |

The flags are the agent's claim that the user was asked, not proof — but a
step can no longer be skipped by accident, and every refusal is logged.
`lines[].expected_unit_price` (optional) records the price the user said; it
never prices the line, and a difference is a `price_mismatch` entry in the
preview's `alerts`. `is_test: true` makes a draft labelled TEST that can never
be submitted (trigger `trg_orders_test_never_submits`; a portal session can't
set or clear it). **Expired FFL:** a ship-to whose FFL on file has expired
stays orderable (the licence may be renewed but not yet in the ERP), and the
preview carries a hard `ffl_not_current` alert; `submit_order` already refuses
it until a person enters the current licence. Search results carry a `label`
("RH · Ridgeline FFT · Carbon/Gray · 300 PRC · 22 in · $1,566.67") to show as
a choice; `orderToolError` labels the part choices in a refusal the same way
and appends the choices JSON to the text the model reads.

**Errors.** The RPCs raise `code[:detail]: text`. `orderToolError` turns each
code into an instruction the model can follow — `possible_duplicate` says to
ask the user before retrying with `allow_duplicate`, `possible_duplicate_erp`
says the same and to show the ERP order with `lookup_order`, FFL and acknowledgement
codes say a person finishes in the portal, `po_would_be_removed` says to
resend the stored PO, `ship_date_past` to ask for a new date, `not_owner`
who may finish the order — and keeps the raw text in brackets. A caller who
may price is never told that prices are never accepted: a bad `unit_price`,
a missing `price_override_reason` and a `duplicate_line` each get their own
sentence. A rep who earns `duplicate_line` (one part on two list-priced
lines) is told to send one line, never to price a free line at 0: an admin
adds free goods in the portal.

**Audit.** After every write tool, success or failure, the function calls
`mcp_log_call` in its own request (a refusal is a RAISE, so a row written
inside the RPC would roll back with it). Outcomes are `ok`, `refused` (a
coded refusal or a local validation failure) or `error`. Logged args never
include a rejected price/FFL value, only the key names. A logging failure is
printed and never replaces the tool's result. Each row names the credential:
`token_id`, or `oauth_connection_id` for a call made over OAuth.

Kill switch without a deploy: turn `feature.mcp_orders` off, or name tools in
`MCP_DISABLED_TOOLS`.

---

## Files

```
mcp/
├── index.ts        transport, JSON-RPC dispatch, auth handover
├── tools.ts        the twenty-one read tools + the registry
├── orderTools.ts   the ten gated order-drafting tools + toolsFor()
├── orderDocuments.ts  document names and types (copy of the portal's, parity-tested)
├── prompts.ts      the three MCP prompts
├── legal.ts        tools/call waits for the Terms of Use / Privacy Policy agreement
└── README.md       this file
../_shared/mcpAuth.ts     which credential, resolution, JWT minting
../_shared/oauthToken.ts  OAuth: token verification and the RFC 9728 helpers (pure)
../_shared/contacts.ts    contact ranking (copy of the frontend's, parity-tested)
```

Database side: `supabase/migrations/20260816120000_mcp_access.sql`
(`mcp_tokens`, `mcp_token_create/revoke/resolve`), tested by
`supabase/tests/034_mcp_access.sql`; and
`supabase/migrations/20261116120000_mcp_oauth.sql` (`mcp_oauth_connections`,
`mcp_oauth_resolve`, the gate's OAuth branch, and the rules that keep an
OAuth token to this endpoint), tested by `supabase/tests/20261116_mcp_oauth.sql`.

Portal side: `frontend/src/pages/OAuthConsentView.vue` (the consent screen),
`frontend/src/lib/oauthConsent.ts` (what it will approve) and
`frontend/src/pages/ConnectView.vue`.

---

## Testing it by hand

```bash
TOKEN=crp_…    # from /connect
URL=https://<project-ref>.supabase.co/functions/v1/mcp

# handshake
curl -s -X POST "$URL" -H "Authorization: Bearer $TOKEN" \
  -H 'Content-Type: application/json' \
  -d '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-06-18","capabilities":{},"clientInfo":{"name":"curl","version":"1"}}}'

# what can it do
curl -s -X POST "$URL" -H "Authorization: Bearer $TOKEN" \
  -H 'Content-Type: application/json' \
  -d '{"jsonrpc":"2.0","id":2,"method":"tools/list"}'

# who am I, and how fresh is the data
curl -s -X POST "$URL" -H "Authorization: Bearer $TOKEN" \
  -H 'Content-Type: application/json' \
  -d '{"jsonrpc":"2.0","id":3,"method":"tools/call","params":{"name":"whoami","arguments":{}}}'
```

Locally: `supabase functions serve --env-file ./supabase/.env.local` with
`MCP_JWT_SECRET` set, against `http://localhost:54321/functions/v1/mcp`. For
OAuth locally also set `MCP_AUTH_ISSUER=http://127.0.0.1:54321/auth/v1`, and
enable the OAuth server in `supabase/config.toml` (`[auth.oauth_server]`).

The OAuth door has its own unit tests, with real keys and no network:
`deno test --allow-env supabase/functions/_shared/`.

### The check worth running after any change here

Two reps, two connections (or tokens), one `customer_key` belonging to the
first. The second rep's connection must return "not visible to you" from
`get_account` — not an empty result, not a row. If it ever returns a row,
something in this directory has started reading with `service_role`.

And for OAuth: copy the access token out of a client that holds one (the MCP
Inspector shows it) and send it straight to the Data API. It must be refused:

```bash
curl -s "https://<project-ref>.supabase.co/rest/v1/profiles?select=user_id" \
  -H "apikey: <publishable key>" -H "Authorization: Bearer <OAuth access token>"
# {"code":"42501","message":"oauth_client_token: …"}
```
