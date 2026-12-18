import { useEffect, useState, useCallback, useMemo, useRef, Suspense } from "react";
import { supabase, getSession, signOut, readAuthError } from "./lib/supabase";
import {
  loadClasses, loadAttendance, loadTerm, markAttendance, unmarkAttendance,
  attendanceKey, isoDate, unmarkedSessions,
  loadOverrides, rescheduleSession, clearOverride, occurrencesOn,
  loadPublishedCatalogue, loadProfile, setProfileAvatar, cohortOf,
  loadPublishedCohorts, loadCataloguePayload, countedAttendance,
  loadRescheduleConsensus, loadPorAccess, loadLiveVersions,
  loadOltAttendance, termNumber, attendanceBreakdown, isGraduated,
} from "./lib/api";
import { compareWithOlt } from "./lib/olt";
import { restoreSavedLive } from "./lib/live";
import { syncLive } from "./lib/livesync";
import {
  setActiveCatalogue, catalogueKind, catalogueCohort,
  classesFromCatalogue, termFromCatalogue, sectionsOf,
} from "./lib/catalogue";
import {
  enableAlerts, alertsActive, registerServiceWorker, pushSupported, isIOS, isStandalone,
} from "./lib/push";
import { track } from "./lib/track";
import { DRAFT_STEPS, pendingKind } from "./lib/gmaildraft";

import Splash, { Mark } from "./screens/Splash";
import SignIn from "./screens/SignIn";
import InstallBanner from "./InstallBanner";
import NoSchedule from "./screens/NoSchedule";
import { TodayIcon, TimetableIcon, UtilsIcon, ProfileIcon } from "./screens/TabIcons";
import Today from "./screens/Today";
import ScrollCue from "./screens/ScrollCue";
import Graduated from "./screens/Graduated";
import { screen, ScreenLoading, ScreenBoundary } from "./screens/ScreenLoad";

// Each screen's code arrives on first use. Timetable, Utils and Profile are
// also fetched in the background once Today is up (warmTabs, below), so the
// first tap on a tab doesn't wait on the network.
const CoursePicker = screen(() => import("./screens/CoursePicker"));
const Timetable = screen(() => import("./screens/Timetable"));
const Profile = screen(() => import("./screens/Profile"));
const EditAttendance = screen(() => import("./screens/EditAttendance"));
const TermCalendar = screen(() => import("./screens/TermCalendar"));
const Reschedule = screen(() => import("./screens/Reschedule"));
const Faculty = screen(() => import("./screens/Faculty"));
const ScheduleAdmin = screen(() => import("./screens/ScheduleAdmin"));
const PorDetails = screen(() => import("./screens/PorDetails"));
const Utils = screen(() => import("./screens/Utils"));
const MessMenu = screen(() => import("./screens/MessMenu"));
const AttendanceBreakdown = screen(() => import("./screens/AttendanceBreakdown"));
const SectionPicker = screen(() => import("./screens/SectionPicker"));
const LeaveMail = screen(() => import("./screens/LeaveMail"));
const GuestEntry = screen(() => import("./screens/GuestEntry"));
const HallBooking = screen(() => import("./screens/HallBooking"));
const JMaps = screen(() => import("./screens/JMaps"));
const CampusServices = screen(() => import("./screens/CampusServices"));
const OltAttendance = screen(() => import("./screens/OltAttendance"));
const PorDashboard = screen(() => import("./screens/PorDashboard"));

// What the masthead's back arrow says it returns to, per sub-screen. Tabs
// themselves don't stack — they're a flat choice, and back through a tab you
// only glanced at is worse than no back at all — so only these push a level.
const SUB_SCREEN_BACK = {
  calendar: "Back to timetable",
  reschedule: "Back to timetable",
  breakdown: "Back to timetable",
  attendance: "Back to timetable",
  contacts: "Back to utils",
  // These three now live behind the contacts door, so back is one step, not
  // two — the arrow should undo the tap that got you here.
  faculty: "Back to contacts",
  por: "Back to contacts",
  mess: "Back to utils",
  mail: "Back to utils",
  // Behind the mail door, like the contacts above.
  leave: "Back to mail services",
  guest: "Back to mail services",
  hall: "Back to mail services",
  maps: "Back to utils",
  campus: "Back to utils",
  admin: "Back to profile",
  pordash: "Back to profile",
};

/**
 * Where the masthead's arrow goes from a screen behind a second-level door:
 * the door, so that back undoes the one tap that got the student here, as
 * its label already says. Anything not listed goes to the tab's top.
 */
const SUB_SCREEN_PARENT = {
  faculty: "contacts",
  por: "contacts",
  leave: "mail",
  guest: "mail",
  hall: "mail",
};

/**
 * Which mail screen a return from Google's Gmail permission page belongs
 * to. The callback page sends every return to /?leave=draft — a name from
 * when the leave mail was the only one — and the trip itself remembers
 * which screen asked.
 */
const draftScreen = () => {
  const kind = pendingKind();
  return kind === "guest" || kind === "hall" ? kind : "leave";
};

/** Each mail screen's code, fetched alongside boot on a return from Google. */
const MAIL_SCREENS = {
  leave: LeaveMail,
  guest: GuestEntry,
  hall: HallBooking,
};

const TABS = [
  ["today", "Today's classes", TodayIcon],
  ["timetable", "Week's Timetable", TimetableIcon],
  ["utils", "Utils", UtilsIcon],
  ["profile", "Profile", ProfileIcon],
];

/** Stable empty array: a fresh [] on every render would re-run every memo. */
const EMPTY = [];

/** The least time the opening screen is on show, in milliseconds. */
const SPLASH_MIN_MS = 1300;

/**
 * Back from Google's Gmail permission page, with a draft owed
 * (public/gmail-callback.html sends the student to /?leave=draft).
 */
const backForDraft = () => {
  try {
    return new URLSearchParams(window.location.search).get("leave") === "draft";
  } catch {
    return false;
  }
};

/** The tab bar's height, as a CSS variable — see where it is called below. */
const publishNavHeight = (el) => {
  document.documentElement.style.setProperty(
    "--nav-h", `${Math.round(el.getBoundingClientRect().height)}px`,
  );
};

export default function App() {
  const [ready, setReady] = useState(false);
  const [classes, setClasses] = useState([]);
  const [attendance, setAttendance] = useState([]);
  const [term, setTerm] = useState(null);
  const [overrides, setOverrides] = useState([]);
  // What the rest of the section has recorded. Nothing depends on it being
  // there, so it is fetched beside the boot load rather than inside it: a slow
  // or failing query holds up nobody's timetable.
  const [consensus, setConsensus] = useState([]);
  // Read once, before the address bar is cleaned up below. Coming back for a
  // draft starts on the leave mail itself rather than switching to it after
  // boot, so Today never flashes up between the loader and the draft.
  const [returnForDraft] = useState(backForDraft);
  // Which mail screen, read now: the screen itself uses the trip up as it
  // opens, so asking again later would find nothing.
  const [returnScreen] = useState(() => (returnForDraft ? draftScreen() : null));
  const [tab, setTab] = useState(returnForDraft ? "utils" : "today");
  const [now, setNow] = useState(new Date());
  const [alerts, setAlerts] = useState(false);
  const [editing, setEditing] = useState(false);
  const [subScreen, setSubScreen] = useState(returnScreen);
  // How POR details was opened when another screen sent the student there:
  // { from, path, query, back } — back being what that screen needs to
  // reopen where they left it. Null when it was opened from its own door.
  const [porStart, setPorStart] = useState(null);
  const [returnTab, setReturnTab] = useState(null);
  const [toast, setToast] = useState("");
  const [fatal, setFatal] = useState("");
  const [session, setSession] = useState(null);
  const [authError, setAuthError] = useState(null);
  const [isAdmin, setIsAdmin] = useState(false);
  // Opens unreleased screens. Only a way in, like isAdmin: the policies on
  // their tables are what keep the data from anyone without the flag.
  const [isTester, setIsTester] = useState(false);
  // Testers only: the last copy read from OLT. Held here rather than by the
  // breakdown because the Timetable's button marks mismatches with it too.
  // undefined while loading, null when there is none.
  const [oltSnap, setOltSnap] = useState(undefined);
  const [oltError, setOltError] = useState("");
  // The animal DP picked on the Profile tab; null is the Google photo.
  const [avatar, setAvatar] = useState(null);
  // Null once boot has finished means no schedule is published for this
  // student's year — see the boot block for why that is a screen of its own.
  const [cohort, setCohort] = useState(null);
  const [noSchedule, setNoSchedule] = useState(false);
  // The datasets this account looks after, when it is a POR's role account.
  // Set, it replaces the whole app with the dashboard.
  const [porAccess, setPorAccess] = useState(null);
  // When published menus were last fetched. See "pick up what PORs publish".
  const liveCheckedAt = useRef(0);
  // Admin only. When set, the whole app renders as a student of another
  // cohort: { cohort, label, payload, section }. Everything that writes is
  // switched off while it is — see `readOnly` below.
  const [viewAs, setViewAs] = useState(null);
  const [cohorts, setCohorts] = useState([]);
  // What to put back on exit. The live catalogue is module state, so leaving
  // has to restore it explicitly or every lookup stays on the other year's.
  const real = useRef(null);
  // Read by the write callbacks, which are memoised with empty deps and so
  // cannot see `viewAs` directly. The buttons are disabled too; this is the
  // guard that does not depend on every screen remembering to pass the flag.
  const readOnlyRef = useRef(false);
  // Set by CoursePicker while its selection differs from what's saved, so
  // backing out of it can warn — and stay silent when there's nothing to lose.
  const pickerDirty = useRef(false);

  // The opening screen stays up for at least SPLASH_MIN_MS, however quickly
  // boot finishes. Without a floor, a warm start swaps the splash out after a
  // frame or two, which reads as a flicker rather than an opening screen.
  // Timed from the first paint of the splash itself, not from page load: the
  // page is blank until this bundle arrives, so counting that wait would
  // shorten — or on a slow connection skip — the part anyone actually sees.
  const [splashHeld, setSplashHeld] = useState(true);
  useEffect(() => {
    const id = setTimeout(() => setSplashHeld(false), SPLASH_MIN_MS);
    return () => clearTimeout(id);
  }, []);

  const say = (msg) => {
    setToast(msg);
    setTimeout(() => setToast(""), 2600);
  };

  // ---- boot ----
  useEffect(() => {
    (async () => {
      try {
        // A rejected sign-in comes back as parameters on the URL, not as a
        // thrown error, so it has to be read before anything else.
        setAuthError(readAuthError());

        // Menus published from the POR dashboard that this phone saved last
        // time. Read from the phone, so they are there before any request,
        // with no signal at all; nothing saved means the bundled copies.
        restoreSavedLive();

        const current = await getSession();
        setSession(current);
        if (!current) {
          setReady(true);
          return;
        }

        // Started before anything else is asked, as it always has been, and
        // nothing below waits for it. Service-worker registration and the
        // push-subscription check both wait on `serviceWorker.ready`, which
        // can take seconds on a cold start and has no bearing on whether the
        // schedule can be drawn.
        registerServiceWorker()
          .then(() => alertsActive())
          .then(setAlerts)
          .catch(() => setAlerts(false));

        // A POR's role account gets the dashboard and nothing else, so that is
        // settled before anything a student needs is fetched. Asked alongside
        // the profile, which every student needs anyway, so it costs no extra
        // round trip. A failure reads as "not a POR": the student app is the
        // safe default, and the database still refuses a publish either way.
        const [access, profile] = await Promise.all([
          loadPorAccess(current.user?.email).catch(() => []),
          loadProfile().catch(() => null),
        ]);
        if (access.length) {
          setPorAccess(access);
          return;
        }

        // A cold start, not every return to the app: a Home Screen app brought
        // back from the background resumes without running this again.
        track("open", "app");

        // Which year the student is in has to be settled before the term or
        // the schedule can be fetched, because both are published per cohort
        // and the two years run on different dates. So this is two round trips
        // rather than one — the profile, then everything that depends on it.
        //
        // The address is the fallback for the stored value: it is the same
        // rule the database uses, so the two cannot disagree, and it keeps a
        // student working if their profile row is missing.
        const mine = profile?.cohort_year ?? cohortOf(current.user?.email);
        setIsAdmin(Boolean(profile?.is_admin));
        setIsTester(Boolean(profile?.is_tester));
        setAvatar(profile?.avatar ?? null);
        setCohort(mine);

        const [c, a, t, o, published, versions] = await Promise.all([
          loadClasses(), loadAttendance(), loadTerm(mine), loadOverrides(),
          loadPublishedCatalogue(mine),
          // Which version of each POR-published dataset is live: numbers
          // only, a few hundred bytes. Its own catch, and null rather than
          // [] — a failed request is not "nothing published", and the phone
          // keeps what it has. Before por-dashboard.sql is run this fails
          // every time, and the student sees the bundled menus, as before.
          loadLiveVersions().catch(() => null),
        ]);
        liveCheckedAt.current = Date.now();
        // Whatever changed downloads in the background. Nothing on the first
        // screen reads it, so first paint doesn't wait for it.
        if (versions) {
          syncLive(versions).catch((err) =>
            console.warn("could not update published menus; keeping this phone's copies", err?.message));
        }

        // The published schedule has to be in place before the first screen
        // renders: the catalogue lookups are module state, so swapping them
        // later would leave already-rendered screens on the old one.
        if (published?.payload) setActiveCatalogue(published.payload);
        real.current = { catalogue: published?.payload ?? null };

        loadRescheduleConsensus().then(setConsensus).catch(() => setConsensus([]));

        if (profile?.is_admin) {
          loadPublishedCohorts().then(setCohorts).catch(() => setCohorts([]));
        }

        // Falling back to the bundled copy is right only when it belongs to
        // this student. It is the second years' grid, so serving it to a first
        // year would hand them somebody else's electives — worse than saying
        // nothing is ready. Same for an address carrying no year at all.
        //
        // Not for a graduate: their year's schedule is gone for good, and they
        // keep the app minus the timetable and attendance (see `graduated`).
        if (!isGraduated(mine) && !published?.payload && (!mine || mine !== catalogueCohort())) {
          setNoSchedule(true);
        }

        setClasses(c);
        setAttendance(a);
        setTerm(t);
        setOverrides(o);
      } catch (err) {
        console.error(err);
        setFatal("Couldn't reach IIMPresent. Check your connection, then reload.");
      } finally {
        setReady(true);
      }
    })();
  }, []);

  // Google returns to the app mid-load, so the session can arrive after the
  // first render.
  useEffect(() => {
    let had = false;
    const { data } = supabase.auth.onAuthStateChange((event, next) => {
      // The reload lives here, not inside a state updater: React invokes
      // updaters twice in development, which would fire it twice.
      if (event === "SIGNED_IN" && !had) {
        had = true;
        window.location.reload();
        return;
      }
      if (event === "SIGNED_OUT") {
        window.location.reload();
        return;
      }
      // TOKEN_REFRESHED and USER_UPDATED arrive routinely while the app is
      // open. They carry a fresh session and need no interruption.
      had = Boolean(next);
      setSession(next);
    });
    return () => data.subscription.unsubscribe();
  }, []);

  // A notification button can write attendance while the app sits open in
  // another tab. The service worker says so; refetch rather than guess.
  useEffect(() => {
    if (!("serviceWorker" in navigator)) return;
    const onMessage = async (event) => {
      if (event.data?.type !== "attendance-changed") return;
      try {
        setAttendance(await loadAttendance());
      } catch {
        /* the next open will pick it up */
      }
    };
    navigator.serviceWorker.addEventListener("message", onMessage);
    return () => navigator.serviceWorker.removeEventListener("message", onMessage);
  }, []);

  // ---- keep the now-marker honest ----
  useEffect(() => {
    // Every screen derives from `now`, so replacing the object on a timer
    // re-renders the whole tree. Only publish a new value when the minute
    // it displays has actually changed.
    const tick = () => setNow((prev) => {
      const next = new Date();
      return next.getMinutes() === prev.getMinutes() &&
             next.getHours() === prev.getHours() &&
             next.getDate() === prev.getDate()
        ? prev
        : next;
    });
    const id = setInterval(tick, 20_000);
    const onVisible = () => document.visibilityState === "visible" && tick();
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      clearInterval(id);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, []);

  // ---- count returns to an app that was still running ----
  // The boot block counts a cold start as `open / app`, but a phone that keeps
  // the app alive in the background brings it back without booting, so most
  // returns would go uncounted. This counts those as `open / resume`, kept
  // apart from launches so the older numbers stay comparable: launches plus
  // resumes is every time the app came back on screen. A return from a
  // WhatsApp, UPI or mail hand-off counts too — the student did leave and come
  // back. Keyed on the boolean, not the session object, because a routine
  // token refresh replaces the object and would re-attach the listener.
  // A POR's role account is not a student using the app, so isn't counted.
  const signedIn = Boolean(session) && !porAccess;
  useEffect(() => {
    if (!signedIn) return undefined;
    const onReturn = () => {
      if (document.visibilityState === "visible") track("open", "resume");
    };
    document.addEventListener("visibilitychange", onReturn);
    return () => document.removeEventListener("visibilitychange", onReturn);
  }, [signedIn]);

  const mark = useCallback(async (cls, date, status) => {
    if (readOnlyRef.current) return;
    const k = attendanceKey(cls.subject, date, cls.start_time);
    // optimistic — marking attendance should never feel like a network round trip
    setAttendance((prev) => {
      const rest = prev.filter(
        (a) => attendanceKey(a.subject, a.class_date, a.start_time) !== k,
      );
      return status
        ? [...rest, {
            class_id: cls.id,
            subject: cls.subject,
            start_time: cls.start_time,
            class_date: date,
            status,
          }]
        : rest;
    });
    try {
      if (status) await markAttendance(cls, date, status);
      else await unmarkAttendance(cls, date);
    } catch {
      setAttendance(await loadAttendance());
      say("That didn't save. Try again.");
    }
  }, []);

  // ---- pick up what PORs publish while the app sits open ----
  // Boot asks once, but a phone that keeps the app alive in the background
  // never boots again, and would go on showing a menu the mess secretary
  // replaced days ago. So it is asked again when the student comes back — not
  // on a timer — and at most once in thirty minutes however often they flick
  // between apps; a menu does not change by the minute. Each ask is the
  // version list only, unless something actually changed. A screen already
  // open keeps what it drew; the next one opened reads the new copy.
  useEffect(() => {
    if (!signedIn) return undefined;
    const onReturn = () => {
      if (document.visibilityState !== "visible") return;
      if (Date.now() - liveCheckedAt.current < 30 * 60_000) return;
      liveCheckedAt.current = Date.now();
      syncLive().catch(() => { /* keeps this phone's copies; next return tries again */ });
    };
    document.addEventListener("visibilitychange", onReturn);
    return () => document.removeEventListener("visibilitychange", onReturn);
  }, [signedIn]);

  // ---- "Mark present" straight from a notification ----
  useEffect(() => {
    // A graduate's classes are kept only until retire-graduated.sql runs, and
    // marking them would mean nothing.
    if (!ready || !classes.length || isGraduated(cohort)) return;
    const params = new URLSearchParams(window.location.search);
    const classId = params.get("mark");
    if (!classId) return;

    const date = params.get("date") || isoDate();
    const requested = params.get("status");
    const status = requested === "absent" ? "absent" : "present";
    const cls = classes.find((c) => c.id === classId);

    window.history.replaceState({}, "", "/");
    if (!cls) {
      say("That class is no longer on your timetable");
      return;
    }
    mark(cls, date, status);
    say(status === "absent" ? "Marked absent" : "Marked present");
  }, [ready, classes, mark, cohort]);

  // The service worker opens the app at /?focus=today when a notification's
  // body is tapped. Nothing reads that parameter — the app lands on Today
  // anyway, because Today is the default tab and the notification triggers a
  // fresh load — so all it does is sit in the address bar afterwards. Clear
  // it, and leave every other parameter alone: this runs after `ready`, so
  // Supabase has already consumed the OAuth `code` by now, but there is no
  // reason to touch what it hasn't.
  useEffect(() => {
    if (!ready) return;
    const params = new URLSearchParams(window.location.search);
    if (!params.has("focus")) return;
    params.delete("focus");
    const rest = params.toString();
    window.history.replaceState({}, "", rest ? `${window.location.pathname}?${rest}` : window.location.pathname);
  }, [ready]);

  // Back from Google's Gmail permission page: the mail screen that asked is
  // already the screen (see returnScreen), and it picks up the draft it was
  // asked for.
  // This clears the address bar, and puts the screen back should anything in
  // boot have moved it. Not tracked as an "open" — the student didn't open
  // it, they came back to it.
  //
  // The screen's code is fetched alongside boot rather than after it, so the
  // loader runs straight on instead of pausing on a blank page between the two.
  useEffect(() => {
    if (!returnScreen) return;
    (MAIL_SCREENS[returnScreen] ?? MAIL_SCREENS.leave).preload();
  }, [returnScreen]);
  useEffect(() => {
    if (!ready) return;
    const params = new URLSearchParams(window.location.search);
    if (params.get("leave") !== "draft") return;
    params.delete("leave");
    const rest = params.toString();
    window.history.replaceState({}, "", rest ? `${window.location.pathname}?${rest}` : window.location.pathname);
    setTab("utils");
    setSubScreen(returnScreen ?? "leave");
  }, [ready, returnScreen]);

  const turnOnAlerts = async () => {
    try {
      const result = await enableAlerts();
      if (result === "enabled") { setAlerts(true); say("Alerts on"); }
      else if (result === "denied") say("Notifications are blocked in your browser settings");
      else if (result === "needs-install") say("Add IIMPresent to your Home Screen first");
      else if (result === "misconfigured") say("Alerts aren't configured on this deployment");
      else say("This browser can't do alerts");
    } catch {
      say("Couldn't turn on alerts. Try again.");
    }
  };

  const moveSession = useCallback(async (cls, originalDate, change) => {
    if (readOnlyRef.current) return;
    try {
      await rescheduleSession(cls, originalDate, change);
      const [o, a] = await Promise.all([loadOverrides(), loadAttendance()]);
      setOverrides(o);
      setAttendance(a);
      say(change.newDate ? "Class moved" : "Saved — date not decided");
    } catch {
      say("Couldn't save that change. Try again.");
    }
  }, []);

  const undoMove = useCallback(async (classId, originalDate) => {
    try {
      await clearOverride(classId, originalDate);
      setOverrides(await loadOverrides());
      say("Put back as published");
    } catch {
      say("Couldn't undo that. Try again.");
    }
  }, []);

  /**
   * Render the app as a student of another year.
   *
   * Nothing is fetched for the admin themselves and nothing is written. The
   * timetable is synthesised from that cohort's published catalogue, so it is
   * the same rows a real student of theirs would have — but with ids that
   * exist in no table, so no attendance or reschedule could attach to them
   * even if a write slipped through.
   */
  const enterViewAs = async (entry) => {
    try {
      const payload = await loadCataloguePayload(entry.id);
      if (!payload?.courses?.length) {
        say("That schedule has no courses in it");
        return;
      }
      real.current = {
        ...real.current,
        classes, attendance, term, overrides,
      };
      readOnlyRef.current = true;
      setActiveCatalogue(payload);
      setViewAs({
        cohort: entry.cohort_year,
        label: entry.label,
        payload,
        section: sectionsOf(payload)[0] ?? null,
      });
      setTab("today");
      setSubScreen(null);
      say(`Viewing as the class of ${entry.cohort_year}`);
    } catch {
      say("Couldn't load that schedule");
    }
  };

  const exitViewAs = () => {
    const saved = real.current ?? {};
    readOnlyRef.current = false;
    setActiveCatalogue(saved.catalogue ?? null);
    setClasses(saved.classes ?? []);
    setAttendance(saved.attendance ?? []);
    setTerm(saved.term ?? null);
    setOverrides(saved.overrides ?? []);
    setViewAs(null);
    setTab("today");
    setSubScreen(null);
  };

  /**
   * Open a sub-screen on purpose, and count it. Back arrows and the switches
   * that happen as a side effect call setSubScreen directly, so a count is a
   * tap on the way in, never a return. An admin looking at another year's app
   * is inspecting it, not using it, so that is left out.
   */
  const openSub = (id, start = null) => {
    if (!readOnlyRef.current) track("open", id);
    // Any door but the one into POR details forgets the last trip there, so
    // Campus Services opened fresh starts on Medical again.
    setPorStart(id === "por" ? start : null);
    setSubScreen(id);
  };
  // Back from POR details goes to whichever screen sent the student there.
  const parentOf = (id) => (id === "por" && porStart?.from) || SUB_SCREEN_PARENT[id] || null;
  const backLabelOf = (id) => (id === "por" && porStart?.from === "campus"
    ? "Back to campus services" : SUB_SCREEN_BACK[id]);

  const startOver = () => {
    // Remember where the edit was launched from, so saving returns there
    // rather than dumping the student on Today.
    setReturnTab(tab);
    pickerDirty.current = false;
    setEditing(true);
  };

  const leaveEditing = () => {
    if (pickerDirty.current &&
        !confirm("Leave without saving? Your changes to the course list will be lost.")) return;
    pickerDirty.current = false;
    setEditing(false);
    setTab(returnTab ?? tab);
    setReturnTab(null);
  };

  // Stable identity: CoursePicker recomputes its dirty flag whenever this
  // prop changes, and App re-renders every time the clock ticks over a minute.
  const notePickerDirty = useCallback((dirty) => { pickerDirty.current = dirty; }, []);

  /**
   * The tab bar's real height, published as a CSS variable.
   *
   * Anything that floats above the bar — the basket dock, so far — needs to
   * know where its top edge is, and that is not a constant: the labels wrap
   * to two lines on a narrow phone and one on a wide one, and the safe-area
   * inset differs by device. A hardcoded 74px was right on the phone it was
   * measured on and wrong by a hair everywhere else, which is exactly how
   * something ends up looking like it is hugging the bar.
   */
  // Held as state rather than a ref so the second effect can depend on it:
  // the bar mounts well after the first render — sign-in comes first, and the
  // course picker takes it away while open — and a ref gives an effect
  // nothing to wait for.
  const [nav, setNav] = useState(null);

  // Measured after every render, which is what this has always done. The
  // observer below ought to make it redundant, and on a phone it very likely
  // does; but a bar that changed height without the observer noticing would
  // put the basket dock back to hugging the tab bar, and one rect read is a
  // cheap price for never finding out the hard way which browsers deliver
  // that notification and when.
  useEffect(() => { if (nav) publishNavHeight(nav); });

  // The watchers, on the other hand, only ever needed setting up once per
  // bar. Left on the effect above they were rebuilt on every render — a new
  // ResizeObserver every minute the clock ticked, and another callback queued
  // on `fonts.ready` each time, none of which learned anything the previous
  // one hadn't.
  useEffect(() => {
    if (!nav) return undefined;
    const publish = () => publishNavHeight(nav);

    // Three triggers, because no one of them is reliable on its own. The
    // observer is the right instrument but was measurably slow to land in
    // testing, leaving the dock a step out of place after a rotation; resize
    // and orientationchange cover that. `fonts.ready` matters more than it
    // looks — the labels are set in a web font, and they wrap differently
    // against the fallback, so the bar changes height once it swaps in.
    const ro = typeof ResizeObserver !== "undefined"
      ? new ResizeObserver(publish) : null;
    ro?.observe(nav);
    window.addEventListener("resize", publish);
    window.addEventListener("orientationchange", publish);
    document.fonts?.ready.then(publish).catch(() => {});

    return () => {
      ro?.disconnect();
      window.removeEventListener("resize", publish);
      window.removeEventListener("orientationchange", publish);
    };
  }, [nav]);

  // Shown only once the database has taken it. A failure throws back to the
  // picker, which says so and keeps the old picture on the card.
  const changeAvatar = useCallback(async (key) => {
    await setProfileAvatar(key);
    setAvatar(key);
  }, []);

  const handleSignOut = useCallback(async () => {
    if (!confirm("Sign out of IIMPresent? Your timetable and attendance stay on the server.")) return;
    await signOut();
  }, []);

  // ---- derived state ----
  // EVERY hook must sit above the early returns below. React identifies hooks
  // by call order, so a useMemo placed after `if (!ready) return ...` runs on
  // some renders and not others, and the component dies the moment that
  // condition flips. These two walk weeks of dates against every class, so
  // they are worth memoising — but only from up here.
  const iosNeedsInstall = useMemo(() => isIOS() && !isStandalone(), []);

  // While viewing as another cohort every screen reads synthesised data
  // instead of the admin's own. Kept as one substitution here rather than a
  // condition inside each screen, so no screen has to know the mode exists.
  const viewClasses = useMemo(
    () => (viewAs ? classesFromCatalogue(viewAs.payload, viewAs.section) : classes),
    [viewAs, classes],
  );
  const viewTerm = viewAs ? termFromCatalogue(viewAs.payload) : term;
  // A mark left on a class whose new date isn't decided doesn't count until it
  // is — see countedAttendance. Filtered once, here, so no screen can forget.
  const viewAttendance = useMemo(
    () => (viewAs ? EMPTY : countedAttendance(attendance, overrides, classes)),
    [viewAs, attendance, overrides, classes],
  );
  const viewOverrides = viewAs ? EMPTY : overrides;
  const readOnly = Boolean(viewAs);
  // Past 1 May of their graduating year. The timetable and attendance stay
  // with the batches still enrolled; a graduate finds a note in their place
  // and keeps everything else. Never while an admin views as another year.
  const graduated = !viewAs && isGraduated(cohort, now);

  const pendingCount = useMemo(
    () => (readOnly || graduated
      ? 0
      : unmarkedSessions(viewClasses, viewAttendance, viewTerm, now, 28, viewOverrides).length),
    [readOnly, graduated, viewClasses, viewAttendance, viewTerm, now, viewOverrides],
  );

  // ---- OLT: the tester's official copy, laid against their marks ----
  useEffect(() => {
    if (!isTester) return undefined;
    let gone = false;
    loadOltAttendance()
      .then((snap) => { if (!gone) setOltSnap(snap ?? null); })
      .catch((err) => {
        if (gone) return;
        setOltSnap(null);
        setOltError(err.message || "Couldn't load OLT's copy.");
      });
    return () => { gone = true; };
  }, [isTester]);

  // OLT's copy counts only when it is this term's: another term's dates pair
  // with nothing here.
  const oltForTerm = useCallback(
    (snap, t) => (snap?.fetched_at && termNumber(t?.label) !== null
      && termNumber(snap.term) === termNumber(t.label) ? snap : null),
    [],
  );

  const oltCheck = useMemo(() => {
    const snap = isTester && !readOnly ? oltForTerm(oltSnap, viewTerm) : null;
    if (!snap) return null;
    return compareWithOlt(
      attendanceBreakdown(viewClasses, viewAttendance, viewTerm, now, viewOverrides), snap,
    );
  }, [isTester, readOnly, oltForTerm, oltSnap, viewClasses, viewAttendance, viewTerm, now, viewOverrides]);

  /**
   * Every OLT read comes back through here, from the breakdown's OLT Sync and
   * from Profile's OLT screen alike. A fresh read for this term fills in each
   * class the student left unmarked with OLT's mark — Present or Absent, as
   * the owner asked — and says how many it filled. Marks the student made
   * are never touched here; where those disagree with OLT, the breakdown
   * lists them and the student decides.
   */
  const applyOltRead = useCallback((snap, fresh) => {
    setOltSnap(snap ?? null);
    setOltError("");
    const current = fresh && !readOnlyRef.current ? oltForTerm(snap, term) : null;
    if (!current) return 0;
    const { fill } = compareWithOlt(
      attendanceBreakdown(classes, countedAttendance(attendance, overrides, classes), term, new Date(), overrides),
      current,
    );
    for (const f of fill) mark(f.cls, f.date, f.olt);
    return fill.length;
  }, [oltForTerm, classes, attendance, overrides, term, mark]);

  const todaysOccurrences = useMemo(
    () => occurrencesOn(viewClasses, viewTerm, isoDate(now), viewOverrides),
    [viewClasses, viewTerm, now, viewOverrides],
  );

  // Waits for an idle moment after the tabs are on screen, so these fetches
  // never compete with Today's own first paint.
  const warmTabs = ready && !splashHeld && Boolean(session) && !porAccess;
  useEffect(() => {
    if (!warmTabs) return undefined;
    const go = () => { Timetable.preload(); Utils.preload(); Profile.preload(); };
    if (typeof requestIdleCallback !== "function") {
      const id = setTimeout(go, 1000);
      return () => clearTimeout(id);
    }
    const id = requestIdleCallback(go, { timeout: 3000 });
    return () => cancelIdleCallback(id);
  }, [warmTabs]);

  // ---- everything below this line may return early ----
  if (!ready || splashHeld) {
    return <Splash message={returnForDraft ? DRAFT_STEPS.drafting : undefined} task={returnForDraft} />;
  }
  if (!session) return <SignIn error={authError} />;
  // With a button: the installed app has no browser reload, so without one the
  // only way out of a failed first load was to close the app and reopen it.
  if (fatal) {
    return (
      <div className="shell">
        <div className="notice" style={{ marginTop: 40 }}>{fatal}</div>
        <button className="btn block" style={{ marginTop: 12 }} onClick={() => location.reload()}>
          Reload
        </button>
      </div>
    );
  }

  // A POR's role account. No tabs and no student screens: the dashboard is
  // the whole app for it.
  if (porAccess) {
    return (
      <div className="shell">
        <Masthead now={now} />
        <ScreenBoundary>
        <Suspense fallback={<ScreenLoading />}>
          <PorDashboard
            email={session.user?.email ?? ""}
            access={porAccess}
            onSignOut={async () => {
              if (!confirm("Sign out of the POR dashboard?")) return;
              await signOut();
            }}
          />
        </Suspense>
        </ScreenBoundary>
      </div>
    );
  }

  // A student whose year has no schedule yet. Deliberately ahead of the
  // course picker: with no catalogue of their own there is nothing to pick,
  // and the bundled fallback belongs to the other year.
  if (noSchedule && !classes.length && !viewAs) {
    return (
      <div className="shell">
        <Masthead now={now} />
        <NoSchedule
          email={session.user?.email}
          cohort={cohort}
          onSignOut={handleSignOut}
        />
      </div>
    );
  }

  // ---- the course picker ----
  // Only when asked for. It used to open by itself while nothing was saved,
  // and stay until something was; now a student with nothing picked lands on
  // Today like anyone else, with a reminder there and on the Timetable.
  if (!viewAs && editing) {
    const finish = async (saved) => {
      setClasses(saved);
      pickerDirty.current = false;
      setEditing(false);
      setTab(returnTab ?? "today");
      setReturnTab(null);
      // The first save is the moment alerts first mean something, so they
      // are offered then rather than to someone with no classes to alert on.
      if (!(await alertsActive())) await turnOnAlerts();
    };

    return (
      <div className="shell">
        {/* Always a way back now, first pick included: there is an app
            behind this screen whether or not anything has been saved. */}
        <Masthead
          now={now}
          onBack={leaveEditing}
          backLabel="Back without saving"
        />
        <ScreenBoundary>
        <Suspense fallback={<ScreenLoading />}>
          {/* Which picker to show is a property of the schedule, not of the
              student: a core curriculum is chosen by section, electives by
              course. Asking the catalogue means neither year needs to be
              named here, and a future programme works without a change. */}
          {catalogueKind() === "sections" ? (
            <SectionPicker
              existing={classes}
              onSaved={finish}
              onDirtyChange={notePickerDirty}
            />
          ) : (
            <CoursePicker
              existing={classes}
              onSaved={finish}
              onDirtyChange={notePickerDirty}
            />
          )}
        </Suspense>
        </ScreenBoundary>
      </div>
    );
  }

  // ---- main ----
  // Widened only for the plain grid view — the day columns are what
  // actually benefit from an iPad's extra width. Every other screen, this
  // one included when a sub-screen is open, reads as prose or a list and is
  // better off at the narrow column width it already has; stretching those
  // to a laptop would just make the lines long. The masthead widens with it
  // so its contents stay lined up with the page.
  const gridView = tab === "timetable" && !subScreen && !graduated;
  // Nothing picked. Viewing as another year always has the catalogue's
  // classes, so this is only ever the student's own state.
  const noCourses = !viewClasses.length;
  // Hidden until something is picked: with no classes there is nothing to
  // alert about, and stacked over the reminder it would compete with the one
  // thing worth doing first. The first save offers alerts anyway.
  // Not for a graduate either: their class alerts have stopped.
  const alertsBanner = !alerts && pushSupported() && !noCourses && !graduated;
  return (
    <>
      <Masthead
        now={now}
        onBack={subScreen ? () => setSubScreen(parentOf(subScreen)) : null}
        backLabel={backLabelOf(subScreen)}
        wide={gridView}
      />
      <div className={`shell${gridView ? " shell-grid" : ""}`}>
        {viewAs && (
          <ViewAsBar
            viewAs={viewAs}
            onSection={(letter) => setViewAs((v) => ({ ...v, section: letter }))}
            onExit={exitViewAs}
          />
        )}
        {/* Only one banner may say "add this to your home screen". The alerts
            banner already does when that is why alerts are off, and two of
            them stacked reads as a bug rather than as emphasis. */}
        {!(alertsBanner && iosNeedsInstall) && <InstallBanner />}

        {alertsBanner && (
          <div className={`banner${iosNeedsInstall ? " warn" : ""}`}>
            {iosNeedsInstall ? (
              <p>
                On iPhone, alerts only work once IIMPresent is on your Home Screen.
                Tap Share, then <strong>Add to Home Screen</strong>, and open it from there.
              </p>
            ) : (
              <>
                <p>Alerts are off. Turn them on to get a nudge before each class.</p>
                <button className="btn" onClick={turnOnAlerts}>Turn on alerts</button>
              </>
            )}
          </div>
        )}

        {/* The leave mail's loader stands in for it while its code arrives,
            so a return for a draft never shows a blank page mid-loader.
            Keyed by screen, so a page that failed to load is forgotten once
            the student goes elsewhere. */}
        <ScreenBoundary key={`${tab}/${subScreen ?? ""}`}>
        <Suspense
          fallback={returnForDraft && Boolean(MAIL_SCREENS[subScreen])
            ? <Splash message={DRAFT_STEPS.drafting} draw={false} task />
            : <ScreenLoading />}
        >
        {/* A graduate's Today and Timetable: the note in place of the
            schedule, with the way to what is still theirs. */}
        {(tab === "today" || tab === "timetable") && graduated && (
          <Graduated feature={tab} cohort={cohort} onUtils={() => { setTab("utils"); setSubScreen(null); }} />
        )}
        {tab === "today" && !graduated && (
          <Today
            occurrences={todaysOccurrences}
            attendance={viewAttendance}
            now={now}
            onMark={mark}
            readOnly={readOnly}
            noCourses={noCourses}
            pickKind={catalogueKind()}
            onPickCourses={startOver}
          />
        )}
        {tab === "timetable" && !graduated && subScreen === "calendar" && (
          <TermCalendar term={viewTerm} now={now} onBack={() => setSubScreen(null)} />
        )}
        {tab === "timetable" && !graduated && subScreen === "reschedule" && (
          <Reschedule
            classes={classes}
            term={term}
            overrides={overrides}
            now={now}
            onMove={moveSession}
            onClear={undoMove}
            onBack={() => setSubScreen(null)}
          />
        )}
        {tab === "timetable" && !graduated && subScreen === "attendance" && (
          <EditAttendance
            classes={viewClasses}
            attendance={viewAttendance}
            term={viewTerm}
            overrides={viewOverrides}
            now={now}
            onMark={mark}
            readOnly={readOnly}
            onBack={() => setSubScreen(null)}
          />
        )}
        {tab === "timetable" && !graduated && subScreen === "breakdown" && (
          <AttendanceBreakdown
            classes={viewClasses}
            attendance={viewAttendance}
            term={viewTerm}
            now={now}
            overrides={viewOverrides}
            // The signed-in student's own OLT copy, so not while viewing as
            // another cohort.
            showOlt={isTester && !readOnly}
            email={session.user?.email ?? ""}
            olt={oltSnap}
            oltError={oltError}
            onOltRead={applyOltRead}
            onMark={readOnly ? null : mark}
            onBack={() => setSubScreen(null)}
          />
        )}
        {/* The signed-in student's own record, so never offered while
            viewing as another cohort. */}
        {tab === "profile" && subScreen === "olt" && isTester && !readOnly && (
          <OltAttendance email={session.user?.email ?? ""} onRead={applyOltRead}
            onBack={() => setSubScreen(null)} />
        )}
        {tab === "profile" && subScreen === "admin" && isAdmin && (
          <ScheduleAdmin onBack={() => setSubScreen(null)} />
        )}
        {tab === "profile" && subScreen === "pordash" && isAdmin && (
          <PorDashboard admin email={session.user?.email ?? ""} onBack={() => setSubScreen(null)} />
        )}
        {tab === "utils" && subScreen === "contacts" && (
          <Utils onOpen={openSub} group="contacts" />
        )}
        {tab === "utils" && subScreen === "faculty" && (
          <Faculty classes={viewClasses} onBack={() => setSubScreen("contacts")} />
        )}
        {tab === "utils" && subScreen === "mess" && (
          <MessMenu now={now} onBack={() => setSubScreen(null)} />
        )}
        {tab === "utils" && subScreen === "por" && (
          <PorDetails start={porStart} onBack={() => setSubScreen(parentOf("por"))} />
        )}
        {/* The student's own address and name, not the viewed cohort's:
            viewing-as changes whose timetable is on screen, never whose
            mail this is. */}
        {tab === "utils" && subScreen === "mail" && (
          <Utils onOpen={openSub} group="mail" />
        )}
        {tab === "utils" && subScreen === "leave" && graduated && (
          <Graduated feature="leave" cohort={cohort} />
        )}
        {tab === "utils" && subScreen === "leave" && !graduated && (
          <LeaveMail
            email={session.user?.email ?? ""}
            accountName={session.user?.user_metadata?.full_name ?? session.user?.user_metadata?.name ?? ""}
            onBack={() => setSubScreen("mail")}
          />
        )}
        {tab === "utils" && subScreen === "hall" && (
          <HallBooking
            email={session.user?.email ?? ""}
            accountName={session.user?.user_metadata?.full_name ?? session.user?.user_metadata?.name ?? ""}
            onBack={() => setSubScreen("mail")}
          />
        )}
        {tab === "utils" && subScreen === "guest" && (
          <GuestEntry
            email={session.user?.email ?? ""}
            accountName={session.user?.user_metadata?.full_name ?? session.user?.user_metadata?.name ?? ""}
            onBack={() => setSubScreen("mail")}
          />
        )}
        {tab === "utils" && subScreen === "maps" && (
          <JMaps onBack={() => setSubScreen(null)} />
        )}
        {tab === "utils" && subScreen === "campus" && (
          <CampusServices now={now} onOpen={openSub}
                          start={porStart?.back?.tab} startHostel={porStart?.back?.hostel} />
        )}
        {tab === "utils" && !subScreen && <Utils onOpen={openSub} />}
        {tab === "timetable" && !graduated && !subScreen && (
          <Timetable
            classes={viewClasses}
            now={now}
            term={viewTerm}
            overrides={viewOverrides}
            consensus={readOnly ? EMPTY : consensus}
            onShowCalendar={() => openSub("calendar")}
            // Rescheduling writes, so it is not offered while viewing. Same
            // for accepting what the section reports, which is a move like
            // any other.
            onReschedule={readOnly ? null : () => openSub("reschedule")}
            onMove={readOnly ? null : moveSession}
            onShowBreakdown={() => openSub("breakdown")}
            onShowAttendance={() => openSub("attendance")}
            pendingCount={pendingCount}
            // Same condition as the breakdown's showOlt, so the button only
            // promises OLT Sync when the screen has it.
            oltSync={isTester && !readOnly}
            oltMismatches={oltCheck?.mismatches.length ?? 0}
            pickKind={catalogueKind()}
            onPickCourses={readOnly ? null : startOver}
          />
        )}
        {tab === "profile" && !subScreen && (
          <Profile
            session={session}
            avatarKey={avatar}
            onChangeAvatar={readOnly ? null : changeAvatar}
            classes={viewClasses}
            attendance={viewAttendance}
            term={viewTerm}
            now={now}
            overrides={viewOverrides}
            onChangeCourses={readOnly || graduated ? null : startOver}
            pickKind={catalogueKind()}
            // Attendance and its tools give way to a note; the rest of
            // Profile is the same for a graduate.
            graduated={graduated}
            cohort={cohort}
            onSignOut={handleSignOut}
            onScheduleAdmin={isAdmin && !readOnly ? () => openSub("admin") : null}
            onPorDashboard={isAdmin && !readOnly ? () => openSub("pordash") : null}
            // The other years' schedules, for an admin to look at the app as
            // one. On Profile with the other admin tools rather than across
            // the top of every tab; empty while already viewing as one, when
            // the bar's "Back to mine" is the way out.
            viewAsCohorts={isAdmin && !viewAs ? cohorts.filter((c) => c.cohort_year !== cohort) : []}
            onViewAs={enterViewAs}
            onOfficialAttendance={isTester && !readOnly && !graduated ? () => openSub("olt") : null}
            oltPassword={isTester && !readOnly && !graduated}
          />
        )}
        </Suspense>
        </ScreenBoundary>
      </div>

      {/* The fade and arrow over the foot of a page with more below it. */}
      <ScrollCue />

      <nav className="tabs" role="tablist" ref={setNav}>
        {TABS.map(([key, label, Icon]) => (
          <button
            key={key}
            className="tab"
            role="tab"
            aria-selected={tab === key}
            aria-label={label}
            onClick={() => {
              if (!readOnly) track("open", key);
              setTab(key);
              setSubScreen(null);
            }}
          >
            <span className="tab-icon">
              <Icon />
              {key === "timetable" && pendingCount > 0 && (
                <span className="tab-badge">{pendingCount > 9 ? "9+" : pendingCount}</span>
              )}
            </span>
            <span className="tab-label">{label}</span>
          </button>
        ))}
      </nav>

      {toast && <div className="toast" role="status">{toast}</div>}
    </>
  );
}

/**
 * Deliberately loud and always on screen. Someone reading a timetable that is
 * not theirs, with attendance that is empty because it does not exist, needs
 * to be told so on every tab — not just on the one where they switched.
 */
function ViewAsBar({ viewAs, onSection, onExit }) {
  const letters = sectionsOf(viewAs.payload);
  return (
    <div className="viewas-bar">
      <div className="viewas-what">
        Viewing as the <strong>class of {viewAs.cohort}</strong>
        {viewAs.section ? <> · section {viewAs.section}</> : null}
        <span className="viewas-note">
          Nothing is saved and marking is off. Attendance shows empty because
          none exists for this timetable.
        </span>
      </div>
      <div className="viewas-controls">
        {letters.length > 1 && (
          <select
            aria-label="Section"
            value={viewAs.section ?? ""}
            onChange={(e) => onSection(e.target.value)}
          >
            {letters.map((l) => <option key={l} value={l}>Section {l}</option>)}
          </select>
        )}
        <button className="mark" onClick={onExit}>Back to mine</button>
      </div>
    </div>
  );
}

/**
 * `onBack` is passed only on screens that were opened from another one — the
 * timetable's and Utils' sub-screens, schedule admin, and the course editor.
 * The tabs themselves are a flat choice rather than a stack, so nothing there
 * gets an arrow.
 */
function Masthead({ now, onBack = null, backLabel = "Back", wide = false }) {
  const label = now.toLocaleDateString(undefined, {
    weekday: "short", day: "numeric", month: "short",
  });

  // Its height, as --mast-h, for whatever pins itself just under it — J-Maps'
  // building card. Measured for the same reasons as the tab bar's --nav-h: the
  // safe-area inset differs by phone, and the wordmark is set in a web font.
  const bar = useRef(null);
  useEffect(() => {
    const el = bar.current;
    if (!el) return undefined;
    const publish = () => document.documentElement.style.setProperty(
      "--mast-h", `${Math.round(el.getBoundingClientRect().height)}px`,
    );
    publish();
    const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(publish) : null;
    ro?.observe(el);
    window.addEventListener("resize", publish);
    document.fonts?.ready.then(publish).catch(() => {});
    return () => {
      ro?.disconnect();
      window.removeEventListener("resize", publish);
    };
  }, []);

  return (
    <header className={`masthead${wide ? " masthead-wide" : ""}`} ref={bar}>
      <div className="masthead-left">
        {onBack && (
          <button className="masthead-back" onClick={onBack} aria-label={backLabel} title={backLabel}>
            <svg width="18" height="18" viewBox="0 0 18 18" fill="none" aria-hidden="true">
              <path
                d="M11 3.5 5.5 9l5.5 5.5"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          </button>
        )}
        <div className="wordmark">
          <Mark size={22} />
          <b>IIM<i>Present</i></b>
        </div>
      </div>
      <div className="masthead-date">{label}</div>
    </header>
  );
}
