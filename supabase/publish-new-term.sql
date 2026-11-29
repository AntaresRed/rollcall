-- ============================================================
-- Fix: publishing a NEW term failed with
--   duplicate key value violates unique constraint "terms_one_current_per_cohort"
--
-- publish_catalogue created the new term already marked current, and only
-- then stepped the cohort's old term down. The unique index allows one
-- current term per cohort, so the insert failed. Every publish before Term VI
-- re-published a term that already existed, which is why it never showed.
--
-- The function now steps the old term down first. It also returns the fields
-- the admin screen's confirmation reads, which had come back blank on every
-- publish since pgp1-cohorts.sql. Otherwise it is the same function as in
-- pgp1-cohorts.sql, which carries both fixes too.
--
-- The failed publish rolled back whole: Term V is still current and still
-- published, and no class row was touched. Run this, then press Publish again.
-- Already published Term VI with it? Running it again only fixes the message.
-- Safe to run more than once.
-- ============================================================

create or replace function public.publish_catalogue(p_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  cat        public.catalogues;
  cal        jsonb;
  term       public.terms;
  cohort     int;
  rows_fixed int := 0;
  brk        jsonb;
begin
  if not public.is_admin() then
    raise exception 'Only an administrator can publish a schedule.'
      using errcode = '42501';
  end if;

  select * into cat from public.catalogues where id = p_id;
  if cat.id is null then
    raise exception 'No such catalogue: %', p_id;
  end if;

  cal := cat.payload -> 'calendar';
  if cal is null or cal ->> 'term_start' is null or cal ->> 'term_end' is null then
    raise exception 'That catalogue has no usable calendar block; refusing to publish.';
  end if;

  -- The payload names its own cohort; the row's column is the fallback for a
  -- catalogue uploaded before this migration.
  cohort := coalesce((cat.payload ->> 'cohort_year')::int, cat.cohort_year);
  if cohort is null then
    raise exception
      'That catalogue does not say which cohort it is for. Rebuild it, or set '
      'catalogues.cohort_year on this row before publishing.';
  end if;
  update public.catalogues set cohort_year = cohort where id = p_id;

  -- ----- the term itself -----
  -- Matched on label AND cohort: two years can run a term with the same label
  -- in different years, and one must never edit the other's dates.
  select * into term
    from public.terms
   where label = coalesce(cat.payload ->> 'term', cat.label)
     and cohort_year is not distinct from cohort;

  -- Only this cohort's other terms step down — and BEFORE this one is made
  -- current. terms_one_current_per_cohort allows one current term per cohort,
  -- so inserting the new term as current while last term still was failed the
  -- first real changeover (Term V -> VI, 2026-11-29). Every earlier publish
  -- had re-published a term that already existed, so the order never showed.
  update public.terms
     set is_current = false
   where is_current
     and cohort_year is not distinct from cohort
     and id is distinct from term.id;

  if term.id is null then
    insert into public.terms (label, term_start, pre_mid_end, post_mid_start,
                              term_end, is_current, cohort_year)
    values (
      coalesce(cat.payload ->> 'term', cat.label),
      (cal ->> 'term_start')::date,
      (cal ->> 'pre_mid_end')::date,
      (cal ->> 'post_mid_start')::date,
      (cal ->> 'term_end')::date,
      true,
      cohort
    )
    returning * into term;
  else
    update public.terms
       set term_start     = (cal ->> 'term_start')::date,
           pre_mid_end    = (cal ->> 'pre_mid_end')::date,
           post_mid_start = (cal ->> 'post_mid_start')::date,
           term_end       = (cal ->> 'term_end')::date,
           is_current     = true
     where id = term.id
    returning * into term;
  end if;

  -- ----- its breaks -----
  delete from public.term_breaks where term_id = term.id;
  for brk in select * from jsonb_array_elements(coalesce(cal -> 'breaks', '[]'::jsonb))
  loop
    insert into public.term_breaks (term_id, label, from_date, to_date, note)
    values (
      term.id,
      coalesce(brk ->> 'label', 'No classes'),
      (brk ->> 'from')::date,
      (brk ->> 'to')::date,
      brk ->> 'note'
    );
  end loop;

  -- ----- bring saved student rows back in line -----
  -- Unchanged in spirit: matched on (course_code, section, day_of_week,
  -- start_time), no row created, none deleted, `muted` never touched. The room
  -- now prefers the meeting's own, falling back to the course-level venue.
  with meetings as (
    select distinct
      c ->> 'code'                                            as course_code,
      s.key                                                   as section,
      (m ->> 'day')::int                                      as day_of_week,
      (m ->> 'start')::time                                   as start_time,
      (m ->> 'end')::time                                     as end_time,
      coalesce(m ->> 'phase', c ->> 'phase', 'full')           as term_phase,
      coalesce((c ->> 'credits')::numeric, 3.0)               as credits,
      coalesce((c ->> 'total_classes')::int, 20)              as total_classes,
      coalesce((c ->> 'min_pct')::int, 75)                    as min_pct,
      coalesce(nullif(m ->> 'room', ''), nullif(c ->> 'venue', '')) as room
    from jsonb_array_elements(cat.payload -> 'courses') c
    cross join lateral jsonb_each(c -> 'sections') s(key, value)
    cross join lateral jsonb_array_elements(s.value) m
  )
  update public.classes cl
     set term_phase    = mt.term_phase,
         credits       = mt.credits,
         total_classes = mt.total_classes,
         min_pct       = mt.min_pct,
         room          = mt.room,
         end_time      = coalesce(mt.end_time, cl.end_time)
    from meetings mt
   where mt.course_code = cl.course_code
     and mt.section     = cl.section
     and mt.day_of_week = cl.day_of_week
     and mt.start_time  = cl.start_time
     -- Only this cohort's students. A course code is not guaranteed unique
     -- across two curricula, and one year's catalogue must never rewrite the
     -- other year's saved rows.
     and exists (
       select 1 from public.profiles p
        where p.id = cl.user_id and p.cohort_year is not distinct from cohort
     )
     and (cl.term_phase    is distinct from mt.term_phase
       or cl.credits       is distinct from mt.credits
       or cl.total_classes is distinct from mt.total_classes
       or cl.min_pct       is distinct from mt.min_pct
       or cl.room          is distinct from mt.room
       or cl.end_time      is distinct from coalesce(mt.end_time, cl.end_time));
  get diagnostics rows_fixed = row_count;

  -- ----- flip the flag last -----
  update public.catalogues
     set is_published = false, published_at = null
   where is_published
     and cohort_year is not distinct from cohort
     and id <> p_id;

  update public.catalogues
     set is_published = true, published_at = now()
   where id = p_id;

  -- The first five are what ScheduleAdmin's confirmation reads. This version
  -- once returned only the last four, and the screen printed
  -- "Published . courses, break periods, to . undefined ..." on every
  -- publish, success included.
  return jsonb_build_object(
    'term',           term.label,
    'term_start',     term.term_start,
    'term_end',       term.term_end,
    'breaks',         jsonb_array_length(coalesce(cal -> 'breaks', '[]'::jsonb)),
    'courses',        jsonb_array_length(coalesce(cat.payload -> 'courses', '[]'::jsonb)),
    'rows_realigned', rows_fixed,
    'term_id',        term.id,
    'term_label',     term.label,
    'cohort_year',    cohort,
    'rows_fixed',     rows_fixed
  );
end $$;

revoke all on function public.publish_catalogue(uuid) from public;
grant execute on function public.publish_catalogue(uuid) to authenticated;


-- ---------- Check it landed (after publishing again) ----------
-- One current term for 2027, and it is Term VI:
--   select label, term_start, term_end, is_current from public.terms
--    where cohort_year = 2027 order by term_start;
