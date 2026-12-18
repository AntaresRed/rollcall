// ============================================================
// POST /functions/v1/send-class-alerts   (called by pg_cron every 5 min)
//
// Finds classes that started far enough ago to be worth asking about, sends
// one web push per class per day, and records it so repeats never happen.
//
// Secrets required:
//   supabase secrets set VAPID_PUBLIC_KEY=...
//   supabase secrets set VAPID_PRIVATE_KEY=...
//   supabase secrets set VAPID_SUBJECT=mailto:you@example.com
// Generate the pair once with:  npx web-push generate-vapid-keys
// ============================================================

// Pinned exactly, not left floating on "@2". A range has to be resolved and
// re-fetched every time a cold isolate boots, which is a network round trip
// that can fail — and a boot failure happens before any handler exists, so
// it surfaces as a bare "Internal Server Error" with nothing to catch it.
// An exact version is cacheable, reproducible, and matches what the frontend
// is locked to in package-lock.json.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.112.2";
import webpush from "npm:web-push@3.6.7";

/**
 * Echoed in every response so which version is actually live can be read off
 * the cron log, rather than inferred from whether some field happens to be
 * present. Bump it whenever this file changes.
 *
 * The absence of this marker means a build older than 2026-08-29 is still
 * running — which is exactly the question that could not be answered when a
 * bare 500 turned up and there was no way to tell a deploy artefact from a
 * real fault.
 */
const BUILD = "2026-12-18a";

const SWEEP_MINUTES = 5; // must match the cron interval

// A batch graduates on this day of its graduating year (the class of 2027 on
// 1 May 2027), and from then on its classes raise no alerts. The app keeps the
// same date as GRADUATED_FROM in src/lib/api.js — Deno can't import that file,
// so test/logic.mjs checks the two match. Judged on India's calendar.
const GRADUATED_FROM_MONTH_DAY = "05-01";

// How long the window stays open after it first could have fired. Six sweeps
// of slack, so a missed tick doesn't lose the alert.
const WINDOW_MINUTES = 30;

webpush.setVapidDetails(
  Deno.env.get("VAPID_SUBJECT") ?? "mailto:admin@example.com",
  Deno.env.get("VAPID_PUBLIC_KEY")!,
  Deno.env.get("VAPID_PRIVATE_KEY")!,
);

const admin = createClient(
  Deno.env.get("SUPABASE_URL")!,
  Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
);

const TOKEN_SECRET = Deno.env.get("ATTENDANCE_TOKEN_SECRET") ?? "";
const FUNCTIONS_BASE = `${Deno.env.get("SUPABASE_URL")}/functions/v1`;

const encoder = new TextEncoder();

const b64url = (bytes: ArrayBuffer | Uint8Array) =>
  btoa(String.fromCharCode(...new Uint8Array(bytes)))
    .replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

/**
 * A token naming exactly one session for one student.
 *
 * The action buttons on a notification need to write attendance without the
 * app being open, and a service worker cannot safely hold a Supabase session.
 * So the push carries this instead: it authorises one upsert, for one class,
 * on one date, and stops working a few hours later.
 */
async function mintToken(userId: string, cls: Record<string, string>, date: string) {
  if (!TOKEN_SECRET) return null;

  const claim = {
    u: userId,
    c: String(cls.id),
    s: cls.subject,
    t: String(cls.start_time).slice(0, 5),
    d: date,
    // Long enough to mark a class after it ends, short enough that a stale
    // notification in a shade can't be used days later.
    exp: Math.floor(Date.now() / 1000) + 6 * 60 * 60,
  };

  const key = await crypto.subtle.importKey(
    "raw", encoder.encode(TOKEN_SECRET),
    { name: "HMAC", hash: "SHA-256" }, false, ["sign"],
  );
  const body = b64url(encoder.encode(JSON.stringify(claim)));
  const sig = await crypto.subtle.sign("HMAC", key, encoder.encode(body));
  return `${body}.${b64url(sig)}`;
}

interface LocalNow {
  date: string;     // YYYY-MM-DD in the student's zone
  weekday: number;  // 1 = Mon
  minutes: number;  // minutes since local midnight
}

/** Current wall-clock time in an IANA timezone, without pulling in a date library. */
function localNow(timeZone: string): LocalNow {
  const fmt = new Intl.DateTimeFormat("en-GB", {
    timeZone,
    weekday: "short",
    year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", hour12: false,
  });
  const parts = Object.fromEntries(fmt.formatToParts(new Date()).map((p) => [p.type, p.value]));
  const weekdayMap: Record<string, number> = { Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6, Sun: 7 };
  return {
    date: `${parts.year}-${parts.month}-${parts.day}`,
    weekday: weekdayMap[parts.weekday as string] ?? 1,
    minutes: Number(parts.hour) * 60 + Number(parts.minute),
  };
}

const toMinutes = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));

const pretty = (t: string) => {
  const h = Number(t.slice(0, 2));
  const m = t.slice(3, 5);
  return `${((h + 11) % 12) + 1}:${m} ${h < 12 ? "am" : "pm"}`;
};

/**
 * How many extra goes a failed read gets, and how long to wait before each.
 * Two retries inside a second, against a sweep that normally finishes in
 * about one and a cron interval of five minutes — cheap enough not to think
 * about, long enough to outlast a blip.
 */
const RETRY_BACKOFF_MS = [250, 750];

/**
 * One PostgREST read, retried through a transient failure.
 *
 * The sweep intermittently died on its very first read with `JWT issued at
 * future`. The token it presents is the static service-role key, months old
 * and unchanged between a failing sweep and the one five minutes later that
 * works — so the `iat` cannot be what moved. What varies is the clock of
 * whichever backend instance validated it, and a read rejected by a skewed
 * instance succeeds on the next attempt.
 *
 * Abandoning a sweep over this was never dangerous: the window stays open for
 * WINDOW_MINUTES, so six later sweeps each get their turn at the same alert.
 * The cost was to the logs — an unexplained 500 roughly every hour is one
 * nobody looks at by the time a real fault produces one.
 *
 * A genuinely broken query (a renamed column, a dropped table) still fails;
 * it just takes a second longer to say so. That is worth not having to
 * enumerate which errors count as transient and be wrong about one.
 */
async function readWithRetry<T>(
  label: string,
  run: () => PromiseLike<{ data: T | null; error: unknown }>,
): Promise<{ data: T | null; error: unknown }> {
  let result = await run();
  for (let i = 0; result.error && i < RETRY_BACKOFF_MS.length; i++) {
    console.warn(`${label}: attempt ${i + 1} failed, retrying`, result.error);
    await new Promise((r) => setTimeout(r, RETRY_BACKOFF_MS[i]));
    result = await run();
  }
  return result;
}

/** Don't let one student's bad data abort the whole sweep. */
const safe = async <T>(label: string, fn: () => Promise<T>): Promise<T | null> => {
  try { return await fn(); } catch (err) { console.error(label, err); return null; }
};

interface Term {
  term_start: string;
  pre_mid_end: string;
  post_mid_start: string;
  term_end: string;
  breaks: { from_date: string; to_date: string }[];
}

/** Is a course of this phase actually meeting on this date? */
function inSession(phase: string, date: string, term: Term | null): boolean {
  // Fail closed, not open.
  //
  // This used to `return true` with no term, on the reasoning that a missing
  // calendar shouldn't silence anybody. But a push is not a render: it can't
  // be taken back, and its buttons write attendance. Without the calendar
  // there is no way to know whether a half-term course is in its half, and
  // answering "yes" fires a post-mid course's alerts from the first week of
  // term — every sweep, for two months, for every student who picked it.
  //
  // So a phase-limited course is held until the calendar can confirm it. A
  // full-term course still alerts, since it meets every teaching week
  // regardless; the only thing lost is suppression during break weeks.
  if (!term) return phase !== "pre_mid" && phase !== "post_mid";
  if (date < term.term_start || date > term.term_end) return false;
  // Exam weeks, placement season, Puja vacation: nobody has class.
  if (term.breaks.some((b) => date >= b.from_date && date <= b.to_date)) return false;

  const inPre = date <= term.pre_mid_end;
  const inPost = date >= term.post_mid_start;
  if (phase === "pre_mid") return inPre;
  if (phase === "post_mid") return inPost;
  return inPre || inPost;
}

/**
 * Alerts this run has claimed in alert_log but not yet accounted for.
 *
 * The claim is written *before* the push goes out, and the claim is what stops
 * the five-minute cron double-pinging. So anything that throws between the two
 * would leave the claim standing with nothing delivered, and no later sweep
 * would ever try again — the alert is simply gone for the day, for everybody
 * in that window. Whatever is still in here when the handler throws is handed
 * back so the next sweep can retry it.
 *
 * Entries are removed as soon as one device accepts the push, so a crash
 * midway through sending never releases an alert that did reach somebody.
 */
type Pending = Map<string, { classId: string; date: string }>;

/**
 * The sweep itself, kept as a named function purely so the handler below can
 * wrap it in one try/catch without re-indenting three hundred lines.
 */
async function sweep(started: number, pending: Pending): Promise<Response> {
  /** PostgREST caps an unbounded select at 1000 rows, silently. Page through. */
  async function fetchAll<T>(
    build: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: unknown }>,
  ): Promise<T[]> {
    const PAGE = 1000;
    const out: T[] = [];
    for (let from = 0; ; from += PAGE) {
      const { data, error } = await readWithRetry(
        `page from ${from}`, () => build(from, from + PAGE - 1));
      if (error) throw error;
      if (!data?.length) break;
      out.push(...data);
      if (data.length < PAGE) break;
    }
    return out;
  }

  const [subs, termRes] = await Promise.all([
    fetchAll<Record<string, string>>((from, to) =>
      admin.from("push_subscriptions").select("*").range(from, to)),
    // Every current term, not one. Two years run concurrently on different
    // dates and different exam weeks; taking whichever row came back first
    // would apply one cohort's calendar to the other and suppress half-term
    // courses in the wrong window — the fault that had a post-mid course
    // alerting in August, but now impossible to spot by eye because each
    // cohort's own schedule would look right.
    readWithRetry("terms lookup", () =>
      admin.from("terms").select("*, term_breaks(*)").eq("is_current", true)),
  ]);

  // The term drives every phase and break decision below, so losing it is not
  // a detail to swallow. The error was previously discarded by destructuring
  // only `data`, which made a failed lookup indistinguishable from a healthy
  // sweep — and, with the old fail-open inSession, silently wrong.
  if (termRes.error) console.error("terms lookup failed", termRes.error);
  const terms = termRes.data;
  if (!terms?.length) {
    console.error("no term marked is_current — phase-limited alerts are being held");
  }

  // cohort year -> that cohort's term. A row with no cohort predates the
  // split and belongs to whoever else has none, which is the state this runs
  // in until the first cohort-tagged catalogue is published.
  const termByCohort = new Map<string, Term>();
  for (const raw of terms ?? []) {
    termByCohort.set(
      raw.cohort_year == null ? "unscoped" : String(raw.cohort_year),
      { ...raw, breaks: raw.term_breaks ?? [] } as Term,
    );
  }

  if (!subs.length) {
    return new Response(JSON.stringify({ sent: 0, note: "no subscribers", build: BUILD }), {
      headers: { "Content-Type": "application/json" },
    });
  }
  // Group subscriptions by user so one student with two devices gets one lookup.
  const byUser = new Map<string, typeof subs>();
  for (const s of subs) {
    const list = byUser.get(s.user_id) ?? [];
    list.push(s);
    byUser.set(s.user_id, list);
  }

  const userIds = [...byUser.keys()];

  // A 1000-element `in(...)` filter overflows the request URL, so both of
  // these are fetched wholesale and filtered in memory. At campus scale the
  // tables are small; revisit if this ever serves more than one institute.
  const subscribed = new Set(userIds);

  const [profiles, allClasses] = await Promise.all([
    fetchAll<{ id: string; alert_after_mins: number; timezone: string;
               cohort_year: number | null }>((from, to) =>
      admin.from("profiles").select("id, alert_after_mins, timezone, cohort_year")
        .range(from, to)),
    fetchAll<Record<string, string>>((from, to) =>
      admin.from("classes").select("*")
        .eq("confirmed", true)
        .range(from, to)),
  ]);

  // Graduates' classes stay in the table until retire-graduated.sql is run,
  // and with no current term for their year the full-term ones would alert
  // every week for good. Left out here instead, from the day they graduate.
  const todayInIndia = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date());
  const graduates = new Set(profiles
    .filter((p) => p.cohort_year != null && todayInIndia >= `${p.cohort_year}-${GRADUATED_FROM_MONTH_DAY}`)
    .map((p) => p.id));
  const classes = allClasses.filter((c) => subscribed.has(c.user_id) && !graduates.has(c.user_id));

  // Rescheduled and cancelled occurrences. A moved class must not alert on the
  // date it was originally due, and must alert on the date it actually runs.
  const overrides = (await fetchAll<Record<string, string | null>>((from, to) =>
    admin.from("session_overrides").select("*").range(from, to)))
    .filter((o) => subscribed.has(String(o.user_id)));

  const movedFrom = new Set(
    overrides.map((o) => `${o.class_id}|${String(o.original_date).slice(0, 10)}`),
  );
  const classById = new Map(classes.map((c) => [String(c.id), c]));

  const afterOf = new Map(profiles.map((p) => [p.id, p.alert_after_mins ?? 15]));
  const tzOf = new Map(profiles.map((p) => [p.id, p.timezone ?? "Asia/Kolkata"]));
  const cohortOf = new Map(profiles.map((p) => [p.id, p.cohort_year]));

  /**
   * The term that governs one student's classes.
   *
   * Null when their cohort has no published term, which `inSession` treats as
   * a reason to hold every phase-limited course rather than guess. That is the
   * conservative direction: a first year whose schedule is not up yet gets no
   * alerts, instead of the second years' calendar deciding which of their
   * courses are in season.
   *
   * The unscoped fallback keeps a database mid-migration working: before any
   * cohort-tagged catalogue is published there is one untagged current term,
   * and every student should still be governed by it.
   */
  /** "2027,2028" — which cohorts have a live calendar this sweep. Reported so
   *  a missing one is visible in the cron log rather than only as silence. */
  const termSummary = () => [...termByCohort.keys()].sort().join(",") || "none";

  const termFor = (userId: string): Term | null => {
    const cohort = cohortOf.get(userId);
    if (cohort != null) {
      const mine = termByCohort.get(String(cohort));
      if (mine) return mine;
    }
    return termByCohort.get("unscoped") ?? null;
  };

  // Cache clock maths per timezone.
  const clocks = new Map<string, LocalNow>();
  const clockFor = (tz: string) => {
    if (!clocks.has(tz)) clocks.set(tz, localNow(tz));
    return clocks.get(tz)!;
  };

  type Due = { cls: Record<string, string>; date: string };
  const due: Due[] = [];

  for (const cls of classes) {
    const tz = tzOf.get(cls.user_id) ?? "Asia/Kolkata";
    const now = clockFor(tz);

    // A fixed-date session runs once, on its own date; a weekly one repeats.
    if (cls.session_date) {
      if (String(cls.session_date).slice(0, 10) !== now.date) continue;
    } else if (cls.day_of_week !== now.weekday) {
      continue;
    }

    const after = afterOf.get(cls.user_id) ?? 15;
    const start = toMinutes(cls.start_time);
    const end = toMinutes(cls.end_time);
    // Never past the end of the class: an alert about a lesson that finished
    // an hour ago is noise, not a prompt.
    const opens = Math.min(start + after, Math.max(start, end - 5));

    // Fire anywhere in the window, not on one exact tick. A single skipped
    // sweep — a cold start, a pg_cron hiccup, a slow function — used to mean
    // the alert was lost for good. Now the next sweep still catches it, and
    // the atomic alert_log claim below guarantees exactly one delivery.
    if (now.minutes < opens || now.minutes > opens + WINDOW_MINUTES) continue;
    // Published dates already avoid exam weeks and vacations, so a dated
    // session is authoritative and skips the phase window entirely.
    if (!cls.session_date &&
        !inSession(cls.term_phase, now.date, termFor(cls.user_id))) continue;

    if (movedFrom.has(`${cls.id}|${now.date}`)) continue;  // moved away

    due.push({ cls, date: now.date });
  }

  // Sessions moved *into* today. Their date and slot come from the override,
  // not from the class row's weekly pattern.
  for (const o of overrides) {
    if (!o.new_date) continue;
    const userId = String(o.user_id);
    const now = clockFor(tzOf.get(userId) ?? "Asia/Kolkata");
    if (String(o.new_date).slice(0, 10) !== now.date) continue;

    const base = classById.get(String(o.class_id));
    if (!base) continue;

    const startTime = o.new_start
      ? String(o.new_start).slice(0, 5)
      : String(base.start_time).slice(0, 5);
    const endTime = o.new_end
      ? String(o.new_end).slice(0, 5)
      : String(base.end_time).slice(0, 5);

    const after = afterOf.get(userId) ?? 15;
    const start = toMinutes(startTime);
    const end = toMinutes(endTime);
    const opens = Math.min(start + after, Math.max(start, end - 5));
    if (now.minutes < opens || now.minutes > opens + WINDOW_MINUTES) continue;

    due.push({
      cls: { ...base, start_time: startTime, end_time: endTime, _moved: true },
      date: now.date,
    });
  }

  if (!due.length) {
    return new Response(JSON.stringify({
      sent: 0, ms: Date.now() - started, terms: termSummary(), build: BUILD,
    }));
  }

  // Claim each (class, date) atomically — a row comes back only if this sweep
  // inserted it, which is our dedupe. ON CONFLICT DO NOTHING rather than a
  // plain insert: every alert is due on about six sweeps of its window, and
  // the five losing inserts each logged a unique-violation error in Postgres,
  // burying real errors under expected ones.
  const claimed: Due[] = [];
  for (const d of due) {
    const { data, error } = await admin
      .from("alert_log")
      .upsert(
        { class_id: d.cls.id, class_date: d.date },
        { onConflict: "class_id,class_date", ignoreDuplicates: true },
      )
      .select("class_id");
    // A duplicate is no longer an error, so one that does arrive is real.
    if (error) console.error("alert_log claim failed", d.cls.id, d.date, error.message);
    if (!error && data?.length) {
      claimed.push(d);
      // Owed back until this alert reaches a device or is deliberately
      // released below.
      pending.set(`${d.cls.id}|${d.date}`, { classId: String(d.cls.id), date: d.date });
    }
  }

  // Minted up front so the send loop stays synchronous per device.
  const tokens = new Map<string, string>();
  for (const d of claimed) {
    const t = await mintToken(String(d.cls.user_id), d.cls, d.date);
    if (t) tokens.set(`${d.cls.id}|${d.date}`, t);
  }

  let sent = 0;
  const dead: string[] = [];

  // Per-alert outcomes, not just a running total: an alert whose every send
  // failed for a reason that might not fail again has to give its alert_log
  // claim back, or it is lost for the day. See the unclaim below.
  type Outcome = "ok" | "dead" | "retry";

  const outcomes = await Promise.all(claimed.map(async (d) => {
    const devices = byUser.get(d.cls.user_id) ?? [];
    const after = afterOf.get(d.cls.user_id) ?? 15;
    const token = tokens.get(`${d.cls.id}|${d.date}`) ?? null;

    // How long this alert stays worth delivering: until an hour after the
    // class ends, since its real job is to get attendance marked and that
    // stays useful once the lecture is over.
    //
    // ONE number, used for both gates. They used to disagree: the payload
    // said the alert was good for a couple of hours while the TTL told the
    // push service to bin it after 45 minutes. On Android that gap is the
    // whole bug — Chrome gets killed or dozes, FCM queues the message, and
    // anything not collected inside 45 minutes is destroyed rather than
    // delivered late. The student sees nothing, and no retry ever comes
    // because alert_log has already recorded the send.
    const usefulMinutes = Math.max(
      30,
      toMinutes(d.cls.end_time ?? d.cls.start_time) - toMinutes(d.cls.start_time) - after,
    ) + 60;

    const payload = JSON.stringify({
      title: `${d.cls.subject}`,
      body: `Started ${pretty(d.cls.start_time)}${d.cls.room ? ` · ${d.cls.room}` : ""}`
        + (d.cls._moved ? " · rescheduled" : ""),
      // Shown on platforms that can't render action buttons (iOS, Firefox),
      // where tapping through to the app is the only route.
      hint: "Tap to mark attendance",
      after,
      // The single button covers the common case; the body covers the rest.
      subhint: "Tap the alert itself if you're missing it",
      classId: d.cls.id,
      classDate: d.date,
      // With these the action buttons write straight to the database; without
      // them the service worker falls back to opening the app.
      markToken: token,
      markUrl: `${FUNCTIONS_BASE}/mark-attendance`,
      // The service worker drops the alert if it arrives after this. It is
      // the backstop, not the primary gate — hence the two minutes of grace
      // over the TTL below. Without that margin a push collected right on
      // the TTL boundary would arrive a few milliseconds "late" and be
      // replaced by the stale-alert placeholder, which is a worse outcome
      // than simply showing it.
      expiresAt: Date.now() + (usefulMinutes + 2) * 60_000,
      startsAt: `${d.date} ${d.cls.start_time}`,
    });

    const results = await Promise.all(devices.map(async (device): Promise<Outcome> => {
      try {
        await webpush.sendNotification(
          { endpoint: device.endpoint, keys: { p256dh: device.p256dh, auth: device.auth } },
          payload,
          {
            // Without a TTL, web-push defaults to four weeks: a phone that
            // is offline or dozing at send time gets the alert whenever it
            // next wakes — which is how "your class starts in 10 minutes"
            // arrives at midnight. So it still expires; it now expires at
            // exactly the point the app itself stops considering the alert
            // useful, rather than at an unrelated fixed 45 minutes.
            //
            // This is the one lever that helps an Android phone whose
            // browser has been killed: the message survives in FCM's queue
            // until Chrome next runs, and is shown late instead of never.
            TTL: usefulMinutes * 60,
            // Still high: the alert is silent, so it costs the student
            // nothing to arrive promptly, and normal urgency lets Android
            // hold it until the device next wakes — which could be hours.
            urgency: "high",
            // No `topic` header. It exists to collapse undelivered messages,
            // which nothing here needs — alert_log already guarantees one
            // send per class per day, and the notification `tag` handles
            // replacement on the device. Apple validates the header far more
            // strictly than Google and rejected ours outright with
            // BadWebPushTopic, so every iPhone push failed while Android was
            // unaffected.
          },
        );
        sent++;
        await admin.from("push_subscriptions")
          .update({ last_ok_at: new Date().toISOString() })
          .eq("id", device.id);
        return "ok";
      } catch (err) {
        const status = (err as { statusCode?: number }).statusCode;
        // 404/410 = the browser threw the subscription away. That device is
        // gone for good; there is nothing to retry.
        if (status === 404 || status === 410) {
          dead.push(device.id);
          return "dead";
        }
        // Anything else — a 500 from FCM, a timeout, a DNS blip — may well
        // succeed on the next sweep.
        console.error("push failed", status, err);
        return "retry";
      }
    }));

    // Delivered to at least one device: this alert is no longer owed back, so
    // a later crash cannot cause it to be sent twice.
    if (results.includes("ok")) pending.delete(`${d.cls.id}|${d.date}`);

    return { d, results };
  }));

  // Hand back the claim on an alert that reached nobody but might still.
  //
  // alert_log is what stops the five-minute cron double-pinging, and it is
  // written *before* the send. So a transient failure used to burn the claim:
  // the row said "sent", the student got nothing, and no later sweep would
  // ever try again. Deleting the row puts the alert back in play for the rest
  // of its 30-minute window, which is what bounds the retrying — and any send
  // that did succeed keeps the claim, so nobody is pinged twice.
  const unclaim = outcomes.filter(({ results }) =>
    results.length > 0 && !results.includes("ok") && results.includes("retry"));

  for (const { d } of unclaim) {
    const { error } = await admin.from("alert_log").delete()
      .eq("class_id", d.cls.id).eq("class_date", d.date);
    if (error) console.error("could not release alert claim", d.cls.id, d.date, error);
  }

  // Every claim has now been settled deliberately — delivered, released above,
  // or kept because the subscription is gone for good. Nothing is owed back,
  // so the handler's catch has nothing left to undo.
  pending.clear();

  if (dead.length) {
    await admin.from("push_subscriptions").delete().in("id", dead);
  }

  return new Response(JSON.stringify({
    sent, pruned: dead.length, retrying: unclaim.length, ms: Date.now() - started,
    // Surfaced so a broken term calendar is visible in the cron logs rather
    // than only in the alerts students do or don't receive.
    terms: termSummary(),
    build: BUILD,
  }), { headers: { "Content-Type": "application/json" } });
}

Deno.serve(async () => {
  const started = Date.now();
  const pending: Pending = new Map();

  try {
    return await sweep(started, pending);
  } catch (err) {
    // Without this the whole sweep aborted as a bare "Internal Server Error":
    // every student's alerts for that five-minute window lost, the claims left
    // standing so no later sweep would retry them, and nothing in the response
    // to say what had failed. Least diagnosable failure the system could
    // produce, and the one most worth naming.
    console.error("sweep failed", err);

    let released = 0;
    for (const { classId, date } of pending.values()) {
      const { error } = await admin.from("alert_log").delete()
        .eq("class_id", classId).eq("class_date", date);
      if (error) console.error("could not release claim after failure", classId, date, error);
      else released += 1;
    }

    // Still a 500, so a failed sweep stays visible as a failure in the cron
    // logs — but one that says what broke and how many alerts it handed back.
    return new Response(JSON.stringify({
      error: "sweep failed",
      message: String((err as { message?: string })?.message ?? err),
      released,
      ms: Date.now() - started,
      build: BUILD,
    }), { status: 500, headers: { "Content-Type": "application/json" } });
  }
});
