/*============================================================================
  20261130_help_usability_refresh.sql — assertions for
    20261130120000_help_usability_refresh.sql
      public.help_articles  getting-started, money-words, sales-intel,
                            connect-claude, portal-vs-tableau-numbers,
                            ask-for-help; new: claude-order-drafts

  Runs in a transaction and ROLLS BACK. Dev only.

      psql "$DATABASE_URL" -f supabase/tests/20261130_help_usability_refresh.sql
      (or: etl/run_sql_guard.py <migration> <this file>, from etl/)

  A clean run prints "ALL HELP USABILITY REFRESH TESTS PASSED".

  Every update is guarded by one line of the seeded wording, so an
  admin-edited article and a second run are both no-ops. The "gone"
  assertions below are also what make a re-run match nothing.
============================================================================*/

begin;

\set ON_ERROR_STOP on

create or replace function pg_temp.assert(p_ok boolean, p_what text)
returns void language plpgsql as $$
begin
  if not coalesce(p_ok, false) then raise exception 'FAILED: %', p_what; end if;
  raise notice 'ok  %', p_what;
end $$;

create or replace function pg_temp.body(p_slug text)
returns text language sql stable as $$
  select body from public.help_articles where slug = p_slug
$$;

create or replace function pg_temp.has_all(p_slug text, p_phrases text[])
returns boolean language sql stable as $$
  select bool_and(position(p in pg_temp.body(p_slug)) > 0) from unnest(p_phrases) p
$$;

create or replace function pg_temp.has_none(p_slug text, p_phrases text[])
returns boolean language sql stable as $$
  select bool_and(position(p in pg_temp.body(p_slug)) = 0) from unnest(p_phrases) p
$$;

--------------------------------------------------------------------------
-- getting-started
--------------------------------------------------------------------------
select pg_temp.assert(
  pg_temp.has_none('getting-started', array['read-only window', 'Nothing you do here changes an order']),
  'getting-started: no "read-only window"');

select pg_temp.assert(
  pg_temp.has_all('getting-started', array[
    'nothing you look at or filter here changes it',
    '[Intel › In stock](/intel/ats)',
    '4. **Find**',
    '## Getting around',
    'A number on it means an answer is waiting']),
  'getting-started: In stock in the morning, Find fourth, Getting around');

-- What 20261028's test pins must survive.
select pg_temp.assert(
  pg_temp.has_all('getting-started', array[
    '## The three-minute morning', '## When is the data current?', '## Signing in on a phone',
    'Invoiced through Oct 27, 2026', 'Stock as of', 'Why the portal and Tableau numbers differ']),
  'getting-started: the rest of the article is intact');

select pg_temp.assert(
  position('## Getting around' in pg_temp.body('getting-started'))
    < position('## When is the data current?' in pg_temp.body('getting-started')),
  'getting-started: Getting around comes before the data section');

--------------------------------------------------------------------------
-- money-words
--------------------------------------------------------------------------
select pg_temp.assert(
  (select title from public.help_articles where slug = 'money-words')
    = 'Revenue, bookings, open orders — three words that are not interchangeable',
  'money-words: the title says open orders');

select pg_temp.assert(
  pg_temp.has_none('money-words', array['sitting in backlog', '*backlog* means lines past their promise date']),
  'money-words: backlog is not defined as past promise any more');

select pg_temp.assert(
  pg_temp.has_all('money-words', array['- **Open orders**', '**Past promise**', '**Shipped value**']),
  'money-words: open orders, past promise and shipped value');

--------------------------------------------------------------------------
-- sales-intel
--------------------------------------------------------------------------
select pg_temp.assert(
  (select title from public.help_articles where slug = 'sales-intel')
    = 'Sales Intel: in stock, SKU sales, open orders, shipments',
  'sales-intel: the title, no ATS');

select pg_temp.assert(
  pg_temp.has_none('sales-intel', array['ATS (available to sell)', 'per-account gaps', 'filter box']),
  'sales-intel: no ATS bullet, no gaps on SKU Sales');

select pg_temp.assert(
  position('ATS' in pg_temp.body('sales-intel')) = 0,
  'sales-intel: the word ATS is gone from the body');

select pg_temp.assert(
  pg_temp.has_all('sales-intel', array['**New to them**', '**Reorders**', 'Who should I call?',
                                       '**Download**', 'It opens on **In stock**']),
  'sales-intel: In stock''s dealer filters, Download, the landing tab');

select pg_temp.assert(
  (with b as (select pg_temp.body('sales-intel') as body)
   select position('- **In stock**' in body) > 0
      and position('- **In stock**' in body) < position('- **SKU Sales**' in body)
      and position('- **SKU Sales**' in body) < position('- **Open orders**' in body)
      and position('- **Open orders**' in body) < position('- **Shipments**' in body)
      and position('- **Shipments**' in body) < position('- **Global**' in body)
      and position('- **Global**' in body) < position('- **Price Lists**' in body)
     from b),
  'sales-intel: the bullets follow the tabs');

--------------------------------------------------------------------------
-- connect-claude
--------------------------------------------------------------------------
select pg_temp.assert(
  pg_temp.has_none('connect-claude', array['read-only', 'shown once', 'Give the token a name']),
  'connect-claude: not the token-only, read-only setup');

select pg_temp.assert(
  pg_temp.has_all('connect-claude', array['**connector address**', '**custom connector**',
                                          '**Approve**', '**draft**',
                                          '/help?article=claude-order-drafts', 'It keeps working']),
  'connect-claude: sign-in steps, drafting, old tokens still work');

--------------------------------------------------------------------------
-- portal-vs-tableau-numbers, ask-for-help
--------------------------------------------------------------------------
select pg_temp.assert(
  pg_temp.has_all('portal-vs-tableau-numbers', array['R01–R09', 'every unit already on an open customer order']),
  'portal-vs-tableau: Available takes off open orders; R01–R09 kept');

select pg_temp.assert(
  (select length(body) - length(replace(body, 'open customer order', '')) = length('open customer order')
     from public.help_articles where slug = 'portal-vs-tableau-numbers'),
  'portal-vs-tableau: the sentence is there once');

select pg_temp.assert(
  pg_temp.has_all('ask-for-help', array['When an answer is waiting', 'beside **Help & support**']),
  'ask-for-help: where the answer-waiting number shows');

--------------------------------------------------------------------------
-- claude-order-drafts
--------------------------------------------------------------------------
select pg_temp.assert(
  (select published and category = 'How to' and sort_order = 65
     from public.help_articles where slug = 'claude-order-drafts'),
  'claude-order-drafts: published under How to');

select pg_temp.assert(
  pg_temp.has_all('claude-order-drafts', array['I''ve reviewed this order and it is correct',
                                               '**Submit**', '**Recall to draft**', 'cannot be submitted']),
  'claude-order-drafts: the acknowledgement as the page words it, Submit, Recall');

-- Readable by a signed-in rep (published + RLS "read published help").
select set_config('request.jwt.claims',
                  json_build_object('sub', gen_random_uuid(), 'role', 'authenticated')::text, true);
set local role authenticated;

select pg_temp.assert(
  (select count(*) from public.help_articles where slug = 'claude-order-drafts') = 1,
  'authenticated can read the new article');

reset role;

do $$ begin raise notice 'ALL HELP USABILITY REFRESH TESTS PASSED'; end $$;

rollback;
