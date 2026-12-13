-- ============================================================
-- One-shot: PGP1 (cohort 2028) moves from Term II to Term III.
--
-- The same changeover as term-vi-changeover.sql did for the second years. A
-- saved class row is not tied to a term: Term II's rows stopped showing and
-- alerting only because their dates fell outside the current term. Once
-- Term III is published its calendar covers them again, and every first year
-- would see last term's courses and get alerts for them from 14 Dec.
--
-- So this deletes the cohort's Term II rows. Since 2026-11-29 picking is
-- optional, so a student whose rows are cleared lands on Today with a "Pick
-- your section" reminder rather than a forced picker.
--
-- A row counts as Term II when it was saved BEFORE the Term III catalogue was
-- published and its course is not a Term III one. A course is its code AND
-- its name: OM-107 was Term II's "Quantitative Methods for Managing Risk" and
-- is Term III's "Operations Management", so the code alone would keep last
-- term's rows. Both come from the published catalogue itself, and a student
-- who has already picked a Term III section keeps those rows.
--
-- What goes with a deleted row (schema.sql's foreign keys):
--   session_overrides  deleted  — Term II reschedules, all in the past
--   alert_log          deleted  — which alerts were sent, no longer needed
--   attendance         KEPT     — class_id becomes null; the mark keeps its
--                                 subject, date and time. Term III's numbers
--                                 start on 14 Dec, so Term II marks don't count.
-- It cannot be undone except from a backup.
--
-- Run it AFTER publishing Term III from the admin screen, and on the same
-- day. STEP 2 refuses to run until Term III is the cohort's current term.
-- Published before 14 Dec, nothing alerts in between, since no day before
-- term start is in session. Safe to run more than once.
--
-- Supabase's SQL Editor doesn't show STEP 2's notice; it says "Success". The
-- check at the bottom says what happened.
--
-- Run STEP 1 and read it. Run STEP 2 when it looks right.
-- ============================================================


-- ---------- STEP 1: what would go (changes nothing) ----------
with t3 as (
  select payload, published_at
    from public.catalogues
   where is_published and cohort_year = 2028
     and payload ->> 'term' = 'TERM-III: AY 2026-2027'
), t3_courses as (
  select c ->> 'code' as code, c ->> 'name' as name
    from t3, jsonb_array_elements(t3.payload -> 'courses') c
), stale as (
  select cl.*
    from public.classes cl
    join public.profiles p on p.id = cl.user_id and p.cohort_year = 2028
   where cl.created_at < (select published_at from t3)
     -- A row with no code at all is from before the catalogue picker, so
     -- older still: it goes too.
     and not exists (select 1 from t3_courses k
                      where k.code = cl.course_code and k.name = cl.subject)
)
select coalesce(s.course_code, '(no code)')                     as course_code,
       s.subject,
       count(distinct s.user_id)                                as students,
       count(*)                                                 as class_rows,
       (select count(*) from public.session_overrides o
         where o.class_id in (select id from stale x
                               where x.course_code is not distinct from s.course_code
                                 and x.subject = s.subject))    as overrides_deleted,
       (select count(*) from public.attendance a
         where a.class_id in (select id from stale x
                               where x.course_code is not distinct from s.course_code
                                 and x.subject = s.subject))    as marks_unlinked
  from stale s
 group by s.course_code, s.subject
 order by s.subject;

-- Expect: Term II's courses only (Macroeconomics, Operations Research,
-- Transformative Digital Technologies, Quantitative Methods for Managing
-- Risk, ...), and none of Term III's. No rows at all means Term III isn't
-- published yet.


-- ---------- STEP 2: delete them ----------
do $$
declare
  published timestamptz;
  gone      int;
begin
  -- Only once Term III is live for this cohort: the publish time is what
  -- separates last term's rows from anything picked for this one.
  select published_at into published
    from public.catalogues
   where is_published and cohort_year = 2028
     and payload ->> 'term' = 'TERM-III: AY 2026-2027';
  if published is null then
    raise exception 'Term III is not the published catalogue for cohort 2028. '
                    'Publish it from the admin screen first.';
  end if;
  if not exists (select 1 from public.terms
                  where cohort_year = 2028 and is_current
                    and label = 'TERM-III: AY 2026-2027') then
    raise exception 'Term III is published but is not the current term for 2028; '
                    'check public.terms before deleting anything.';
  end if;

  delete from public.classes cl
   using public.profiles p
   where p.id = cl.user_id and p.cohort_year = 2028
     and cl.created_at < published
     and not exists (
       select 1
         from public.catalogues k, jsonb_array_elements(k.payload -> 'courses') c
        where k.is_published and k.cohort_year = 2028
          and k.payload ->> 'term' = 'TERM-III: AY 2026-2027'
          and c ->> 'code' = cl.course_code
          and c ->> 'name' = cl.subject);
  get diagnostics gone = row_count;
  raise notice 'deleted % Term II class rows', gone;
end $$;


-- ---------- Check it landed ----------
-- 1. Nothing from before the Term III publish that isn't a Term III course is
--    left for 2028 (expect 0). Re-running STEP 1 should also return no rows.
--   select count(*) from public.classes cl
--     join public.profiles p on p.id = cl.user_id and p.cohort_year = 2028
--    where cl.created_at < (select published_at from public.catalogues
--                            where is_published and cohort_year = 2028)
--      and not exists (
--        select 1 from public.catalogues k, jsonb_array_elements(k.payload -> 'courses') c
--         where k.is_published and k.cohort_year = 2028
--           and c ->> 'code' = cl.course_code and c ->> 'name' = cl.subject);
--
-- 2. Term III is the one current term for 2028:
--   select label, term_start, term_end, is_current from public.terms
--    where cohort_year = 2028 order by term_start;
