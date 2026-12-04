-- =====================================================================
--  Roof Plumber trade + mis-filed trade placeholders
--  Prepared 2026-12-04 (Spiro's request: "Roof Plumber missing from Trade",
--  "some trades are in the contractor section").
--
--  Run in the Supabase SQL editor, in order. SHARED DATABASE — CH Tracker
--  uses public.dm_contractors too — so everything here is either additive
--  (one new row) or a single boolean-flag flip, and every write has its UNDO
--  written beside it. NOTHING is deleted. Run STEP 0 first and read what it
--  returns before running any write.
--
--  Background: a "Trade" in the app (Painter, Carpenter, Plumber, …) is just a
--  row in public.dm_contractors with is_trade_placeholder = true. The app only
--  READS that flag — it never writes it — which is why these two fixes have to
--  be done here rather than in the app. "Roof Plumber missing" = no such row
--  exists for it. "Trades in the contractor section" = a row that should have
--  is_trade_placeholder = true has it false (so it lists under Contractors).
-- =====================================================================


-- ---------------------------------------------------------------------
-- STEP 0 — DIAGNOSE (read-only). Run these three on their own, first.
-- ---------------------------------------------------------------------

-- 0a. Everything the app shows under "Trades" today:
select id, legacy_id, name, is_active, is_shared
from public.dm_contractors
where is_trade_placeholder is true
order by name;

-- 0b. Is a Roof Plumber trade already there? (expect 0 rows if it's missing)
select id, name, is_trade_placeholder
from public.dm_contractors
where lower(name) like '%roof plumb%';

-- 0c. Real contractors whose NAME is a bare trade word — the candidates that
--     may belong under "Trades" rather than "Contractors". Read-only; it
--     changes nothing. Decide per row whether it is genuinely a trade
--     placeholder before flipping it in STEP 2.
select id, legacy_id, name, is_trade_placeholder
from public.dm_contractors
where is_trade_placeholder is not true
  and name ~* '^(painter|carpenter|cleaner|caulker|plumber|roof ?plumber|electrician|bricklayer|brick cleaner|site cleaner|renderer|tiler|plasterer|glazier|waterproofer|landscaper|concreter|drainer|supervisor)$'
order by name;


-- ---------------------------------------------------------------------
-- STEP 1 — ADD the "Roof Plumber" trade placeholder (idempotent).
--   Inserts one row ONLY if a Roof Plumber trade isn't already present.
--   It borrows the workspace of the existing trade placeholders, and leaves
--   legacy_id NULL on purpose — the app derives a stable id for a NULL
--   legacy_id, so there is no legacy-id collision to worry about.
-- ---------------------------------------------------------------------
insert into public.dm_contractors (workspace_id, name, is_trade_placeholder, is_shared, is_active)
select p.workspace_id, 'Roof Plumber', true, true, true
from (
  select workspace_id from public.dm_contractors
  where is_trade_placeholder is true
  limit 1
) p
where not exists (
  select 1 from public.dm_contractors
  where is_trade_placeholder is true and lower(name) = 'roof plumber'
);
-- Confirm it landed (expect 1 row):
--   select id, legacy_id, name, is_trade_placeholder, is_active
--   from public.dm_contractors
--   where is_trade_placeholder is true and lower(name) = 'roof plumber';
--
-- UNDO STEP 1 (only while nothing is assigned to it — check the count first):
--   select count(*) from public.dm_defects d
--   join public.dm_contractors c on c.id = d.contractor_id
--   where c.is_trade_placeholder is true and lower(c.name) = 'roof plumber';
--   -- if that count is 0:
--   delete from public.dm_contractors
--   where is_trade_placeholder is true and lower(name) = 'roof plumber';


-- ---------------------------------------------------------------------
-- STEP 2 — MOVE mis-filed trades into the "Trades" section, SAFELY.
--
--   Rather than ask you to type names, this targets only rows whose name is
--   EXACTLY one of the app's known trade words (a contractor literally called
--   "Bricklayer", "Renderer", …) AND that isn't already a trade. A real
--   company ("ARV Plumbing", "Costas Plumbing") is NOT a bare trade word, so
--   it is left alone. Edit the list below if your trade words differ.
--
--   2a PREVIEW first — this SELECT shows exactly what 2b will change. If a row
--   here is actually a real company, delete its word from the list in 2b.
-- ---------------------------------------------------------------------
with trade_words(w) as (values
  ('painter'),('carpenter'),('cleaner'),('caulker'),('supervisor'),('plumber'),
  ('roof plumber'),('electrician'),('bricklayer'),('brick cleaner'),
  ('site cleaner'),('renderer'),('tiler'),('plasterer'),('glazier'),
  ('waterproofer'),('landscaper'),('concreter'),('drainer')
)
select c.id, c.legacy_id, c.name
from public.dm_contractors c
join trade_words t on lower(trim(c.name)) = t.w
where c.is_trade_placeholder is not true
  and lower(trim(c.name)) not in (
    select lower(trim(name)) from public.dm_contractors where is_trade_placeholder is true
  )
order by c.name;

-- 2b APPLY — same WHERE as the preview, so it flips exactly those rows. The
--    "not in (existing placeholders)" guard means it never creates a duplicate
--    trade. Returns the number of rows moved.
update public.dm_contractors c
set is_trade_placeholder = true
where c.is_trade_placeholder is not true
  and lower(trim(c.name)) in (
    'painter','carpenter','cleaner','caulker','supervisor','plumber','roof plumber',
    'electrician','bricklayer','brick cleaner','site cleaner','renderer','tiler',
    'plasterer','glazier','waterproofer','landscaper','concreter','drainer'
  )
  and lower(trim(c.name)) not in (
    select lower(trim(name)) from public.dm_contractors where is_trade_placeholder is true
  );
-- UNDO STEP 2 (put any you flipped back under Contractors — name them):
--   update public.dm_contractors set is_trade_placeholder = false
--   where is_trade_placeholder is true and name in ('Bricklayer', 'Renderer');  -- etc.

-- The reverse case — a real sub wrongly flagged as a Trade (it showed up in
-- STEP 0a but is actually a company) — is the same flip the other way:
-- update public.dm_contractors
-- set is_trade_placeholder = false
-- where is_trade_placeholder is true and name = 'EXACT COMPANY NAME';


-- ---------------------------------------------------------------------
-- After running: reopen the app and pull to refresh. The new "Roof Plumber"
-- trade and any moved rows appear under Settings → the Trades list, and are
-- selectable when assigning a defect by trade. (The app's report-import rules
-- already map roof/gutter/fascia/flashing wording to "Roof Plumber", so those
-- imports can now land on a real trade.)
-- =====================================================================
