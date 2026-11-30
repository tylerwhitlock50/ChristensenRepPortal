/*============================================================================
  20261130120000_help_usability_refresh.sql — Help says what the screens say
  now.

  Why
  ---
  The usage review (Admin › Usage, Nov 16–30) and the reps' replies found
  the starter articles describing screens that have since changed:
    getting-started  calls the portal "a read-only window" and its morning
                     routine skips In stock, the most-used page.
    money-words      defines *backlog* as past-promise lines; there is no
                     Backlog tab any more, the screens say Open orders and
                     Past promise.
    sales-intel      says "ATS" (reps read "In stock"), puts the per-dealer
                     gaps on SKU Sales (they live on In stock: New to them /
                     Reorders), and has no Shipments or Download.
    connect-claude   describes only the old token setup and calls Claude
                     read-only; Connect Claude now leads with sign-in, and
                     Claude can draft orders that the rep reviews and submits.
  The same frontend release makes Intel open on In stock, adds a Back link
  to accounts, orders and Help, and puts a number on the header's "?" when
  an answer is waiting; getting-started and ask-for-help say so. Apply after
  that release is live.

  What
  ----
  Guarded replace()s, each matching ONE line of the seeded wording, so:
    - an article an admin has rewritten in Admin › Support keeps its words;
    - a re-run changes nothing (the old line is gone after the first);
    - single lines only: the ETL box is Windows and admins edit in the
      browser, so a match across a line break is not reliable.
  One new article, claude-order-drafts, insert … on conflict do nothing.
  The phrases older tests pin (20261027, 20261028) are kept.

  Guarded by tests/20261130_help_usability_refresh.sql.
============================================================================*/

/* ---- getting-started --------------------------------------------------- */
update public.help_articles
   set body = replace(
         body,
         $old$The Rep Portal is a read-only window onto your territory: what shipped, what is on order, what is owed, and where the opportunities are. Nothing you do here changes an order in the ERP.$old$,
         $new$The Rep Portal shows your territory: what is in stock, what is on order, what shipped, and where the opportunities are. The figures come from the ERP, and nothing you look at or filter here changes it. If ordering is switched on for you, an order you submit goes to inside sales, who enter it in the ERP.$new$)
 where slug = 'getting-started'
   and position($old$The Rep Portal is a read-only window onto your territory:$old$ in body) > 0;

-- The morning: In stock second, Find moves to fourth. Both old lines must
-- still be there, or the list was rewritten and is left alone.
update public.help_articles
   set body = replace(
         replace(
           body,
           $old$2. **Find** — the fastest way to answer "where's my order?" when a dealer calls.$old$,
           $new$2. **[Intel › In stock](/intel/ats)** — what you can sell today. Pick an account in *Filter for one account* to see what is new to them, or what they reorder.$new$),
         $old$3. **Accounts** — every account in your book, sorted by what matters. Tap one for the full picture.$old$,
         $new$3. **Accounts** — every account in your book, sorted by what matters. Tap one for the full picture.
4. **Find** — the fastest way to answer "where's my order?" when a dealer calls.$new$)
 where slug = 'getting-started'
   and position($old$2. **Find** — the fastest way to answer "where's my order?" when a dealer calls.$old$ in body) > 0
   and position($old$3. **Accounts** — every account in your book, sorted by what matters. Tap one for the full picture.$old$ in body) > 0;

update public.help_articles
   set body = replace(
         body,
         $old$## When is the data current?$old$,
         $new$## Getting around

**Back** takes you to the list you came from, with the same search and filters. Account pages, orders and Help also have a **Back** link at the top, handy in the home-screen app on an iPhone, which has no Back button.

Tap **?** at the top of any screen for these guides and to ask a question. A number on it means an answer is waiting for you.

## When is the data current?$new$)
 where slug = 'getting-started'
   and position($old$## Getting around$old$ in body) = 0
   and position($old$## When is the data current?$old$ in body) > 0;

/* ---- money-words ------------------------------------------------------- */
update public.help_articles
   set title = 'Revenue, bookings, open orders — three words that are not interchangeable'
 where slug = 'money-words'
   and title = 'Revenue, bookings, backlog — three words that are not interchangeable';

update public.help_articles
   set body = replace(
         replace(
           body,
           $old$- **Backlog** — the unshipped remainder of open orders. Money owed to you, not earned. On the portal, *backlog* means lines past their promise date; *open orders* means everything still owed.$old$,
           $new$- **Open orders** — the unshipped remainder of orders placed. Money owed to you, not earned. **Past promise** is the part of open orders already past its promise date. You may hear open orders called *backlog*; the portal says open orders.$new$),
         $old$the gap is usually sitting in backlog.$old$,
         $new$the gap is usually an order that has not shipped yet.$new$)
 where slug = 'money-words'
   and position($old$On the portal, *backlog* means lines past their promise date;$old$ in body) > 0;

update public.help_articles
   set body = replace(
         body,
         $old$Every dollar figure on the portal is one of three things. They are never added together.$old$,
         $new$Nearly every dollar figure on the portal is one of three things, and they are never added together. The other one is **Shipped value** on Intel › Shipments: what a packlist shipped, which becomes revenue once it is invoiced.$new$)
 where slug = 'money-words'
   and position($old$Every dollar figure on the portal is one of three things.$old$ in body) > 0;

/* ---- sales-intel ------------------------------------------------------- */
update public.help_articles
   set title = 'Sales Intel: in stock, SKU sales, open orders, shipments'
 where slug = 'sales-intel'
   and title in ('Sales Intel: SKU sales, open orders, ATS, global',
                 'Sales Intel: SKU sales, backlog, ATS, global');

-- The tabs in their new order: In stock, SKU Sales, Open orders, Shipments,
-- Global, Price Lists. Both old lines must still be there.
update public.help_articles
   set body = replace(
         replace(
           body,
           $old$- **SKU Sales** — best sellers across your book, and per-account gaps. Pick one account to see what they are missing compared with similar dealers.$old$,
           $new$- **In stock** — what you can sell today, company-wide, in units. **Available** is rack stock less every unit already on an open order, so it is the number to promise from. It opens on guns only, grouped by family. Pick an account in *Filter for one account*, then **New to them** (guns in stock that 4 or more dealers carry and they have never bought) or **Reorders** (what they have bought before). **Who should I call?** on a row lists dealers in your book to offer it to.
- **SKU Sales** — what your book bought, by SKU: this year so far, and all of last year. **By account** shows one dealer's history.$new$),
         $old$- **ATS (available to sell)** — what is in stock right now, in units. A quick check before you promise a delivery.$old$,
         $new$- **Shipments** — every packlist in your book for a date range, with tracking and whether it has been invoiced yet. The dollars are shipped value, not revenue.$new$)
 where slug = 'sales-intel'
   and position($old$- **SKU Sales** — best sellers across your book, and per-account gaps.$old$ in body) > 0
   and position($old$- **ATS (available to sell)** — what is in stock right now, in units.$old$ in body) > 0;

update public.help_articles
   set body = replace(
         body,
         $old$**Intel** in the nav bar holds the territory-wide views.$old$,
         $new$**Intel** in the nav bar holds the territory-wide views. It opens on **In stock**, the page reps use most.$new$)
 where slug = 'sales-intel'
   and position($old$**Intel** in the nav bar holds the territory-wide views.$old$ in body) > 0
   and position($old$It opens on **In stock**$old$ in body) = 0;

update public.help_articles
   set body = replace(
         body,
         $old$Every grid has a filter box; try a chambering or a family name, not just a SKU.$old$,
         $new$Every list has a search box; try a chambering or a family name, not just a SKU. **Download** at the top of a list saves the rows on screen to Excel or CSV, with your filters listed at the top of the sheet.$new$)
 where slug = 'sales-intel'
   and position($old$Every grid has a filter box;$old$ in body) > 0;

/* ---- connect-claude ---------------------------------------------------- */
update public.help_articles
   set body = replace(
         replace(
           replace(
             replace(
               body,
               $old$The account menu (your initials, top right) has **Connect Claude**. It creates a personal token that lets Claude read your territory data — only your accounts, read-only.$old$,
               $new$The account menu (your initials, top right) has **Connect Claude**. Connect once and you can ask Claude about your book in plain English. Claude sees exactly the accounts you see in the portal, nothing more.$new$),
             $old$2. Give the token a name (the device you will use it on) and create it.$old$,
             $new$2. Copy the **connector address** and add it in Claude as a **custom connector**. On a Team or Enterprise plan an owner may have added it already; then you only press **Connect**.$new$),
           $old$3. Copy the token now — it is shown once. Follow the on-page instructions to add it to Claude.$old$,
           $new$3. Claude opens the portal and asks you to approve. Sign in if asked, check it says Claude, and press **Approve**.$new$),
         $old$Lost a token? Revoke it on the same page and create a new one.$old$,
         $new$If ordering through Claude is switched on for you, Claude can also **draft** an order. It cannot submit one: the draft waits under **Orders** for you to check and submit. See [Checking an order Claude drafted](/help?article=claude-order-drafts).

Connected with a token before sign-in was offered? It keeps working. Revoke tokens you no longer use on the same page.$new$)
 where slug = 'connect-claude'
   and position($old$It creates a personal token that lets Claude read your territory data$old$ in body) > 0;

/* ---- portal-vs-tableau-numbers ----------------------------------------- */
update public.help_articles
   set body = replace(
         body,
         $old$In stock counts only sellable rack stock: SHIPPING locations R01–R09. Staging, components, international and stage locations are reserved and do not count.$old$,
         $new$In stock counts only sellable rack stock: SHIPPING locations R01–R09. Staging, components, international and stage locations are reserved and do not count. **Available** also takes off every unit already on an open customer order, so it reads lower than a stock report that does not. That is deliberate: it is the number you can promise.$new$)
 where slug = 'portal-vs-tableau-numbers'
   and position($old$In stock counts only sellable rack stock: SHIPPING locations R01–R09.$old$ in body) > 0
   and position($old$open customer order$old$ in body) = 0;

/* ---- ask-for-help ------------------------------------------------------ */
update public.help_articles
   set body = replace(
         body,
         $old$Your questions and their answers stay under **Your questions** on this page — you will see the reply here, and you can follow up in the same thread.$old$,
         $new$Your questions and their answers stay under **Your questions** on this page — you will see the reply here, and you can follow up in the same thread. When an answer is waiting, a number shows on the **?** at the top of the screen and beside **Help & support** in the account menu.$new$)
 where slug = 'ask-for-help'
   and position($old$Your questions and their answers stay under **Your questions** on this page$old$ in body) > 0
   and position($old$When an answer is waiting$old$ in body) = 0;

/* ---- claude-order-drafts (new) ------------------------------------------
   Checked against the order page (OrderDetailView.vue) and its Claude review
   block (McpDraftReview.vue): the review box, the acknowledgement's exact
   words, Submit, Recall to draft, test drafts. No hand-entry article yet:
   the order writer changes in the next round. */
insert into public.help_articles (slug, title, summary, category, sort_order, published, body)
values (
  'claude-order-drafts',
  'Checking an order Claude drafted',
  'Open the draft, check it, tick the box, submit.',
  'How to',
  65,
  true,
  $md$Claude can draft an order for you, but only you can send it. Claude gives you a link to the draft; it is also under **Orders** in the nav bar.

1. Open the draft. The box at the top says Claude wrote it, and lists anything it flagged.
2. Check the account, the ship-to, every product and quantity, and the customer's PO number.
3. Something wrong? Ask Claude to fix the draft, or change it here.
4. Tick **I've reviewed this order and it is correct**, then press **Submit**.

A submitted order goes to inside sales, who enter it in the ERP. Until they do, **Recall to draft** takes it back. A draft marked as a test cannot be submitted.$md$
)
on conflict (slug) do nothing;
