-- ============================================================
-- Retire what graduated batches no longer use.
--
-- A batch graduates on 1 May of its graduating year (the class of 2027 on
-- 1 May 2027) — the same date as GRADUATED_FROM in src/lib/api.js and
-- send-class-alerts, which test/logic.mjs checks. From that day the app
-- already shows a graduate a note in place of the timetable and attendance,
-- and the alert sender skips them. This removes the rows behind those
-- features, so nothing is left that could come back:
--
--   classes            their saved courses. Deleting these also removes, by
--                      cascade, their session_overrides (backed up below)
--                      and their alert_log (which alerts went out — history
--                      only, not backed up).
--   push_subscriptions their phones' alert registrations. Without one, a
--                      graduate gets no announcements from send-broadcasts
--                      either. The app no longer offers to turn alerts on.
--   olt_credentials    a remembered OLT password (testers only). Not backed
--                      up: a sealed password nobody will use again is not
--                      worth keeping a second copy of.
--
-- Kept, untouched: attendance (their record; its class_id is set to null by
-- the foreign key, and the app matches marks by subject, date and time
-- anyway), olt_attendance (OLT's copy of that record), profiles, and the
-- account itself. Mess menus, directories and the rest need none of the above.
--
-- Run STEP 1 and read it. Run STEP 2 when it looks right. Safe to re-run
-- every year: each graduating batch is picked up from its own 1 May.
-- ============================================================


-- ---------- STEP 1: who it would touch (changes nothing) ----------
select u.email,
       p.cohort_year,
       (select count(*) from public.classes c where c.user_id = p.id)            as saved_classes,
       (select count(*) from public.session_overrides o where o.user_id = p.id)  as schedule_changes,
       (select count(*) from public.push_subscriptions s where s.user_id = p.id) as phones_with_alerts,
       exists (select 1 from public.olt_credentials k where k.user_id = p.id)    as olt_password_saved
  from public.profiles p
  join auth.users u on u.id = p.id
 where p.cohort_year is not null
   and make_date(p.cohort_year, 5, 1) <= (now() at time zone 'Asia/Kolkata')::date
 order by p.cohort_year, u.email;


-- ---------- STEP 2: back up, then remove ----------
-- All of it together. The backups come first so STEP 3 can undo this.
--
-- Backup tables are made with RLS on and no policy, and revoked from the API
-- roles: `like ... including all` doesn't copy RLS, and these hold other
-- students' rows. Only the SQL editor (the table owner) can read them.

create table if not exists public.classes_graduated_backup
  (like public.classes including all);
create table if not exists public.session_overrides_graduated_backup
  (like public.session_overrides including all);
create table if not exists public.push_subscriptions_graduated_backup
  (like public.push_subscriptions including all);

alter table public.classes_graduated_backup            enable row level security;
alter table public.session_overrides_graduated_backup  enable row level security;
alter table public.push_subscriptions_graduated_backup enable row level security;
revoke all on public.classes_graduated_backup            from anon, authenticated;
revoke all on public.session_overrides_graduated_backup  from anon, authenticated;
revoke all on public.push_subscriptions_graduated_backup from anon, authenticated;

insert into public.classes_graduated_backup
select c.* from public.classes c
 where c.user_id in (select p.id from public.profiles p
                      where p.cohort_year is not null
                        and make_date(p.cohort_year, 5, 1) <= (now() at time zone 'Asia/Kolkata')::date)
on conflict do nothing;

insert into public.session_overrides_graduated_backup
select o.* from public.session_overrides o
 where o.user_id in (select p.id from public.profiles p
                      where p.cohort_year is not null
                        and make_date(p.cohort_year, 5, 1) <= (now() at time zone 'Asia/Kolkata')::date)
on conflict do nothing;

insert into public.push_subscriptions_graduated_backup
select s.* from public.push_subscriptions s
 where s.user_id in (select p.id from public.profiles p
                      where p.cohort_year is not null
                        and make_date(p.cohort_year, 5, 1) <= (now() at time zone 'Asia/Kolkata')::date)
on conflict do nothing;

-- Overrides before classes. The cascade would take them anyway; deleting them
-- by name just makes this read as what it does.
delete from public.session_overrides
 where user_id in (select p.id from public.profiles p
                    where p.cohort_year is not null
                      and make_date(p.cohort_year, 5, 1) <= (now() at time zone 'Asia/Kolkata')::date);

delete from public.classes
 where user_id in (select p.id from public.profiles p
                    where p.cohort_year is not null
                      and make_date(p.cohort_year, 5, 1) <= (now() at time zone 'Asia/Kolkata')::date);

delete from public.push_subscriptions
 where user_id in (select p.id from public.profiles p
                    where p.cohort_year is not null
                      and make_date(p.cohort_year, 5, 1) <= (now() at time zone 'Asia/Kolkata')::date);

delete from public.olt_credentials
 where user_id in (select p.id from public.profiles p
                    where p.cohort_year is not null
                      and make_date(p.cohort_year, 5, 1) <= (now() at time zone 'Asia/Kolkata')::date);

-- The flag the app reads to show "Sync now" alone; with the password gone it
-- must say so, or OLT Sync would offer a one-tap sync that can't work.
update public.olt_attendance
   set password_saved = false
 where password_saved
   and user_id in (select p.id from public.profiles p
                    where p.cohort_year is not null
                      and make_date(p.cohort_year, 5, 1) <= (now() at time zone 'Asia/Kolkata')::date);

-- Confirm: STEP 1 run again now shows zeros (and false) for every graduate.
-- And how much is held in the backups:
select (select count(*) from public.classes_graduated_backup)            as classes_backed_up,
       (select count(*) from public.session_overrides_graduated_backup)  as changes_backed_up,
       (select count(*) from public.push_subscriptions_graduated_backup) as phones_backed_up;


-- ---------- STEP 3: undo, only if STEP 2 was a mistake ----------
-- Classes first: the overrides refer to them. Safe to run twice.
--
--   insert into public.classes
--   select * from public.classes_graduated_backup on conflict do nothing;
--   insert into public.session_overrides
--   select * from public.session_overrides_graduated_backup on conflict do nothing;
--   insert into public.push_subscriptions
--   select * from public.push_subscriptions_graduated_backup on conflict do nothing;
--
-- A restored push subscription may be dead by then (a phone that was reset);
-- the alert sender deletes those itself on the first failed send.


-- ---------- STEP 4: months later, once you are sure ----------
--
--   drop table public.classes_graduated_backup;
--   drop table public.session_overrides_graduated_backup;
--   drop table public.push_subscriptions_graduated_backup;
