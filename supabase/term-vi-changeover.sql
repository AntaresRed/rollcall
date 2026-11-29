-- ============================================================
-- One-shot: PGP2 (cohort 2027) moves from Term V to Term VI.
--
-- A saved class row is not tied to a term. Term V's rows stopped showing and
-- alerting only because their dates fell outside the current term; the moment
-- Term VI is published, its calendar covers them again, and every second year
-- would see last term's courses on Today and get alerts for them from 30 Nov.
-- With rows still saved, nobody is sent to the course picker either.
--
-- So this deletes the cohort's Term V rows, and each student lands on the
-- Term VI course picker next time they open the app, as on first run.
--
-- A row counts as Term V when it was saved BEFORE the Term VI catalogue was
-- published and its course code is not a Term VI one. Both come from the
-- published catalogue itself, so nothing here is a hand-typed course list, and
-- a student who has already picked Term VI keeps those rows. (Term VI's codes
-- were built to avoid every Term V code, so the two can't be confused.)
--
-- What goes with a deleted row (schema.sql's foreign keys):
--   session_overrides  deleted  — Term V reschedules, all in the past
--   alert_log          deleted  — which alerts were sent, no longer needed
--   attendance         KEPT     — class_id becomes null; the mark keeps its
--                                 subject, date and time. Term VI's numbers
--                                 start on 30 Nov, so Term V marks don't count.
-- It cannot be undone except from a backup.
--
-- Run it AFTER publishing Term VI from the admin screen, and on the same day:
-- STEP 2 refuses to run until Term VI is the cohort's current term. Published
-- before 30 Nov, nothing alerts in between, since no day before term start is
-- in session. Safe to run more than once — a second run finds nothing.
--
-- Run STEP 1 and read it. Run STEP 2 when it looks right.
-- ============================================================


-- ---------- STEP 1: what would go (changes nothing) ----------
with t6 as (
  select payload, published_at
    from public.catalogues
   where is_published and cohort_year = 2027
     and payload ->> 'term' = 'TERM-VI: AY 2026-2027'
), t6_codes as (
  select c ->> 'code' as code from t6, jsonb_array_elements(t6.payload -> 'courses') c
), stale as (
  select cl.*
    from public.classes cl
    join public.profiles p on p.id = cl.user_id and p.cohort_year = 2027
   where cl.created_at < (select published_at from t6)
     -- A row with no code at all is from before the catalogue picker, so
     -- older still: it goes too.
     and not exists (select 1 from t6_codes k where k.code = cl.course_code)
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

-- Expect: Term V's courses only (Logistics and Supply Chain Management,
-- Bank Management, ...), and none of Term VI's. No rows at all means Term VI
-- isn't published yet — the date filter has nothing to compare against.
--
-- And how many second years this leaves with nothing saved, i.e. who will see
-- the picker (everyone, unless someone has already picked Term VI):
--   select count(*) from public.profiles p where p.cohort_year = 2027;


-- ---------- STEP 2: delete them ----------
do $$
declare
  published timestamptz;
  gone      int;
begin
  -- Only once Term VI is live for this cohort: the publish time is what
  -- separates last term's rows from anything picked for this one.
  select published_at into published
    from public.catalogues
   where is_published and cohort_year = 2027
     and payload ->> 'term' = 'TERM-VI: AY 2026-2027';
  if published is null then
    raise exception 'Term VI is not the published catalogue for cohort 2027. '
                    'Publish it from the admin screen first.';
  end if;
  if not exists (select 1 from public.terms
                  where cohort_year = 2027 and is_current
                    and label = 'TERM-VI: AY 2026-2027') then
    raise exception 'Term VI is published but is not the current term for 2027; '
                    'check public.terms before deleting anything.';
  end if;

  delete from public.classes cl
   using public.profiles p
   where p.id = cl.user_id and p.cohort_year = 2027
     and cl.created_at < published
     and not exists (
       select 1
         from public.catalogues k, jsonb_array_elements(k.payload -> 'courses') c
        where k.is_published and k.cohort_year = 2027
          and k.payload ->> 'term' = 'TERM-VI: AY 2026-2027'
          and c ->> 'code' = cl.course_code);
  get diagnostics gone = row_count;
  raise notice 'deleted % Term V class rows', gone;
end $$;


-- ---------- Check it landed ----------
-- Nothing older than the Term VI publish is left for 2027 (expect 0):
--   select count(*) from public.classes cl
--     join public.profiles p on p.id = cl.user_id and p.cohort_year = 2027
--    where cl.created_at < (select published_at from public.catalogues
--                            where is_published and cohort_year = 2027);
