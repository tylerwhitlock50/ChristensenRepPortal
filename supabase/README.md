# supabase

Postgres schema for the Sales Execution Portal, as ordered Supabase migrations.

## Migrations

| File | What it creates |
|---|---|
| `001_schemas.sql` | `erp` schema + grants |
| `002_erp_read_tables.sql` | Landing tables mirroring the SQL Server `bi.vw_*` views (snake_cased), generated date columns from yyyymmdd keys, indexes |
| `003_app_core.sql` | `profiles` (auto-created via auth trigger; `sales_rep_key` + `rep_group_vendor_id` drive derived ownership), `account_assignments` (grant/revoke override layer), `is_admin()` / `has_account_access()` |
| `004_app_crm.sql` | `contacts`, `notes`, `photos` (metadata), `tasks` |
| `005_app_execution.sql` | `rule_settings`, `recommendations` (outcome required to close, idempotency index), `actions`, `visits` (structured survey), auto-`acted` trigger |
| `006_ai_and_events.sql` | `ai_summaries` cache (context hash + prompt version), `login_events` + `log_login()` RPC, `v_user_accounts` resolved-ownership view, `rep_execution_summary` + `account_coverage` admin views |
| `007_rls_policies.sql` | All RLS policies — reps see only assigned accounts; erp is select-only |
| `008_recommendation_engine.sql` | `generate_recommendations()` — nightly job, rules driven by `rule_settings.params` |
| `009_storage.sql` | Private `account-photos` bucket + path-based RLS (`<customer_key>/<file>`) |
| `010_access_performance.sql` | `my_customer_keys()` / `placeholder_rep_keys()`, policy rewrite for performance |
| `011_account_views.sql` | Account list/summary/revenue/orders/shipments views (`security_invoker`) |
| `012_job_runs.sql` | `job_runs` audit table + `log_job_run()` — written by the ETL and the recommendation job |
| `013_photo_updates.sql` | Author UPDATE grant so photos can attach to a just-saved visit |
| `014_erp_column_drift.sql` | ERP landing-table column drift fixes |
| `015_account_last_order_date.sql` | `v_account_list` with harmonized `last_order_date` |
| `016_missions_admin.sql` | Missions: `mission_batches`, `recommendations.requires_visit`/`batch_id`, visit-required close trigger, `create_mission()` bulk RPC with dry-run, progress/detail/activity views, `profiles.email` mirror, profile placeholder guard, login-events + `v_user_accounts` cleanups |
| `017_function_hardening.sql` | Function grants + pinned `search_path` |
| `018_account_header_views.sql` | Order/shipment views at header grain + line detail for the drill-in |
| `019_account_scoring.sql` | `account_signals` (a TABLE — matviews cannot carry RLS), `score_settings`, `score_account()`, `refresh_account_signals()` / `apply_account_scores()` split, `preview_account_scores()` |
| `020_recommendation_engine_v2.sql` | `generate_recommendations()` on the score: banded priority, why-now `reason`, `cadence_overdue` (seeded off), per-rule cooldown after a resolution, `preview_recommendation_counts()` |
| `021_ai_summary_batch.sql` | `ai_summaries.headline`, `ai_batch_targets()` for the nightly pre-generation |
| `022_job_run_duration.sql` | `log_job_run()` stamps `finished_at` with `clock_timestamp()`, so job durations are real |
| `023_account_deactivations.sql` | `account_deactivations` — rep-side "stop working this account" override with reason + history; dismiss/de-score trigger; exclusions in `v_account_list`, `refresh_account_signals()`, `create_mission()`, coverage views |
| `20260803223924_account_goals.sql` | `account_goals` (rep-entered annual goal, one per account/year), `v_account_goal_progress` (seasonal pace), `v_my_goal_rollup`, `v_rep_goal_attainment` — reconstructed from prod, where it was applied as "023_account_goals" |
| `20260816120000_mcp_access.sql` | `mcp_tokens` (SHA-256 at rest, column-granted so `token_hash` is unreadable over PostgREST) + `mcp_token_create()` / `mcp_token_revoke()` / `mcp_token_resolve()` — credentials for the `mcp` Edge Function. A token is an identity, not a grant: it confers no access of its own |
| `20260816140000_admin_view_as_rep.sql` | Admin "view as rep": `impersonation` state + `impersonation_events` audit, `is_real_admin()` / `acting_as_user_id()` / `effective_user_id()`, `is_admin()` and `my_customer_keys()` re-pointed at the effective user, `start_impersonation()` / `stop_impersonation()` / `acting_context()` / `impersonatable_profiles()`, and a read-only trigger on every RLS-enabled `public` table |
| `20260817*`, `20260818*`, `20260901000100` | Order entry role, price lists, order writer + review hardening, territory ranking, ERP goal fallback, goal pace, monthly/intel rollups, first-invoice date, freshness `orders_through`, price-list item lookup, `v_account_table` — see each file's header |
| `20260901182504_…fix_month_rollup.sql` | No-op placeholder for a CLI-applied hotfix (superseded by the next file) so both migration ledgers agree |
| `20260901190000_business_timezone.sql` | Database/role `TimeZone = America/Denver` so `current_date` in every window, goal year and freshness view is the business calendar (the 5 PM refresh was computing "tomorrow" in winter) |
| `20260901190100_rollup_restore.sql` | `refresh_territory_rollups()` restated from the live tables with every window (`first_invoice_date`, cancelled-order exclusion and the `agg_sku_month` block had been lost); `backlog_amount` now means past-promise, `open_order_value` all still-owed. Guarded by `tests/20260901_rollup_restore.sql` |
| `20260901190200_view_as_trigger_sweep.sql` | Re-attaches the view-as read-only trigger to tables created after 20260816140000 (orders, price lists). Guarded by `tests/20260901_view_as_trigger_sweep.sql` |
| `20260901190300_erp_column_grants.sql` | Column-level SELECT on `dim_part`, `dim_sales_rep`, `fact_shipment_line`, `fact_invoice_line`, `fact_inventory_on_hand` — cost, margin, commission and rep-contact columns are no longer readable by reps; `anon` loses its default grants in `public` |
| `20260901190400_etl_run_ledger.sql` | `etl_stage` schema for the loader's stage-and-swap; `v_data_freshness` reads the `etl:run` job row (a partial night no longer shows as fresh) and ignores future-dated ERP rows |
| `20261013170000_unmapped_reps.sql` | `admin_unmapped_reps()` — ERP reps whose code is on no profile, with the ERP email (security definer: `sales_rep_email` is column-revoked), customer count, placeholder flag and "email already on a profile" signal; returns nothing to a non-admin. Feeds the Users page's "Reps without an account" card. Guarded by `tests/20261013_unmapped_reps.sql` |
| `20261026120000_unmapped_rep_ignores.sql` | `unmapped_rep_ignores` — the admin's "not this one" for the Users page's "Reps without an account" list (admin-only RLS, insert to ignore / delete to restore); `admin_unmapped_reps()` restated with `ignored` + `ignore_note`; view-as trigger re-swept. Guarded by `tests/20261026_unmapped_rep_ignores.sql` |
| `20261030120000_order_ship_to_ffl.sql` | Portal orders must name a ship-to and the FFL they ship under: `orders.ship_to_key` / `ffl_license_number` / `ffl_expires_on`; `submit_order()` refuses an inactive or foreign ship-to and a missing, short or expired FFL, and snapshots the ship-to and the FFL on file for order entry; `run_order_qc()` adds `ship_to_mismatch`. Guarded by `tests/20261030_order_ship_to_ffl.sql` |
| `20261030140000_order_ffl_when_needed.sql` | FFL only when it matters: `part_requires_ffl()` (the finished-firearm rule of `report_account_sku_gaps` / `isGunRow`), `parse_ffl_expiry()` / `ffl_on_file_current()` for the free-form `USER_5` expiry, and `order_ffl_context()` for the writer. `submit_order()` needs no FFL without a firearm line, uses the ship-to's licence on file when it is current, and asks the rep only otherwise; stamps `orders.requires_ffl`. Guarded by `tests/20261030_order_ship_to_ffl.sql` |
| `20261030150000_ffl_rule_alignment.sql` | `part_requires_ffl()` reads free-text `n/a` in any case as no spec (as `isGunRow` and the order loader do); `parse_ffl_expiry()` reads exactly the USER_5 formats the order loader reads (shared test strings in both suites). Guarded by `tests/20261030_order_ship_to_ffl.sql` |
| `20261113090000_inside_sales_and_order_documents.sql` | Inside sales (`order_entry`): `my_customer_keys()` returns every customer for them (an admin's revoke still hides an account and stops their Claude drafting for it), and `block_writes_for_read_only_role()` makes every RLS table outside orders read-only for them; `ai_summaries` write policies refuse them. User-scoped surfaces (other users' tasks, profiles, rep and coverage views) are not widened; `order_owner_names()` names order owners without emails. `can_price_orders()` (admin or inside sales) replaces the admin-only checks in `mcp_order_apply`, `submit_order` and `admin_set_order_line_price`; a non-admin prices only orders they own (`not_owner`), so an admin, or inside sales on their own order, submits hand-priced lines; a hand price re-runs the order's promo (`order_apply_promo()`, shared with `submit_order`). A customer PO is optional (`no_po_confirmed`; `submit_order` stamps `PORTAL-<id>`, `recall_order` clears it; MCP refuses another order's `PORTAL-<n>` and an update that would drop a PO, `po_would_be_removed`). `submit_order` refuses a past ship date (`ship_date_past`). Hand-priced lines may repeat a part at different prices (unique key now covers list lines only), never at the same price. MCP: `admin_max_drafts_per_user_per_day` (default 200) for pricers; duplicate probe per account. Private `order-documents` bucket (`<order id>/<file>`; whoever reads the order reads and adds its documents; the uploader (`owner_id`), an admin or inside sales removes one; set-based policies). `submit_order` snapshots the buyer contact (active contact only) for the order loader. Runs with `lock_timeout` 10s (re-run outside the ETL windows on a timeout); apply before the portal build. The order loader's `order_entry` login now reads every account and could price and submit its own orders: a dedicated account with a rotated password. Guarded by `tests/20261113_inside_sales.sql` |
| `20261116130000_usage_events.sql` | `usage_events` (one row per page view, download or other action; written only by `log_usage()`, which stamps the caller and the time, logs nothing while an admin views as a rep, and caps a user at 600 events an hour) and `admin_usage_report()` — the Admin › Usage page in one call (by day, page, person, account, action, latest steps). Admin-only read. Outside both read-only sweeps, like `login_events`. Guarded by `tests/20261116_usage_events.sql` |
| `20261130120000_help_usability_refresh.sql` | Help says what the screens say now: getting-started (no "read-only window"; In stock in the morning; a *Getting around* section on Back and the "?" number), money-words (open orders and past promise, not backlog; shipped value), sales-intel (in tab order, In stock first, no "ATS", Shipments and Download), connect-claude (the sign-in path; Claude drafts, never submits), portal-vs-tableau-numbers (Available takes off open orders), ask-for-help (where the answer-waiting number shows), and a new `claude-order-drafts` article. Guarded single-line `replace()`s: an article an admin has rewritten in Admin › Support keeps its words, and a re-run changes nothing. Apply after the matching frontend release. Guarded by `tests/20261130_help_usability_refresh.sql` |
| `20261116120000_mcp_oauth.sql` | Claude signs in to the MCP endpoint with OAuth (Supabase Auth is the authorization server; the portal hosts `/oauth/consent`). `mcp_oauth_connections` (one row per user and OAuth client that has used the endpoint: usage history, not permission) + `mcp_oauth_resolve()` (service_role only, the OAuth twin of `mcp_token_resolve()`; reads `auth.sessions`, so a revoked grant stops resolving at once); `mcp_orders_gate()` and `mcp_log_call()` accept an OAuth connection where they accepted a token (`mcp_tool_calls.oauth_connection_id`). **An OAuth access token works at the MCP endpoint and nowhere else:** `postgrest_pre_request()` is registered on the `authenticator` role and refuses any Data API request whose JWT has a `client_id` claim; `block_writes_while_impersonating()` also refuses writes under one; a restrictive policy keeps it out of `storage.objects`. Do not drop or rename `postgrest_pre_request()` without clearing `pgrst.db_pre_request` first (PostgREST calls it on every request). Guarded by `tests/20261116_mcp_oauth.sql` |
| `20261124090000_legal_agreements.sql` | The Terms of Use / Privacy Policy click-wrap. `legal_documents` (one immutable row per published version; a trigger refuses UPDATE/DELETE and stamps `content_sha256`; readable by anyone, `anon` included, once `effective_at` has passed; a future-dated row takes effect by itself) and `legal_acceptances` (one append-only row per user per version: version, hash, name/email/role snapshot, IP and user agent from the request headers; `user_id` is SET NULL on profile delete so the evidence outlives the login; own rows + admin read). `legal_current_documents()` (anon), `legal_status()` (the REAL user, never a view-as target), `accept_legal_documents(bigint[])` (the only write path: refuses MCP sessions, connected-app tokens, deactivated profiles and any id that is not the current version), `admin_legal_status()`. `legal_acceptances` is exempt from both read-only sweeps (inside sales must be able to agree; an admin mid-view-as agrees for themselves) — **any future copy of either sweep must exempt it too**. Four doors: the portal's router guard, the MCP endpoint's `tools/call`, `log_usage()` (nothing recorded before the agreement) and `postgrest_pre_request()` (the Data API refuses someone who has not agreed outside the sign-in/agreement calls: always for MCP sessions, for portal sessions once `app_settings` `legal.enforce_data_api` is on, seeded **off** — sign in once as every integration login, e.g. the order loader's inside-sales account, and agree before turning it on). The exemption is also inside both read-only trigger functions, so a re-run sweep cannot lock inside sales out; `service_role` loses write on both tables. **Deploy:** apply, redeploy `mcp` (`supabase functions deploy mcp --no-verify-jwt`) and the portal build, all before `20261124090100`. Guarded by `tests/20261124_legal_agreements.sql` |
| `20261124090100_legal_documents_v1.sql` | The first published Terms of Use and Privacy Policy (version `2026-11-24`). **To publish a change, add a migration like this one with a new `version`** (never edit a published row); everyone is asked to agree again the next time they open the portal, or on the new row's `effective_at` if it is dated ahead |
| `20260908120000_help_and_support.sql` | `help_articles` (admin-authored guides, light Markdown, published flag), `support_requests` + `support_messages` (the in-app question box and its threads; a trigger stamps `from_admin` and moves open → answered → open), view-as trigger re-swept |

## Applying

With the deployer that lives next to the ETL (recommended — runs on the same
box, uses the same `.env`, and tracks history in `public.deployed_migrations`
keyed by full filename, so duplicate numeric prefixes like the two `032_*`
files can't collide):

```bash
python ../etl/deploy_migrations.py --dry-run   # list pending
python ../etl/deploy_migrations.py             # apply pending, in order
```

On a database that was previously migrated by hand, baseline first — see
`etl/README.md → Deploying migrations`.

Use the deployer and only the deployer. Applying a file through the CLI,
the Dashboard SQL editor or MCP `apply_migration` leaves no row in
`public.deployed_migrations`, and the next deployer run replays it (see
`etl/README.md → Deploying migrations` for what that did on 2026-09-01 and
how to record a hand-applied file with `--baseline-through`).

## Post-migration checklist (Dashboard)

1. **Settings → API → Exposed schemas**: add `erp` (so PostgREST serves the read models).
2. **Auth → Providers → Email**: disable signups ("Allow new users to sign up" = off). Users are created by the admin only.
3. Create your own auth user, then promote it:
   `update public.profiles set role = 'admin' where user_id = '<your-uuid>';`
4. **Edge Function secrets**: `MCP_JWT_SECRET` (Settings → API → JWT Secret)
   if the MCP endpoint is deployed — see `supabase/functions/mcp/README.md`.
   **Authentication → OAuth Server** for signing in from Claude: enable it,
   authorization path `/oauth/consent`, Site URL = the portal's origin, and
   either dynamic client registration or one registered client for Claude
   (same README, "One-time setup").
5. Schedule the recommendation job — either call
   `select public.generate_recommendations();` as the last step of the ETL
   (recommended), or enable the `pg_cron` extension and use the schedule in
   the header of `008_recommendation_engine.sql`.
6. **Auth → URL Configuration**: Site URL `https://carms.app`; Redirect URLs
   `https://carms.app/reset-password` and `http://localhost:5231/reset-password`.
7. **Auth → Email Templates → Reset Password**: paste `templates/recovery.html`
   (token-hash link; the default `/verify` link is consumed by Outlook's link
   scanner before the rep can tap it — see `templates/README.md`).

## Design rules

- `erp.*` is written **only** by the ETL over the service-role/direct
  connection (truncate-and-load per table, in a transaction). No app-side
  insert/update/delete policies exist — app writes are impossible.
- App tables reference ERP accounts by `customer_key` **without** foreign
  keys across schemas (the erp side is reloaded wholesale).
- **Ownership is derived from the ERP** (customer's `assigned_sales_rep_id`;
  principal via `dim_sales_rep.vendor_id`). `account_assignments` is only a
  grant/revoke override layer — revoke beats derive. Per-user setup is just
  stamping `sales_rep_key` (and `rep_group_vendor_id` for principals) on the
  profile. Never stamp placeholder rep codes (WEB/HOUSE) on a profile.
- Recommendations: reps never create them (system job or admin only), an
  action auto-advances `open → acted`, and a CHECK constraint blocks
  closing/dismissing without an outcome.
- Rule thresholds live in `rule_settings.params` (jsonb) — tune from
  /admin/settings, or with an UPDATE. Not a migration.
- **Scoring weights live in `score_settings`, NOT in `rule_settings`.**
  `recommendations.rule_key` is a foreign key to `rule_settings.rule_key`, so
  every row in that table is a legal rule stamp on a recommendation. A weight
  vector is not a rule and must not be stampable.
- `account_signals` is a plain table and must stay one. Postgres does not
  support RLS on materialized views, and Supabase grants `authenticated`
  SELECT on new objects in `public` — so the obvious "nightly rollup" shape
  would serve every dealer's revenue to every rep while looking correct.
- Closed recommendations no longer re-fire the next night. `uq_recs_open_rule`
  only ever prevented duplicate *open* rows; the cooldown in 020 is what makes
  resolving something mean anything.
- The ERP's `active_flag` is not the whole story: `account_deactivations`
  (023) is the rep's own "stop working this account" override, and every
  active-only surface (account list, scoring, missions, coverage) must check
  both. Deactivation never removes *access* — `my_customer_keys()` and
  `has_account_access()` are deliberately untouched, so the rep can still
  open the account and undo it.
- **An MCP token is an identity, not a grant.** The `mcp` Edge Function
  resolves a token to a `user_id` with one `service_role` call and then mints
  a five-minute `authenticated` JWT for that user, so every read it makes goes
  through the same policies the SPA hits. The tempting alternative — read with
  `service_role`, filter by the rep's book in TypeScript — is a second
  implementation of the rules in 010, in a language with no RLS. Nothing in
  `functions/mcp/` may scope by customer; RLS is the only filter.
- **A principal sees their reps' portal use through one function only.**
  The Agency page (20261026180000, fixed by 20261027120000) is otherwise
  RLS like everything else.
  A principal's book is their agency PLUS their own rep code's accounts and
  any explicit grants, so every agency read narrows to the vendor — that
  filter is load-bearing, never security; it can only narrow. Logins and
  other reps' profiles are not rep-readable, so `agency_rep_activity()` is
  a `security definer` that resolves the agency from the EFFECTIVE user's
  `rep_group_vendor_id` (view-as aware) and ignores its argument for anyone
  but an admin. Its definer rights are for logins and profiles only: logged
  actions are counted on the caller's book alone, exactly as the actions
  policy would. `supabase/tests/20261026_agency_overview.sql` is the proof.
- **A goal belongs to the account, not to the rep who typed it.**
  `account_goals` is unique on `(customer_key, period_year)`, so a principal
  and their rep report against the same number and the admin rollup never has
  to pick whose copy counts. `created_by`/`updated_by` record who touched it.
- Goal pace is **seasonal, not straight-line**: `v_account_goal_progress`
  takes the share of the goal that should be in by today from the account's
  own prior-year shape, and only falls back to days-elapsed when there is no
  prior year (`pace_basis` says which). A straight line tells a dealer that
  books its year in the order season that it is behind every June, which
  trains reps to ignore the number.
- `erp.dim_customer.yearly_sales_goal` is **not** replaced by this. The UI
  shows both, because the drift between the ERP's goal and the rep's is the
  interesting part — and it is what an outbound push to Visual would
  reconcile. Nothing in the app writes to `erp.*`.

