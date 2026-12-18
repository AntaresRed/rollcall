/** Data-layer behaviour under bad or edge-case input. */
import {
  toMinutes, hhmm, pretty, inSession, breakOn, skipBudget, courseStats,
  expectedSessions, unmarkedSessions, occurrencesOn, attendanceKey, isoDate, weekdayOf,
  catalogueDrift, currentSlotOf, attendanceBreakdown, markableSessions,
  undecidedReschedules, countedAttendance, rescheduleProposals, proposalKey, termNumber,
  isGraduated, GRADUATED_FROM,
} from "../src/lib/api.js";
import { facultyDirectory, facultyCount } from "../src/lib/directory.js";
import { BUILDINGS, findRoom, venueNote, searchRooms, floorsOf, roomKey } from "../src/lib/rooms.js";
import { validateCatalogue, diffCatalogues, setActiveCatalogue, activeCatalogue, publishedMessage } from "../src/lib/catalogue.js";
import { hostels, bundledHostel, MEALS, weekOf, todayName, hostelById } from "../src/lib/menu.js";
import { validateDayMess, cleanDayMess, datasetsFrom, datasetTitle, KINDS, WEEK, MSG,
  publishErrorMessage, notSetUp, loadErrorMessage, NOT_SET_UP } from "../src/lib/datasets.js";
import { setLiveDatasets, setLiveDataset, liveDataset, planSync, applySync, restoreSavedLive,
  saveLive, resetLive } from "../src/lib/live.js";
import { syncLive } from "../src/lib/livesync.js";
import { CANTEENS, canteenById, filterMenu, countItems, basketFor, orderText, DIET_FILTERS,
  similarity, similarItems, SIMILAR_ENOUGH } from "../src/lib/nightmenu.js";
import { entryFor, appendOrder, textOf, isRepeat, dayLabel, clockOf, byDay, prune,
  toCsv, withoutOrder, historyFilename, CAP, KEEP_DAYS } from "../src/lib/orders.js";
import { insertLine, messageOf, edited, withAdded, isBehind, UNTOUCHED } from "../src/lib/finalmessage.js";
import { installRoute, browserHint, stillQuiet, QUIET_DAYS } from "../src/lib/install.js";
import { IDENTITY, splitBasket, mergeBasket } from "../src/lib/basket.js";
import { SHOPS, shopById, filterItems, hasDiet, shopPhone, shopPhones,
  basketFor as tuckBasket, orderText as tuckOrder, LOCATIONS,
  filterGrouped, hasCategories } from "../src/lib/tuck.js";
import { POR_MENU, nodeAt, trailOf, countUnder, searchPor, porLinks, linkKind, porTotal, porSize,
  searchAllPor, postLine, porLabel } from "../src/lib/por.js";
import { LEAVE_TO, LEAVE_CC, LEAVE_FIELDS, LEAVE_HOSTELS, BLANK_LEAVE, longDate, clock, hostelOf,
  leaveProblems, leaveBody, leaveSubject, leaveMailto, leaveGmailHref, leaveGmailAppHref,
  rememberedPart, startingLeave, leavePeriod } from "../src/lib/leavemail.js";
import { formDate, formWhen, formAnswers, formFilename, winAnsi, timesWidth, wrapText,
  fitBlock, formLayout, jpegInfo, buildPdf } from "../src/lib/leavepdf.js";
import { GMAIL_SCOPE, authUrl, callbackUrl, readCallback, heldToken, takeRoundTrip,
  mimeMessage, rawOf, gmailOpenHref, pendingKind, lastDraft, saveDraft } from "../src/lib/gmaildraft.js";
import { STUDENT_KEYS, studentPart, mergeStudent } from "../src/lib/student.js";
import { GUEST_TO, GUEST_CC, GUEST_FIELDS, STUDENT_FIELDS, BLANK_GUEST, guestProblems,
  numbersLookComplete, guestSubject, guestBody, guestMailto, guestGmailHref, guestGmailAppHref,
  startingGuest } from "../src/lib/guestmail.js";
import { mailtoHref, gmailComposeHref } from "../src/lib/mailhref.js";
import { HALL_TO, HALL_FIELDS, BLANK_HALL, hallSubject, hallNights, hallDate, hallBody, hallHtml,
  hallProblems, hallMailto, startingHall } from "../src/lib/hallmail.js";
import { guestLayout, guestFilename } from "../src/lib/guestpdf.js";
import { writePdf } from "../src/lib/formpdf.js";
import { idCopyKind, idCopyName, namedIdCopies, idCopiesBytes, prepareIdCopy, MAX_PDF_BYTES,
  MAX_ID_COPIES, MAX_TOTAL_BYTES } from "../src/lib/idcopy.js";
// The Edge Function's page reader. It imports nothing, so it runs here too.
import { formFields, formAction, postBackFields, selectOptions, readGrid, hasPasswordBox, hasOtpField,
  termKey, decodeEntities, TERM_SELECT, readDatewise, datewiseAgrees, courseKey, matchSubject,
} from "../supabase/functions/olt-attendance/parse.ts";
import { courseKey as appCourseKey, oltCourse, pairSessions, compareWithOlt } from "../src/lib/olt.js";
import { AVATARS, avatarByKey, avatarSvg, avatarSrc, usableExclusive, exclusiveSrc } from "../src/lib/avatars.js";
import { defaultHalves, halfShown, rowsForHalves, coursesForHalves, courseHalf,
  gridHasHalves, profileHasHalves, loadHalves, saveHalves } from "../src/lib/halves.js";
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import catalogue from "../src/data/catalogue-pgp2-2027-term-vi.json";
import porJson from "../src/data/por.json";
import tuckJson from "../src/data/tuck.json";
import { MEDICAL, PLACES, HOSTELS as CAMPUS_HOSTELS, hostelTab, dayName } from "../src/lib/campus.js";
import cataloguePgp1 from "../src/data/catalogue-pgp1-2028-term-iii.json";

let fail = 0;
const check = (name, cond) => {
  if (!cond) { fail++; console.log("  FAIL " + name); }
  else console.log("  ok   " + name);
};
const survives = (name, fn) => {
  try { fn(); check(name, true); }
  catch (e) { fail++; console.log("  FAIL " + name + " -> " + e.message); }
};

const term = {
  term_start: "2026-08-24", pre_mid_end: "2026-09-27",
  post_mid_start: "2026-10-05", term_end: "2026-11-22",
  breaks: [{ from_date: "2026-10-19", to_date: "2026-10-25", label: "Puja" }],
};

console.log("time helpers");
for (const v of [undefined, null, "", "xx", 5, {}, [], NaN])
  survives("toMinutes(" + JSON.stringify(v) + ")", () => toMinutes(v));
for (const v of [undefined, null, "", "xx", {}])
  survives("pretty(" + JSON.stringify(v) + ")", () => pretty(v));
check("hhmm strips seconds", hhmm("18:00:00") === "18:00");
check("toMinutes NaN on junk", Number.isNaN(toMinutes("nope")));

console.log("\nterm windows");
survives("inSession with null term", () => inSession("full", "2026-09-01", null));
survives("inSession with term lacking breaks", () =>
  inSession("full", "2026-09-01", { ...term, breaks: undefined }));
check("Puja excluded", inSession("full", "2026-10-21", term) === false);
check("gap between windows excluded", inSession("full", "2026-10-02", term) === false);

console.log("\nbudget");
check("3cr => 5 skips", skipBudget({ total_classes: 20, min_pct: 75 }).allowedAbsences === 5);
check("1.5cr => 2 skips", skipBudget({ total_classes: 10, min_pct: 80 }).allowedAbsences === 2);
survives("skipBudget()", () => skipBudget());
survives("skipBudget(null)", () => skipBudget(null ?? undefined));
check("zero total doesn't divide by zero",
  skipBudget({ total_classes: 0, min_pct: 75 }).allowedAbsences === 0);

console.log("\ncourseStats");
survives("empty", () => courseStats([], []));
survives("class with no credit fields", () => courseStats([{ id: "a", subject: "X" }], []));
survives("attendance for an unknown subject", () =>
  courseStats([{ id: "a", subject: "X", total_classes: 20, min_pct: 75 }],
              [{ subject: "Ghost", status: "present" }]));
const st = courseStats(
  [{ id: "a", subject: "X", total_classes: 20, min_pct: 75, credits: 3 }],
  [{ subject: "X", status: "present" }, { subject: "X", status: "absent" },
   { subject: "X", status: "cancelled" }]);
check("cancelled excluded from pct", st[0].pct === 50);
check("cancelled doesn't spend a skip", st[0].skipsLeft === 4);

console.log("\noccurrences");
const cls = [
  { id: "w", subject: "W", day_of_week: 1, start_time: "10:15", end_time: "11:30", term_phase: "full" },
  { id: "d", subject: "D", session_date: "2026-09-10", day_of_week: 4, start_time: "16:15", end_time: "17:45", term_phase: "full" },
];
survives("empty classes", () => expectedSessions([], term, { from: "2026-09-01", to: "2026-09-30" }));
survives("null overrides", () => expectedSessions(cls, term, { from: "2026-09-01", to: "2026-09-30" }, undefined));
survives("override pointing at a deleted class", () =>
  expectedSessions(cls, term, { from: "2026-09-01", to: "2026-09-30" },
    [{ class_id: "gone", original_date: "2026-09-07", new_date: "2026-09-08", new_start: "10:15" }]));
survives("from after to", () => expectedSessions(cls, term, { from: "2026-09-30", to: "2026-09-01" }));
const moved = expectedSessions(cls, term, { from: "2026-09-01", to: "2026-09-30" },
  [{ class_id: "w", original_date: "2026-09-07", new_date: "2026-09-09", new_start: "14:30", new_end: "15:45" }]);
check("vacated date empty", !moved.some(o => o.date === "2026-09-07"));
check("lands on new date/time",
  moved.some(o => o.date === "2026-09-09" && hhmm(o.cls.start_time) === "14:30"));
check("every occurrence has a cls", moved.every(o => o.cls && o.cls.subject));
check("every occurrence has usable times",
  moved.every(o => !Number.isNaN(toMinutes(hhmm(o.cls.start_time)))));

console.log("\ncatch-up");
survives("no classes", () => unmarkedSessions([], [], term, new Date("2026-09-10")));
survives("attendance with missing fields", () =>
  unmarkedSessions(cls, [{ subject: null, class_date: null, start_time: null }], term, new Date("2026-09-10")));
const um = unmarkedSessions(cls, [], term, new Date("2026-09-10T23:00:00"), 28, []);
check("catch-up entries are occurrences", um.every(o => o.cls && o.date));

// Scope is the term calendar, not a rolling window. On 20 Oct the 28-day
// window would start 22 Sep, so everything in August is the part that used to
// be silently unreachable — and unfixable, since nothing else in the app can
// write attendance for a past date.
const wholeTerm = unmarkedSessions(cls, [], term, new Date("2026-10-20T23:00:00"), 28, []);
check("catch-up reaches back to the first day of term",
  wholeTerm.some(o => o.date === "2026-08-24"));
check("catch-up spans the whole term, not four weeks",
  wholeTerm.filter(o => o.date < "2026-09-22").length === 6);
check("catch-up still excludes the mid-term gap",
  !wholeTerm.some(o => o.date === "2026-09-28"));
check("catch-up still excludes break weeks",
  !wholeTerm.some(o => o.date === "2026-10-19"));
check("catch-up never reaches before the term began",
  wholeTerm.every(o => o.date >= term.term_start));

// A marked session stays out of the list however old it is.
const oldMarked = unmarkedSessions(cls,
  [{ subject: "W", class_date: "2026-08-24", start_time: "10:15", status: "present" }],
  term, new Date("2026-10-20T23:00:00"), 28, []);
check("an old session that was marked is not asked about again",
  !oldMarked.some(o => o.date === "2026-08-24") &&
  oldMarked.length === wholeTerm.length - 1);

// Without a calendar there is no term to scope by, so the rolling window is
// still the fallback — and it must stay bounded.
const noTerm = unmarkedSessions(cls, [], null, new Date("2026-10-20T23:00:00"), 28, []);
check("with no term the fallback window still applies",
  noTerm.every(o => o.date >= "2026-09-22"));

console.log("\neditable sessions");
survives("no classes", () => markableSessions([], [], term, new Date("2026-09-10")));
survives("null term", () => markableSessions(cls, [], null, new Date("2026-09-10")));

// "W" runs Mondays 10:15-11:30. Monday 7 Sep, checked at three moments.
const beforeIt = markableSessions(cls, [], term, new Date("2026-09-07T09:00:00"), 28, []);
const during   = markableSessions(cls, [], term, new Date("2026-09-07T10:45:00"), 28, []);
const afterIt  = markableSessions(cls, [], term, new Date("2026-09-07T12:00:00"), 28, []);
const onDate = (rows) => rows.filter(o => o.date === "2026-09-07").length;

check("a class that has not started cannot be marked", onDate(beforeIt) === 0);
check("a class in session can be marked", onDate(during) === 1);
check("a finished class can be marked", onDate(afterIt) === 1);

// The badge is narrower: it must not nag about a class you are sitting in.
check("the badge ignores a class still running",
  unmarkedSessions(cls, [], term, new Date("2026-09-07T10:45:00"), 28, [])
    .filter(o => o.date === "2026-09-07").length === 0);
check("and counts it once it has ended",
  unmarkedSessions(cls, [], term, new Date("2026-09-07T12:00:00"), 28, [])
    .filter(o => o.date === "2026-09-07").length === 1);

// Nothing beyond today, whatever the clock says.
const upToNow = markableSessions(cls, [], term, new Date("2026-09-10T23:00:00"), 28, []);
check("never lists a future date", upToNow.every(o => o.date <= "2026-09-10"));
check("spans the term, not a window", upToNow.some(o => o.date === "2026-08-24"));

// Existing marks come back on the session, which is what lets the screen show
// the current state and offer to change it.
const marks = [
  { subject: "W", class_date: "2026-08-24", start_time: "10:15", status: "present" },
  { subject: "W", class_date: "2026-08-31", start_time: "10:15", status: "cancelled" },
];
const withMarks = markableSessions(cls, marks, term, new Date("2026-09-10T23:00:00"), 28, []);
const at = (d) => withMarks.find(o => o.date === d);
check("a marked session carries its mark", at("2026-08-24").status === "present");
check("cancelled is carried through too", at("2026-08-31").status === "cancelled");
check("an unmarked session reports null", at("2026-09-07").status === null);
check("marked sessions are still listed, not filtered out",
  withMarks.length === upToNow.length);
check("newest first",
  withMarks.every((x, i, a) => i === 0 || a[i - 1].date >= x.date));

// The badge is the subset of these with no mark.
const badge = unmarkedSessions(cls, marks, term, new Date("2026-09-10T23:00:00"), 28, []);
check("the badge counts exactly the unmarked ones",
  badge.length === withMarks.filter(o => o.status === null).length);
check("and every one it counts really is unmarked",
  badge.every(o => o.status === null));

// With no term calendar the scope comes from the timetable instead of a
// rolling window: the old 28-day cut-off meant that in the one situation where
// the app knows least, it also stopped anyone fixing a mark after four weeks.
{
  const picked = (created_at) => [{ id: "w2", subject: "W", day_of_week: 1,
    start_time: "10:15", end_time: "11:30", term_phase: "full", created_at }];
  const seesFirstDay = (when, classes) =>
    markableSessions(classes, [], null, new Date(when), 28, [])
      .some(o => o.date === "2026-08-24");

  const onTime = picked("2026-08-24T08:00:00Z");
  check("no calendar: still editable well past four weeks",
    seesFirstDay("2026-09-23T12:00:00", onTime));
  check("no calendar: still editable months later",
    seesFirstDay("2026-12-22T12:00:00", onTime));
  check("no calendar: never reaches before the course was picked",
    markableSessions(onTime, [], null, new Date("2026-12-22T12:00:00"), 28, [])
      .every(o => o.date >= "2026-08-24"));

  // Re-picking courses for a new term moves the floor with them, which is what
  // stands in for a term boundary when there is no calendar to declare one.
  check("no calendar: a re-picked timetable drops the old term",
    !seesFirstDay("2027-01-15T12:00:00", picked("2026-12-07T08:00:00Z")));

  // A dropped course generates no sessions, so there is nothing to edit.
  check("no calendar: a dropped course has nothing to edit",
    markableSessions([], [], null, new Date("2026-10-23T12:00:00"), 28, []).length === 0);

  // A floor that cannot be read is worse than a conservative one.
  for (const bad of [undefined, null, "", "not-a-date"]) {
    check(`no calendar: ${JSON.stringify(bad)} created_at falls back to the window`,
      seesFirstDay("2026-09-13T12:00:00", picked(bad)) &&
      !seesFirstDay("2026-09-23T12:00:00", picked(bad)));
  }
  // A timestamp in the future is a clock disagreeing with itself.
  check("no calendar: a future created_at is ignored",
    seesFirstDay("2026-09-13T12:00:00", picked("2099-01-01T00:00:00Z")) &&
    !seesFirstDay("2026-09-23T12:00:00", picked("2099-01-01T00:00:00Z")));

  // And a corrupt one must not become a walk over twenty thousand days.
  const epoch = markableSessions(picked("1970-01-01T00:00:00Z"), [], null,
    new Date("2026-10-23T12:00:00"), 28, []);
  check("no calendar: an epoch created_at is clamped, not walked",
    epoch.length > 0 && epoch.length < 100 &&
    epoch.every(o => o.date >= "2025-09-18"));
}

console.log("\nattendance breakdown");
survives("empty", () => attendanceBreakdown([], [], term, new Date("2026-09-10")));
survives("null term", () => attendanceBreakdown(cls, [], null, new Date("2026-09-10")));
survives("attendance with missing fields", () =>
  attendanceBreakdown(cls, [{ subject: null, class_date: null, start_time: null }],
    term, new Date("2026-09-10")));

// Mondays from term_start to 2026-09-10: Aug 24/31, Sep 7 -> three "W"
// sessions. "D" is a fixed-date course on Sep 10 at 16:15, and the clock
// below is 23:00, so it has finished and counts too.
const bdNow = new Date("2026-09-10T23:00:00");
const bd = attendanceBreakdown(cls, [
  { subject: "W", class_date: "2026-08-24", start_time: "10:15", status: "present" },
  { subject: "W", class_date: "2026-08-31", start_time: "10:15", status: "absent" },
  { subject: "D", class_date: "2026-09-10", start_time: "16:15", status: "present" },
], term, bdNow, []);
const bdW = bd.find(r => r.subject === "W");
const bdD = bd.find(r => r.subject === "D");
check("every chosen course appears", bd.length === 2);
check("present counted", bdW.present === 1);
check("absent counted", bdW.absent === 1);
check("the unmarked session is the remainder", bdW.unmarked === 1);
check("buckets sum to the sessions held",
  bdW.present + bdW.absent + bdW.unmarked === bdW.expected);
check("percentage is of what was marked", bdW.pct === 50);
check("fixed-date course counted once", bdD.expected === 1 && bdD.present === 1);
check("worst first", bd[0].subject === "W");

// A class still to come today must not be reported as unmarked - at 09:00 the
// 10:15 Monday session has not happened yet.
const bdEarly = attendanceBreakdown(cls, [], term, new Date("2026-09-07T09:00:00"), []);
check("today's later class is not yet unmarked",
  bdEarly.find(r => r.subject === "W").expected === 2);

// A mark left behind on a session that was moved away belongs to no meeting.
const bdMoved = attendanceBreakdown(cls, [
  { subject: "W", class_date: "2026-08-31", start_time: "10:15", status: "present" },
], term, bdNow,
  [{ class_id: "w", original_date: "2026-08-31", new_date: "2026-09-14", new_start: "10:15" }]);
check("a mark on a vacated date is not counted",
  bdMoved.find(r => r.subject === "W").present === 0);

// Cancelled is reported, but stays out of the three-way split.
const bdCancelled = attendanceBreakdown(cls, [
  { subject: "W", class_date: "2026-08-24", start_time: "10:15", status: "cancelled" },
], term, bdNow, []);
const bdC = bdCancelled.find(r => r.subject === "W");
// "cancelled" can no longer be set, but a row written before it was retired
// can still arrive. It must read as a gap the student can fill — never as an
// absence, which would cost them a class they did attend or never had.
check("a retired cancelled row is not an absence", bdC.absent === 0);
check("a retired cancelled row is not counted as attended", bdC.present === 0);
check("a retired cancelled row reads as did-not-mark", bdC.unmarked === 3);

// Without a calendar the gap is unknowable, and must not be printed as zero.
const bdNoTerm = attendanceBreakdown(cls, [
  { subject: "W", class_date: "2026-08-24", start_time: "10:15", status: "present" },
], null, bdNow, []);
check("no term still counts the marks",
  bdNoTerm.find(r => r.subject === "W").present === 1);
check("no term reports unmarked as unknown, not zero",
  bdNoTerm.every(r => r.unmarked === null && r.expected === null));

// The per-session list is the evidence for the counts, so it has to agree
// with them rather than be a second walk that can drift.
check("sessions are listed", Array.isArray(bdW.sessions) && bdW.sessions.length === 3);
check("one session per counted meeting", bdW.sessions.length === bdW.expected);
check("session statuses match the buckets",
  bdW.sessions.filter(x => x.status === "present").length === bdW.present &&
  bdW.sessions.filter(x => x.status === "absent").length === bdW.absent &&
  bdW.sessions.filter(x => x.status === null).length === bdW.unmarked);
check("an unmarked session is null, not undefined or a string",
  bdW.sessions.some(x => x.status === null));
check("sessions are newest first",
  bdW.sessions.every((x, i, a) => i === 0 || a[i - 1].date >= x.date));
check("every session carries a usable date and time",
  bdW.sessions.every(x => /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(x.date) &&
    !Number.isNaN(toMinutes(x.start_time))));
check("the cancelled session appears in the list as cancelled",
  bdC.sessions.filter(x => x.status === "cancelled").length === 1);
check("a moved session is flagged as moved",
  attendanceBreakdown(cls, [], term, bdNow,
    [{ class_id: "w", original_date: "2026-08-31", new_date: "2026-09-14", new_start: "10:15" }])
    .find(r => r.subject === "W").sessions.every(x => x.date !== "2026-08-31"));
check("no term means no session list to show",
  bdNoTerm.every(r => r.sessions === null));

// A class marked while it is still running counts at once; unmarked, it waits.
const bdLive = attendanceBreakdown(cls, [
  { subject: "W", class_date: "2026-09-07", start_time: "10:15", status: "absent" },
], term, new Date("2026-09-07T10:30:00"), []);
check("a marked class in progress is counted",
  bdLive.find(r => r.subject === "W").absent === 1 &&
  bdLive.find(r => r.subject === "W").expected === 3);

// Profile's budgets and the breakdown must report the same misses. Marks on a
// vacated date, on a time the class doesn't meet, and before term all belong
// to no session the term held.
const stray = [
  { subject: "W", class_date: "2026-08-24", start_time: "10:15", status: "absent" },
  { subject: "W", class_date: "2026-08-31", start_time: "10:15", status: "absent" },
  { subject: "W", class_date: "2026-09-07", start_time: "14:00", status: "absent" },
  { subject: "W", class_date: "2026-03-02", start_time: "10:15", status: "absent" },
];
const strayMoves = [{ class_id: "w", original_date: "2026-08-31", new_date: "2026-09-14", new_start: "10:15" }];
const csTerm = courseStats(cls, stray, term, bdNow, strayMoves).find(r => r.subject === "W");
const bdTerm = attendanceBreakdown(cls, stray, term, bdNow, strayMoves).find(r => r.subject === "W");
check("Profile counts only marks on sessions held", csTerm.absent === 1);
check("Profile and the breakdown agree on misses", csTerm.absent === bdTerm.absent);
check("no term: Profile still counts every mark",
  courseStats(cls, stray).find(r => r.subject === "W").absent === 4);

console.log("\nkeys");
check("attendanceKey normalises seconds",
  attendanceKey("X", "2026-09-10", "16:15:00") === attendanceKey("X", "2026-09-10", "16:15"));




console.log("\nper-meeting phase (catalogue)");
try {
  // Rules that hold for any term's grid. This used to follow one Term V
  // course (MEOB) through the build, and Term VI has no course like it — a
  // check pinned to a real row stops testing anything once the row is gone.
  const meetingsOf = (c) => Object.values(c.sections ?? {}).flat();
  // A course that meets in both halves on different days carries the phase
  // on each meeting; one that meets in a single half carries it on the
  // course. Both at once would be read twice by the alert sweep.
  check("a meeting tagged with a half belongs to a full-term course",
    catalogue.courses.every((c) => c.phase === "full" || meetingsOf(c).every((m) => !m.phase)));
  check("a half-term course is 1.5 credits, 10 classes at 80%",
    catalogue.courses.filter((c) => c.phase !== "full")
      .every((c) => c.credits === 1.5 && c.total_classes === 10 && c.min_pct === 80));
  check("a course's meetings are all on a weekday 1-7 at a published slot",
    catalogue.courses.every((c) => meetingsOf(c).every((m) =>
      m.day >= 1 && m.day <= 7 && catalogue.slots.includes(m.start))));
} catch (err) {
  fail++; console.log("  FAIL catalogue check -> " + err.message);
}

console.log("\nfaculty directory");
survives("no arguments at all", () => facultyDirectory());
survives("junk query", () => facultyDirectory([], "((("));
survives("classes missing course_code", () => facultyDirectory([{ subject: "Bare" }], ""));
check("empty query returns everybody", facultyDirectory([], "").length === facultyCount);
check("every person has at least one office",
  facultyDirectory([], "").every((p) => p.offices.length > 0));
// Merged rather than listed twice: the sheet carries this person under their
// own name and again under their dean's title, with a different room, a
// different extension and a role address.
check("a dean's two rows collapse to one entry with two offices", (() => {
  const hits = facultyDirectory([], "peeyush mehta");
  return hits.length === 1 && hits[0].offices.length === 2
    && hits[0].title === "Dean Faculty & Research";
})());
check("search finds a room typed without its hyphen",
  facultyDirectory([], "k208").some((p) => p.name === "Abhipsa Pal"));
check("search finds an extension", facultyDirectory([], "2080").length >= 1);
check("every query token has to match",
  facultyDirectory([], "abhipsa zzzznotathing").length === 0);
check("unknown query is empty, not everybody",
  facultyDirectory([], "zzzznotathing").length === 0);
// Punctuation squashes to "", and every string contains "" — this used to
// return the whole directory.
check("a query of pure punctuation matches nobody",
  facultyDirectory([], "(((").length === 0);
// The catalogue's instructor emails came from a confident directory match in
// build_faculty.py, so the join back to a person here is exact.
check("a picked course tags its instructor", (() => {
  const code = catalogue.courses.find((c) => (c.instructors ?? []).some((i) => i.email))?.code;
  const rows = facultyDirectory([{ subject: "Some Course", course_code: code }], "");
  return rows.some((p) => p.courses.includes("Some Course"));
})());
check("mineOnly with no picked courses shows nobody",
  facultyDirectory([], "", true).length === 0);

console.log("");
console.log("room directions (J-Maps)");
survives("no venue", () => venueNote(null));
survives("unknown venue", () => venueNote("Somewhere else"));
check("an unknown venue has no note", venueNote("Somewhere else") === null);
check("every building has a map to reach it first",
  BUILDINGS.length === 4 && BUILDINGS.every((b) => /^https:\/\//.test(b.map) && b.rooms.length > 0));
check("every listed room says how to find it",
  BUILDINGS.every((b) => b.rooms.every((r) => r.description.length > 10)));
check("no room is listed twice, in any building",
  new Set(BUILDINGS.flatMap((b) => b.rooms.map((r) => roomKey(r.room)))).size ===
  BUILDINGS.reduce((n, b) => n + b.rooms.length, 0));
// Keyed loosely on purpose: the schedule has spelled one room several ways
// across terms, and directions vanishing over a hyphen is the failure this
// guards against.
check("punctuation and case don't matter",
  venueNote("l4") !== null && venueNote("l4") === venueNote("L-4") &&
  venueNote("AMPHI EAST 150") !== null && venueNote("AMPHI EAST 150") === venueNote("Amphi (East-150)"));
check("the schedule's names reach the room they mean",
  findRoom("Amphi (East-150)")?.room === "Amphi 150E" && findRoom("Amphi (West-100)")?.room === "Amphi 100W");
check("225 is CR-1", findRoom("225")?.room === "CR-1");
// OAB's L-4 is one digit short of an NAB number. Read as NAB, it would send
// a first-year to the wrong building.
check("OAB's L rooms aren't taken for NAB's",
  findRoom("L-4")?.building.id === "oab" && findRoom("L-21")?.building.id === "nab" &&
  venueNote("L-5") === null);
// K and M rooms open off a hallway, E and W off one side of CDPO: any number
// in the group gets the group's directions, listed or not.
check("an unlisted room in a hallway still gets its directions",
  findRoom("K-504")?.building.id === "nab" && venueNote("K-504") === venueNote("K-501") &&
  findRoom("K-504").floor === "4th" && findRoom("K-504").room === "K-504");
check("a hallway with no listed rooms is still covered", venueNote("M-503") !== null);
check("CDPO's E and W sides are covered by number",
  findRoom("E-210")?.building.id === "cdpo" && venueNote("W-101") !== venueNote("E-101"));
check("floors a series doesn't reach get nothing",
  ["W-301", "E-401", "L-41", "N-41"].every((r) => findRoom(r) === null));
// The P rooms: an FRTL lab on the ground and first floors and the Dean's
// office block above them. Each floor's P numbers share that floor's
// directions — P-301 and P-303 are faculty offices in the Dean's block.
check("each FRTL lab is on its own floor",
  findRoom("P-1")?.floor === "Ground" && findRoom("P-2")?.floor === "1st" &&
  venueNote("P-1") !== venueNote("P-2"));
check("FinLab is FRTL 2", findRoom("FinLab")?.room === "P-2");
check("every P-3xx room is in the Dean's office block",
  venueNote("P-301") !== null && venueNote("P-301") === venueNote("P-3") &&
  venueNote("P-303") === venueNote("P-3") && findRoom("P-303").floor === "2nd");
check("P-1xx and P-2xx rooms follow their floor's lab",
  venueNote("P-101") === venueNote("P-1") && findRoom("P-101").floor === "Ground" &&
  venueNote("P-205") === venueNote("P-2") && findRoom("P-205").floor === "1st");
check("P numbers above the second floor get nothing", findRoom("P-401") === null);
check("rooms sharing a landing share their words",
  venueNote("L-51") !== null && venueNote("L-51") === venueNote("L-52"));

check("a blank search finds nothing", searchRooms("").length === 0 && searchRooms("   ").length === 0);
check("a nonsense search finds nothing", searchRooms("zzzznope").length === 0);
{
  const rooms = (q) => searchRooms(q).flatMap((g) => g.rooms.map((r) => `${g.building.id}:${r.room}`));
  check("a room number finds its room", rooms("K-204").includes("nab:K-204"));
  check("without its hyphen too", rooms("k204").includes("nab:K-204"));
  check("a prefix finds the corridor", rooms("k5").includes("nab:K-501") && rooms("k5").includes("nab:K-507"));
  check("an unlisted hallway room is offered", rooms("K-504").includes("nab:K-504"));
  check("directions are searchable", rooms("tuck").includes("oab:L-1"));
  check("a building narrows the search",
    rooms("tata 211").includes("tata:211") && rooms("tata 211").every((r) => r.startsWith("tata:")));
  check("results come grouped in building order",
    searchRooms("first").map((g) => g.building.id).join() ===
    BUILDINGS.map((b) => b.id).filter((id) => searchRooms("first").some((g) => g.building.id === id)).join());
}
{
  const floors = floorsOf(BUILDINGS.find((b) => b.id === "nab"));
  check("floors start on the ground", floors[0]?.floor === "Ground");
  check("each floor appears once", new Set(floors.map((f) => f.floor)).size === floors.length);
  survives("no building", () => floorsOf(null));
}
// Every room a class meets in should come with directions. A miss means a new
// venue arrived with the schedule: add it to the rooms workbook.
{
  // Both catalogues: the first-year rooms are on its grid, not the second
  // years'. A room is published either as a course-level venue (electives) or
  // on a meeting (sections, where the room follows the section).
  const published = new Set();
  for (const cat of [catalogue, cataloguePgp1]) {
    for (const c of cat.courses) {
      if (c.venue) published.add(c.venue);
      for (const list of Object.values(c.sections ?? {})) {
        for (const m of list ?? []) if (m.room) published.add(m.room);
      }
    }
  }
  // Rooms shipped without directions on purpose, and why. Each must still be
  // on a grid and still lack directions: once one is added to the workbook,
  // or the course goes, its entry fails here until it is deleted.
  const UNMAPPED = {
    // Applied Imagination, Term VI. In the UFO Building opposite NH, which
    // the rooms workbook has no building (or Maps link) for yet. 2026-11-29.
    MCHV: "UFO Building, opposite NH",
  };
  const lost = [...published].filter((v) => !venueNote(v));
  const unexpected = lost.filter((v) => !(v in UNMAPPED));
  const stale = Object.keys(UNMAPPED).filter((v) => !published.has(v) || venueNote(v));
  if (unexpected.length) console.log("       no directions: " + unexpected.join(", "));
  if (stale.length) console.log("       drop from UNMAPPED: " + stale.join(", "));
  check("every class venue has directions, bar the known gaps",
    published.size > 0 && unexpected.length === 0);
  check("and every known gap is still one", stale.length === 0);
}

console.log("");
console.log("stale catalogue data on saved rows");
{
  // The exact shape that fired "Managing Global Cities" alerts in August: the
  // catalogue says post-mid, the row saved months ago still says full, and the
  // alert sweep reads only the row.
  const saved = { day_of_week: 3, end_time: "12:00:00", course_code: "MGC", section: "A",
    room: "Amphi (East-150)", term_phase: "full", credits: "1.5", total_classes: 10, min_pct: 80 };
  const fromCatalogue = { day_of_week: 3, end_time: "12:00", course_code: "MGC", section: "A",
    room: "Amphi (East-150)", term_phase: "post_mid", credits: 1.5, total_classes: 10, min_pct: 80 };

  const patch = catalogueDrift(saved, fromCatalogue);
  check("a stale term_phase is caught", patch.term_phase === "post_mid");
  check("and nothing else is dragged along with it", Object.keys(patch).length === 1);

  // Every one of these differences is a formatting artefact of the round trip
  // through Postgres, not a real change. Treating them as drift would rewrite
  // every row on every save.
  check("a row that already agrees needs no patch",
    Object.keys(catalogueDrift(fromCatalogue, fromCatalogue)).length === 0);
  check("seconds on a time are not a difference",
    catalogueDrift({ ...fromCatalogue, end_time: "12:00:00" }, fromCatalogue).end_time === undefined);
  check("a numeric returned as a string is not a difference",
    catalogueDrift({ ...fromCatalogue, credits: "1.5" }, fromCatalogue).credits === undefined);
  check("empty string and null both mean nothing on file",
    catalogueDrift({ ...fromCatalogue, section: "" }, { ...fromCatalogue, section: null }).section === undefined);

  check("a corrected venue is caught too",
    catalogueDrift({ ...fromCatalogue, room: "L-51" }, fromCatalogue).room === "Amphi (East-150)");
  check("corrected credit rules are caught",
    Object.keys(catalogueDrift(
      { ...fromCatalogue, credits: 3, total_classes: 20, min_pct: 75 }, fromCatalogue,
    )).length === 3);
  // These belong to the student, not the catalogue, and a re-save must not
  // reach in and reset them.
  check("the student's own mute setting is never touched",
    catalogueDrift({ ...fromCatalogue, muted: true }, { ...fromCatalogue, muted: false }).muted === undefined);
  survives("junk rows", () => catalogueDrift(null, undefined));
}

console.log("");
console.log("no term loaded");
// Fails closed: a half-term course can't be placed without the calendar, and
// guessing "yes" is what fired post-mid alerts from the first week of term.
check("a post-mid course is held", inSession("post_mid", "2026-08-28", null) === false);
check("a pre-mid course is held", inSession("pre_mid", "2026-08-28", null) === false);
check("a full-term course still runs", inSession("full", "2026-08-28", null) === true);
// With the calendar present nothing changes.
check("post-mid stays out of the pre-mid window", inSession("post_mid", "2026-08-28", term) === false);
check("post-mid runs once its half starts", inSession("post_mid", "2026-10-06", term) === true);
check("pre-mid runs in the pre-mid window", inSession("pre_mid", "2026-08-28", term) === true);
{
  // Catch up must not invent sessions for a course that isn't running: marking
  // one writes an attendance row for a class that never happened.
  const postMid = [{ id: "pm", subject: "Managing Global Cities", day_of_week: 5,
    start_time: "12:00", end_time: "13:30", term_phase: "post_mid" }];
  const asked = unmarkedSessions(postMid, [], null, new Date("2026-08-28T23:00:00"), 28, []);
  check("catch-up asks about nothing when the term is unknown", asked.length === 0);
}

console.log("");
console.log("finding the mark that belongs to a rescheduled meeting");
{
  const cls = { id: "c1", subject: "W", start_time: "10:15" };

  // Never moved: the meeting is where the timetable put it.
  const fresh = currentSlotOf(cls, "2026-09-07", null);
  check("an untouched meeting sits at its published slot",
    fresh.date === "2026-09-07" && fresh.start === "10:15");
  check("no override row is the same as none at all",
    currentSlotOf(cls, "2026-09-07", undefined).date === "2026-09-07");

  // Moved once. The attendance row went with it, so a second move has to look
  // for it there — this is the case that used to strand the mark.
  const moved = currentSlotOf(cls, "2026-09-07",
    { new_date: "2026-09-09", new_start: "14:30" });
  check("a moved meeting is looked for where it was moved to",
    moved.date === "2026-09-09" && moved.start === "14:30");
  check("and not at the date it was originally due", moved.date !== "2026-09-07");

  // Postgres hands times back with seconds.
  check("seconds on the override time are stripped",
    currentSlotOf(cls, "2026-09-07",
      { new_date: "2026-09-09", new_start: "14:30:00" }).start === "14:30");

  // Date not decided: new_date is null, so the mark is looked for at the
  // published slot — which is where rescheduleSession parks it.
  const undecided = currentSlotOf(cls, "2026-09-07",
    { new_date: null, new_start: null });
  check("a meeting with no date decided resolves to its published slot",
    undecided.date === "2026-09-07" && undecided.start === "10:15");

  survives("junk everywhere", () => currentSlotOf(null, "2026-09-07", null));
}

console.log("");
console.log("rescheduled, date not decided");
{
  const day = weekdayOf(new Date("2026-09-07T00:00:00"));
  const strat = { id: "u1", subject: "Strategy", day_of_week: day, start_time: "10:15",
    end_time: "11:45", term_phase: "full" };
  const other = { id: "u2", subject: "Pricing", day_of_week: day, start_time: "12:00",
    end_time: "13:30", term_phase: "full" };
  const classes = [strat, other];
  const waiting = { class_id: "u1", original_date: "2026-09-07", new_date: null, new_start: null };
  const movedOn = { class_id: "u2", original_date: "2026-09-07", new_date: "2026-09-08", new_start: "12:00" };
  const dropped = { class_id: "gone", original_date: "2026-09-01", new_date: null };

  // The list at the top of Reschedule, and the badge on its button.
  const list = undecidedReschedules([movedOn, waiting, dropped], classes);
  check("only reschedules with no date are waiting",
    list.length === 1 && list[0].class_id === "u1");
  check("and each carries its class", list[0].cls === strat);
  check("a dropped course's leftovers are not a to-do",
    !list.some((o) => o.class_id === "gone"));
  check("oldest first", undecidedReschedules([
    { class_id: "u1", original_date: "2026-09-14", new_date: null },
    { class_id: "u2", original_date: "2026-09-07", new_date: null },
  ], classes).map((o) => o.original_date).join() === "2026-09-07,2026-09-14");
  survives("no overrides or classes", () => undecidedReschedules(undefined, undefined));

  // It leaves its slot and lands nowhere, so nothing asks about it.
  const oneDay = { from: "2026-09-07", to: "2026-09-07" };
  check("the class is gone from the day it was due",
    !expectedSessions(classes, null, oneDay, [waiting]).some((s) => s.cls.id === "u1"));
  check("and the other class that day stays put",
    expectedSessions(classes, null, oneDay, [waiting]).some((s) => s.cls.id === "u2"));
  // Checked against that one meeting: Strategy runs weekly, so its other
  // weeks are rightly still asked about.
  const now = new Date("2026-09-10T18:00:00");
  const isThatMeeting = (s) => s.cls.id === "u1" && s.date === "2026-09-07";
  check("Edit attendance doesn't ask for a mark on it",
    !unmarkedSessions(classes, [], null, now, 28, [waiting]).some(isThatMeeting));
  check("while the same meeting, not rescheduled, is asked about",
    unmarkedSessions(classes, [], null, now, 28, []).some(isThatMeeting));

  // A mark made before it was rescheduled is kept, but counts for nothing.
  const marks = [
    { subject: "Strategy", class_date: "2026-09-07", start_time: "10:15", status: "absent" },
    { subject: "Pricing", class_date: "2026-09-08", start_time: "12:00", status: "present" },
  ];
  const counted = countedAttendance(marks, [waiting, movedOn], classes);
  check("the parked mark is left out of the totals",
    counted.length === 1 && counted[0].subject === "Pricing");
  check("so it costs no skip",
    courseStats(classes, counted).find((r) => r.subject === "Strategy").absent === 0);
  check("with nothing waiting, the very same array comes back",
    countedAttendance(marks, [movedOn], classes) === marks);
  check("once it has a date, the mark counts again",
    countedAttendance(marks, [{ ...waiting, new_date: "2026-09-09" }], classes).length === 2);
  check("seconds on a stored time don't let a parked mark slip through",
    countedAttendance([{ ...marks[0], start_time: "10:15:00" }], [waiting], classes).length === 0);
}

console.log("");
console.log("what the section reports");
{
  const day = weekdayOf(new Date("2026-09-07T00:00:00"));
  const mkt = { id: "u1", subject: "Marketing", section: "C", day_of_week: day,
    start_time: "10:15", end_time: "11:45", term_phase: "full" };
  const ops = { id: "u2", subject: "Operations", section: "B", day_of_week: day,
    start_time: "12:00", end_time: "13:30", term_phase: "full" };
  const classes = [mkt, ops];
  const report = {
    subject: "Marketing", section: "C",
    original_date: "2026-09-07", original_start: "10:15",
    new_date: "2026-09-12", new_start: "18:00", reports: 4,
  };

  const one = rescheduleProposals(classes, null, [report]);
  check("a corroborated move you haven't made is proposed",
    one.length === 1 && one[0].cls === mkt && one[0].newDate === "2026-09-12");
  check("and says how many people recorded it", one[0].reports === 4);

  // A report is only yours if it is about a session you actually sit in.
  check("a subject you don't take is not proposed",
    rescheduleProposals(classes, null, [{ ...report, subject: "Finance" }]).length === 0);
  check("another section's move is not yours",
    rescheduleProposals(classes, null, [{ ...report, section: "A" }]).length === 0);
  check("a different slot that day is a different session",
    rescheduleProposals(classes, null, [{ ...report, original_start: "14:30" }]).length === 0);
  check("a date the class doesn't run on is not proposed",
    rescheduleProposals(classes, null, [{ ...report, original_date: "2026-09-08" }]).length === 0);

  // Already decided for yourself. The override takes the session off the day,
  // so every one of these drops out without needing its own rule.
  const mine = { class_id: "u1", original_date: "2026-09-07",
    new_date: "2026-09-12", new_start: "18:00" };
  check("once you've made the same move it stops being news",
    rescheduleProposals(classes, null, [report], [mine]).length === 0);
  check("a move of your own somewhere else is not argued with",
    rescheduleProposals(classes, null, [report],
      [{ ...mine, new_date: "2026-09-14" }]).length === 0);
  check("nor is one still waiting for a date",
    rescheduleProposals(classes, null, [report],
      [{ class_id: "u1", original_date: "2026-09-07", new_date: null }]).length === 0);

  check("dismissing one hides it",
    rescheduleProposals(classes, null, [report], [],
      [proposalKey("u1", "2026-09-07")]).length === 0);
  check("and hides only that one",
    rescheduleProposals(classes, null, [report], [],
      [proposalKey("u2", "2026-09-07")]).length === 1);

  check("seconds on a stored time still match their slot",
    rescheduleProposals([{ ...mkt, start_time: "10:15:00" }], null,
      [{ ...report, original_start: "10:15:00", new_start: "18:00:00" }]).length === 1);

  const two = rescheduleProposals(classes, null, [
    { ...report, subject: "Operations", section: "B", original_start: "12:00",
      new_date: "2026-09-14", new_start: "08:30" },
    report,
  ]);
  check("proposals come in the order they'll happen",
    two.map((p) => p.newDate).join() === "2026-09-12,2026-09-14");

  survives("nothing reported", () => rescheduleProposals(classes, null, undefined));
  survives("no classes", () => rescheduleProposals([], null, [report]));
}

console.log("");
console.log("catalogue file names");
{
  // The file is what an admin picks on the upload screen, so it names the
  // batch and the term. Mirrors catalogue_filename in build_catalogue.py:
  // terms I-III are PGP1, IV-VI PGP2.
  const ROMAN = { i: 1, v: 5, x: 10 };
  const nameFor = (cat) => {
    const m = /\bTERM[-\s]*([IVX]+)\s*:/i.exec(cat?.term ?? "");
    if (!m || !cat.cohort_year) return null;
    const r = m[1].toLowerCase();
    let n = 0;
    for (let i = 0; i < r.length; i++) n += ROMAN[r[i]] < (ROMAN[r[i + 1]] ?? 0) ? -ROMAN[r[i]] : ROMAN[r[i]];
    return `catalogue-pgp${n <= 3 ? 1 : 2}-${cat.cohort_year}-term-${r}.json`;
  };
  check("the rule names Term VI for 2027",
    nameFor({ term: "TERM-VI: AY 2026-2027", cohort_year: 2027 }) === "catalogue-pgp2-2027-term-vi.json");
  check("and Term II for 2028",
    nameFor({ term: "TERM-II: AY 2026-2027", cohort_year: 2028 }) === "catalogue-pgp1-2028-term-ii.json");
  check("and Term IV as a second-year term",
    nameFor({ term: "TERM-IV: AY 2027-2028", cohort_year: 2029 }) === "catalogue-pgp2-2029-term-iv.json");

  const dir = path.join(process.cwd(), "src/data");
  const files = readdirSync(dir).filter((f) => f.startsWith("catalogue") && f.endsWith(".json"));
  const cats = files.map((f) => ({ f, cat: JSON.parse(readFileSync(path.join(dir, f), "utf8")) }));
  const misnamed = cats.filter(({ f, cat }) => nameFor(cat) !== f).map(({ f }) => f);
  if (misnamed.length) console.log("       misnamed: " + misnamed.join(", "));
  check("every bundled catalogue is named for its batch and term",
    files.length > 0 && misnamed.length === 0);
  // A new term's build lands beside last term's file; the old one has to go,
  // and the app's import move with it, or the bundle keeps last term.
  const perCohort = {};
  for (const { f, cat } of cats) (perCohort[cat.cohort_year] ??= []).push(f);
  const doubled = Object.values(perCohort).filter((fs) => fs.length > 1).flat();
  if (doubled.length) console.log("       one batch, two files: " + doubled.join(", "));
  check("one catalogue per batch", doubled.length === 0);
}

console.log("");
console.log("publish confirmation");
{
  // What publish_catalogue returns now, and what the September version did.
  const full = { term: "TERM-VI: AY 2026-2027", term_start: "2026-11-30", term_end: "2027-02-21",
    breaks: 3, courses: 28, rows_realigned: 0, term_label: "TERM-VI: AY 2026-2027", rows_fixed: 0 };
  check("the full reply reads as a sentence",
    publishedMessage(full) ===
      "Published TERM-VI: AY 2026-2027. 28 courses, 3 break periods, 2026-11-30 to 2027-02-21. No student rows needed correcting.");
  const old = { term_id: "x", term_label: "TERM-VI: AY 2026-2027", cohort_year: 2027, rows_fixed: 4 };
  check("the older reply still names the term and the rows",
    publishedMessage(old) === "Published TERM-VI: AY 2026-2027. 4 student class rows brought back in line.");
  check("one break, one row",
    /1 break period,/.test(publishedMessage({ ...full, breaks: 1 }))
      && /1 student class row brought/.test(publishedMessage({ ...full, rows_realigned: 1 })));
  for (const junk of [null, undefined, {}, "text"]) {
    const msg = publishedMessage(junk);
    check("nothing to go on still never prints undefined: " + JSON.stringify(junk),
      msg === "Published." && !/undefined|null/.test(msg));
  }
}

console.log("");
console.log("schedule upload validation");
{
  // The real deployed catalogue must always be publishable, or the admin
  // screen would refuse the very file the app is running on.
  const real = validateCatalogue(catalogue);
  if (!real.ok) console.log("       " + real.errors.join("; "));
  check("the live catalogue passes its own validator", real.ok);
  // And the first years' file, which is uploaded through the same screen.
  const pgp1 = validateCatalogue(cataloguePgp1);
  if (!pgp1.ok) console.log("       " + pgp1.errors.join("; "));
  check("the PGP1 catalogue passes it too", pgp1.ok);
  check("and is summarised correctly",
    real.summary.courses === catalogue.courses.length && real.summary.meetings > 0);

  for (const junk of [null, undefined, 42, "text", [], {}])
    survives("junk input " + JSON.stringify(junk), () => validateCatalogue(junk));
  check("an empty object is rejected", validateCatalogue({}).ok === false);
  check("a bare array is rejected", validateCatalogue([]).ok === false);

  const base = () => JSON.parse(JSON.stringify(catalogue));

  check("no courses is rejected", validateCatalogue({ ...base(), courses: [] }).ok === false);

  // Each of these would fail silently rather than loudly if it reached the
  // database, which is the whole reason the check exists.
  const noSections = base();
  noSections.courses[0].sections = {};
  check("a course nobody could pick is rejected", validateCatalogue(noSections).ok === false);

  const dupe = base();
  dupe.courses.push({ ...dupe.courses[0] });
  check("a duplicate course code is rejected", validateCatalogue(dupe).ok === false);

  const badDay = base();
  Object.values(badDay.courses[0].sections)[0][0].day = 9;
  check("a weekday outside 1-7 is rejected", validateCatalogue(badDay).ok === false);

  const badTime = base();
  Object.values(badTime.courses[0].sections)[0][0].start = "noon";
  check("a start time that isn't HH:MM is rejected", validateCatalogue(badTime).ok === false);

  const overlap = base();
  overlap.calendar.post_mid_start = overlap.calendar.pre_mid_end;
  check("overlapping teaching windows are rejected", validateCatalogue(overlap).ok === false);

  const backwards = base();
  backwards.calendar.breaks = [{ label: "X", from: "2026-10-25", to: "2026-10-19" }];
  check("a break that ends before it starts is rejected", validateCatalogue(backwards).ok === false);

  const noCal = base();
  delete noCal.calendar;
  check("a missing calendar is rejected", validateCatalogue(noCal).ok === false);
  check("every problem is reported, not just the first",
    validateCatalogue({ courses: [{}, {}] }).errors.length > 1);
}

console.log("");
console.log("what publishing would change");
{
  const base = () => JSON.parse(JSON.stringify(catalogue));
  const same = diffCatalogues(catalogue, base());
  check("an identical file changes nothing",
    !same.added.length && !same.removed.length && !same.changed.length &&
    !same.meetingsMoved.length && !same.calendarChanged.length);

  const next = base();
  next.courses[0].venue = "Somewhere else";
  const venueOnly = diffCatalogues(catalogue, next);
  check("a corrected venue shows as a change",
    venueOnly.changed.length === 1 && venueOnly.changed[0].fields.includes("venue"));
  check("and is not mistaken for a moved meeting", venueOnly.meetingsMoved.length === 0);

  const phased = base();
  phased.courses[0].phase = phased.courses[0].phase === "full" ? "post_mid" : "full";
  check("a corrected phase shows as a change",
    diffCatalogues(catalogue, phased).changed[0].fields.includes("phase"));

  // The case publishing cannot repair: saved rows are matched on day and
  // start time, so a moved meeting matches nothing.
  const moved = base();
  Object.values(moved.courses[0].sections)[0][0].start = "18:00";
  const movedDiff = diffCatalogues(catalogue, moved);
  check("a moved meeting is called out separately",
    movedDiff.meetingsMoved.includes(catalogue.courses[0].code));

  const dropped = base();
  const goneCode = dropped.courses.pop().code;
  check("a dropped course is listed", diffCatalogues(catalogue, dropped).removed.includes(goneCode));

  const addedCat = base();
  addedCat.courses.push({ ...addedCat.courses[0], code: "ZZNEW", name: "New" });
  check("a new course is listed", diffCatalogues(catalogue, addedCat).added.includes("ZZNEW"));

  const shifted = base();
  shifted.calendar.term_end = "2026-11-30";
  check("changed term dates are listed",
    diffCatalogues(catalogue, shifted).calendarChanged.includes("term_end"));

  survives("diffing junk", () => diffCatalogues(null, undefined));
}

console.log("");
console.log("swapping the live schedule");
{
  check("starts on the bundled copy", activeCatalogue().term === catalogue.term);
  // A failed fetch must not leave the app with no courses at all.
  setActiveCatalogue(null);
  check("null falls back to the bundled copy", activeCatalogue().courses.length > 0);
  setActiveCatalogue({ courses: [] });
  check("an empty catalogue falls back too", activeCatalogue().courses.length > 0);
  setActiveCatalogue({ term: "Term VI", courses: [{ code: "X", name: "X", sections: {} }] });
  check("a real payload takes effect", activeCatalogue().term === "Term VI");
  setActiveCatalogue(null);   // leave the module as we found it
  check("and can be put back", activeCatalogue().term === catalogue.term);
}

console.log("");
console.log("night canteen");
{
  const all = (c) => c.categories.flatMap(x => x.items);
  check("every canteen has items",
    CANTEENS.length > 0 && CANTEENS.every(c => all(c).length > 0));
  check("every item has a name",
    CANTEENS.every(c => all(c).every(i => i.name)));
  // Prices were taken out because they changed faster than the card could be
  // re-typed. Pinned, so a rebuild from an old workbook cannot bring them back.
  check("no item carries a price",
    CANTEENS.every(c => all(c).every(i => !("price" in i))));
  check("nor does any canteen carry a room-service charge",
    CANTEENS.every(c => !("room_service" in c)));
  check("every item carries a known diet",
    CANTEENS.every(c => all(c).every(i =>
      ["veg", "egg", "non-veg", "unknown"].includes(i.diet))));
  check("every canteen has a phone number",
    CANTEENS.every(c => /[0-9]{6}/.test(c.phone)));

  // LVH's list was copied from WH's, and the phone came along with it for a
  // while. A shared number is silent — the screen looks right and the order
  // walks to the wrong hostel — so it is checked rather than eyeballed.
  {
    const first = CANTEENS.map(c => c.phone.split("/")[0].replace(/\D/g, ""));
    check("no two canteens ring the same counter",
      new Set(first).size === first.length);
    check("and every number is a ten-digit mobile",
      first.every(n => /^[0-9]{10}$/.test(n)));
  }

  // The filter that matters. "Veg only" must never let meat or egg through:
  // this is the one bug in the whole screen that would actually harm someone.
  const veg = (c) => filterMenu(c, { diet: "veg" }).flatMap(x => x.items);
  check("Veg only shows no meat",
    CANTEENS.every(c => veg(c).every(i => i.diet !== "non-veg")));
  check("Veg only shows no egg either",
    CANTEENS.every(c => veg(c).every(i => i.diet !== "egg")));
  check("Veg only is not empty",
    CANTEENS.every(c => veg(c).length > 20));

  // An unconfirmed item is shown rather than hidden, and marked. Hiding it
  // would lose it; calling it veg would be asserting something unchecked.
  const anyUnknown = CANTEENS.some(c => all(c).some(i => i.diet === "unknown"));
  check("there are unconfirmed items to reason about", anyUnknown);
  check("an unconfirmed item survives the veg filter",
    CANTEENS.every(c => {
      const want = all(c).filter(i => i.diet === "unknown").length;
      return veg(c).filter(i => i.diet === "unknown").length === want;
    }));

  const nomeat = (c) => filterMenu(c, { diet: "nomeat" }).flatMap(x => x.items);
  check("No meat allows egg but not meat",
    CANTEENS.every(c => nomeat(c).every(i => i.diet !== "non-veg")) &&
    CANTEENS.some(c => nomeat(c).some(i => i.diet === "egg")));
  check("No meat is a superset of Veg only",
    CANTEENS.every(c => nomeat(c).length >= veg(c).length));

  // Search
  const first = CANTEENS[0];
  check("search narrows", countItems(filterMenu(first, { query: "paneer" })) > 0);
  check("search is case-insensitive",
    countItems(filterMenu(first, { query: "PANEER" })) ===
    countItems(filterMenu(first, { query: "paneer" })));
  check("every token must match",
    countItems(filterMenu(first, { query: "paneer zzzznope" })) === 0);
  check("an unmatched search is empty, not everything",
    countItems(filterMenu(first, { query: "zzzznope" })) === 0);
  check("a blank search shows everything",
    countItems(filterMenu(first, { query: "   " })) === countItems(first.categories));
  check("filters compose",
    filterMenu(first, { diet: "veg", query: "paneer" })
      .flatMap(x => x.items).every(i => i.diet !== "non-veg"));
  check("no empty category is ever returned",
    filterMenu(first, { query: "paneer" }).every(c => c.items.length > 0));

  // A photograph of the menu each list was transcribed from, because the
  // transcription is the thing that can be wrong. Not every canteen has one
  // yet — LVH is transcribed from WH's list and has no wall of its own
  // photographed — so this checks the shape and that the ones with pages
  // point at real, correctly named files.
  check("pages are always a list, even when empty",
    CANTEENS.every(c => Array.isArray(c.pages)));
  check("most canteens do have their menu photographed",
    CANTEENS.filter(c => c.pages.length > 0).length >= CANTEENS.length - 1);
  check("pages are served from the public folder",
    CANTEENS.every(c => c.pages.every(p => p.startsWith("/menu/night/"))));
  check("pages are numbered in order",
    CANTEENS.every(c => {
      const ns = c.pages.map(p => Number(p.match(/-(\d+)\.jpg$/)[1]));
      return ns.every((n, i) => i === 0 || n > ns[i - 1]);
    }));
  check("each canteen's pages are its own",
    CANTEENS.every(c => c.pages.every(p => p.includes(`/${c.id}-`))));

  // LVH is WH's menu plus one item. Worth pinning: a copied list is the kind
  // of thing that silently drifts or silently doubles.
  const lvh = CANTEENS.find(c => c.id === "lvh");
  const whm = CANTEENS.find(c => c.id === "wh");
  check("LVH exists", Boolean(lvh));
  check("LVH carries the wings", countItems(filterMenu(lvh, { query: "chicken wings" })) === 1);
  check("and nowhere else has them",
    CANTEENS.filter(c => countItems(filterMenu(c, { query: "chicken wings" })) > 0).length === 1);
  check("LVH is WH plus exactly that one item",
    countItems(lvh.categories) === countItems(whm.categories) + 1);
  check("no item is duplicated by the copy",
    CANTEENS.every(c => {
      const names = c.categories.flatMap(x => x.items.map(i => i.name));
      return new Set(names).size === names.length;
    }));

  // ---- the basket ----
  const wh = CANTEENS.find(c => c.id === "wh");
  const b = basketFor([
    { name: "Veg Roll", qty: 2 },
    { name: "Chicken Momo", qty: 1 },
  ]);
  check("the count is items, not lines", b.count === 3);
  check("an empty basket is empty", basketFor([]).count === 0);
  survives("no lines at all", () => basketFor(null));
  // A basket saved on a phone before prices were taken out still has them.
  const saved = basketFor([{ name: "Apple", price: "22/25", qty: 2 }]);
  check("an old saved price is dropped", saved.items[0].name === "Apple"
    && saved.items[0].qty === 2 && !("price" in saved.items[0]));

  // The message a human at the counter reads: what to cook, and for whom.
  const text = orderText(b.items, { room: "214", reg: "0446/62" });
  check("quantities lead each line", text.includes("2 x Veg Roll"));
  check("every basket line is in the message", text.includes("1 x Chicken Momo"));
  check("the room number is carried", text.includes("Room: 214"));
  check("the registration number is carried", text.includes("Reg. No: 0446/62"));

  // No prices anywhere: the counter's number is the only one.
  check("no line prices", !/Rs|₹/.test(text));
  check("no total", !/Total/i.test(text));
  check("no canteen header", !text.includes(wh.canteen));
  check("the item lines come first",
    text.indexOf("2 x Veg Roll") < text.indexOf("Room:"));

  const noted = orderText(b.items, { room: "214", notes: "less spicy, no onion" });
  check("the instructions are carried", noted.includes("less spicy, no onion"));
  check("and are labelled, not left as a loose line", noted.includes("Instructions:"));
  check("instructions sit with the food, above the address",
    noted.indexOf("Instructions:") < noted.indexOf("Room:"));
  check("no instructions means no empty label",
    !orderText(b.items, { room: "214", notes: "   " }).includes("Instructions"));

  const bare = orderText(b.items);
  check("nothing typed means no empty identity lines",
    !bare.includes("Room:") && !bare.includes("Reg. No:") && bare.includes("2 x Veg Roll"));
  check("blank fields are treated as nothing, not as a blank line",
    !orderText(b.items, { room: "  ", reg: " " }).includes("Room:"));
  check("one field on its own still goes",
    orderText(b.items, { room: "214" }).includes("Room: 214"));

  check("an unknown canteen falls back", canteenById("nope") === CANTEENS[0]);
  survives("no canteen at all", () => filterMenu(null, { diet: "veg" }));
  check("three diet filters offered", DIET_FILTERS.length === 3);
}

console.log("");
console.log("similar results");
{
  const wh = CANTEENS.find(c => c.id === "wh");
  const names = (list) => list.map(i => i.name);
  const near = (q, opts) => {
    const shown = filterMenu(wh, { query: q, ...opts }).flatMap(c => c.items).map(i => i.name);
    return similarItems(wh, q, { ...opts, exclude: shown });
  };

  // ---- the score ----
  check("a substring is a whole match", similarity("roll", "Veg Roll") === 1);
  check("case does not matter", similarity("VEG ROLL", "veg roll") === 1);
  check("a typo still scores well", similarity("chiken", "Chicken 65") > SIMILAR_ENOUGH);
  check("a missing letter too", similarity("panner", "Kadai Paneer") > SIMILAR_ENOUGH);
  check("an unrelated dish does not",
    similarity("chicken", "Cold Coffee") < SIMILAR_ENOUGH);
  check("nothing matches nothing", similarity("", "Veg Roll") === 0);
  check("and nothing is matched by nothing", similarity("roll", "") === 0);

  // A long name is mostly words you did not type; comparing whole strings
  // buried the one word that mattered.
  check("one near-miss word inside a long name still counts",
    similarity("cofee", "Special Cold Coffee") > SIMILAR_ENOUGH);

  // The lone "C" in "Chicken S/C Soup" used to hand a prefix bonus to every
  // query starting with c, which floated that soup above the real answer.
  check("a one-letter word in the name grants no bonus",
    similarity("buttar chiken", "Butter Chicken") >
    similarity("buttar chiken", "Chicken S/C Soup"));

  // ---- the suggestions ----
  const typo = near("chiken");
  check("a typo is rescued", typo.length > 0);
  check("and every suggestion is a chicken dish",
    typo.every(i => /chicken/i.test(i.name)));
  check("each says which section it came from",
    typo.every(i => typeof i.category === "string" && i.category.length > 0));
  check("suggestions are capped", near("chiken", { limit: 3 }).length <= 6);
  check("ranked, best first",
    typo.every((i, n) => n === 0 || typo[n - 1].score >= i.score));

  // The one that must never break: a suggestion is still the app putting a
  // dish in front of somebody.
  check("the veg filter applies to suggestions too",
    near("chiken", { diet: "veg" }).length === 0);
  check("no meat, no meat suggestions",
    near("chiken", { diet: "nomeat" }).every(i => i.diet !== "non-veg"));

  // A dish the canteen genuinely does not sell must come back empty rather
  // than reaching for the least-bad thing on the card.
  check("a dish that is not on the menu suggests nothing", near("biriyani").length === 0);
  check("gibberish suggests nothing", near("xyzzyqwe").length === 0);

  check("nothing already on screen is repeated",
    similarItems(wh, "chiken", { exclude: ["Chicken 65"] })
      .every(i => i.name !== "Chicken 65"));
  check("a one or two letter search suggests nothing",
    similarItems(wh, "ch").length === 0 && similarItems(wh, "c").length === 0);

  survives("no canteen", () => similarItems(null, "chiken"));
  survives("no query", () => similarItems(wh, ""));
  survives("punctuation only", () => similarItems(wh, "!!!"));
}

console.log("");
console.log("baskets");
{
  const cart = {
    canteen: "wh", lines: [{ name: "Veg Roll", qty: 2 }],
    room: "214", reg: "0446/62", notes: "less spicy",
  };
  const { who, order } = splitBasket(cart);

  // The split IS the feature: what goes to localStorage outlives the app,
  // what goes to sessionStorage dies with it.
  check("the room and reg number persist",
    who.room === "214" && who.reg === "0446/62");
  check("and nothing else does", Object.keys(who).sort().join() === "reg,room");
  check("the lines do not persist", !("lines" in who));
  check("nor do the instructions — those belong to one order",
    !("notes" in who) && order.notes === "less spicy");
  check("the order keeps everything else",
    order.canteen === "wh" && order.lines.length === 1);
  check("between them they lose nothing",
    Object.keys(who).length + Object.keys(order).length === Object.keys(cart).length);
  check("identity is the fields that outlive an order",
    IDENTITY.join() === "room,reg,place");

  // A fresh session: identity remembered, basket empty.
  const BLANK = { canteen: null, lines: [], room: "", reg: "", notes: "" };
  const reopened = mergeBasket(BLANK, who, null);
  check("reopening keeps the room number", reopened.room === "214");
  check("and the reg number", reopened.reg === "0446/62");
  check("but the basket is empty", reopened.lines.length === 0);
  check("and so are last order's instructions", reopened.notes === "");

  // Same session, after a reload.
  const reloaded = mergeBasket(BLANK, who, order);
  check("a reload keeps the basket", reloaded.lines.length === 1);
  check("along with who it is for",
    reloaded.room === "214" && reloaded.notes === "less spicy");

  // Anything that is not a basket is treated as no basket.
  check("a stored order with no lines is ignored",
    mergeBasket(BLANK, who, { canteen: "wh" }).lines.length === 0);
  check("every field is present even from an older shape",
    Object.keys(mergeBasket(BLANK, null, null)).sort().join() ===
    "canteen,lines,notes,reg,room");
  survives("nothing stored at all", () => mergeBasket(BLANK, null, null));
  survives("no cart to split", () => splitBasket(null));
}

console.log("");
console.log("tuck shops");
{
  check("all three shops are there", SHOPS.length === 3);
  check("each has items", SHOPS.every((s) => s.items.length > 0));
  check("every item has a name",
    SHOPS.every((s) => s.items.every((i) => i.name)));
  check("no item carries a price",
    SHOPS.every((s) => s.items.every((i) => !("price" in i))));
  check("no shop lists the same item twice",
    SHOPS.every((s) => new Set(s.items.map((i) => i.name)).size === s.items.length));

  const mohan = SHOPS.find((s) => s.id === "mohanda");
  const tagore = SHOPS.find((s) => s.id === "tagore");
  check("Mohan Da is there", Boolean(mohan) && mohan.name === "Mohan Da");
  check("and can be called", shopPhone(mohan) === "8100294443");
  // Literal, not Mohan Da's row: the header lists every number, the order
  // still goes to the first.
  const two = { phone: "8100294443 / 8240698156" };
  check("a second number is listed", shopPhones(two).join() === "8100294443,8240698156");
  check("but orders go to the first", shopPhone(two) === "8100294443");
  check("a half that isn't a mobile is dropped",
    shopPhones({ phone: "8100294443 / 2240" }).join() === "8100294443");

  check("Tagore can be called too", shopPhone(tagore) === "7602416780");
  // Each shop's own line. Sharing one would look right on screen and send
  // orders to the wrong counter, which is the kind of bug nobody reports.
  check("the two shops do not share a number",
    shopPhone(mohan) !== shopPhone(tagore));
  check("an unknown shop falls back", shopById("nope") === SHOPS[0]);

  // Printed at two prices nobody could explain. With no prices shown it is
  // simply one dish, and the counter knows what the second one buys.
  check("the unreadable two-price line is one item",
    mohan.items.filter((i) => i.name.startsWith("Boiled Egg (")).length === 1);
  check("the serial numbers are kept as printed, gaps and all",
    mohan.items.some((i) => String(i.sl) === "28") &&
    !mohan.items.some((i) => String(i.sl) === "27"));

  // Nobody has diet-checked these cards, so the filter must not appear —
  // a control that can only ever return "unconfirmed" looks broken.
  check("no diet has been recorded yet", hasDiet(mohan) === false);
  check("so everything reads as unconfirmed",
    mohan.items.every((i) => i.diet === "unknown"));
  check("and an unconfirmed item is never hidden by Veg only",
    filterItems(mohan, { diet: "veg" }).length === mohan.items.length);

  check("search narrows", filterItems(mohan, { query: "maggi" }).length > 0);
  check("search is case-insensitive",
    filterItems(mohan, { query: "MAGGI" }).length ===
    filterItems(mohan, { query: "maggi" }).length);
  check("every word has to match",
    filterItems(mohan, { query: "korean chicken" }).length === 1);
  check("an unmatched search is empty, not everything",
    filterItems(mohan, { query: "biryani" }).length === 0);
  check("a blank search shows everything",
    filterItems(mohan, { query: "" }).length === mohan.items.length);

  // ---- the splits ----
  // One printed line that is really several things to order. The reading is
  // declared in build_tuck.py and verified against the card there; what is
  // checked here is that the result reached the app intact.
  const named = (n) => mohan.items.find((i) => i.name === n);
  check("two unrelated dishes on one line became two items",
    named("Pav Bhaji") && named("Extra Pav"));
  check("and both still point at the line they were printed on",
    named("Pav Bhaji")?.sl === named("Extra Pav")?.sl);
  check("one dish twice became the dish and the dish with cheese",
    named("Vada Pav") && named("Vada Pav with Cheese"));
  check("two dishes on one line became two items",
    named("Chicken Steamed Momos (5 pieces)") && named("Veg Steamed Momos (5 pieces)"));
  check("a three-way line became three",
    named("Cold Bournvita") && named("Hot Bournvita") && named("Cold Coffee"));
  check("the combined lines are gone",
    !named("Pav Bhaji / Extra Pav") && !named("Upma / Poha"));
  check("no name is now duplicated",
    new Set(mohan.items.map((i) => i.name)).size === mohan.items.length);

  // The night canteens abbreviate with a slash too — S/C is Sweet Corn and
  // H/S is Hot and Sour — so those must survive untouched. Splitting them
  // would invent dishes the kitchen has never heard of.
  const nightNames = CANTEENS.flatMap((c) => c.categories.flatMap((k) => k.items.map((i) => i.name)));
  check("abbreviated soups are left whole", nightNames.includes("Veg S/C Soup"));
  check("and so are the hot and sour ones", nightNames.includes("Chicken H/S Soup"));
  check("a real either/or was split", nightNames.includes("Coffee (Hot)")
    && nightNames.includes("Coffee (Cold)"));
  check("and its combined form is gone", !nightNames.includes("Coffee (Hot/Cold)"));

  // ---- the sections ----
  check("Mohan Da's card is grouped", hasCategories(mohan));
  check("Tagore's card is grouped too", hasCategories(tagore));
  // A shop nobody has read into sections keeps the flat list. Tested against
  // a made-up shop rather than a real one: both real cards are grouped now,
  // and a test that quietly stops exercising its case is worse than no test.
  const ungrouped = { id: "x", items: [{ name: "Tea", diet: "veg" }] };
  check("a shop with no sections has none", !hasCategories(ungrouped));
  check("and grouping it returns null, not an empty list",
    filterGrouped(ungrouped, {}) === null);
  check("grouping loses nothing",
    filterGrouped(mohan, {}).reduce((n, c) => n + c.items.length, 0) === mohan.items.length);
  check("the sections are named in card order",
    filterGrouped(mohan, {})[0].name === "Sandwiches");
  check("Upma and Poha landed under Indian Breakfast",
    filterGrouped(mohan, {}).find((c) => c.name === "Indian Breakfast")
      ?.items.map((i) => i.name).sort().join() === "Poha,Upma");
  check("a search narrows the sections it returns",
    filterGrouped(mohan, { query: "maggi" }).every((c) =>
      c.items.every((i) => i.name.toLowerCase().includes("maggi"))));
  check("and drops the ones it empties",
    filterGrouped(mohan, { query: "maggi" }).length
      < filterGrouped(mohan, {}).length);
  check("a search matching nothing returns no sections",
    filterGrouped(mohan, { query: "zzzz" }).length === 0);
  survives("no shop to group", () => filterGrouped(null, {}));

  // ---- Tagore's own card ----
  // It used to carry a copy of Mohan Da's list under its own phone number,
  // which is the worst shape this data can take: a real counter answering
  // for someone else's menu. These pin the two apart.
  const tag = (n) => tagore.items.find((i) => i.name === n);
  check("Tagore has its own card now", tagore.items.length === 74);
  check("and it is not Mohan Da's",
    JSON.stringify(tagore.items.map((i) => i.name))
      !== JSON.stringify(mohan.items.map((i) => i.name)));
  check("its own items, off its own photographs",
    Boolean(tag("Plain Maggi")) && Boolean(tag("Fruit Chaat")));
  // The card prints "ROOM DELIVERY CHARGE 6" as its last row. That is a fee,
  // not something to put in a basket.
  check("the room delivery charge is not an item",
    !tagore.items.some((i) => /delivery/i.test(i.name)));
  check("and Tagore is still marked as delivering", tagore.delivers === true);
  check("as is Mohan Da, from its delivery rows", mohan.delivers === true);
  check("S/W is left alone — it abbreviates Sandwich, not a choice",
    tagore.items.some((i) => i.name === "Paneer Cheese Kulcha S/W"));
  check("its hot/cold drinks were split",
    Boolean(tag("Chocolate (Hot)")) && Boolean(tag("Chocolate (Cold)")));
  check("and its three-filling pasta became three",
    ["Tomato", "Cheese", "Mushroom"].every((f) => tag(`Maggi Pasta (${f})`)));
  // The photographs are where a price is read now, so they matter more.
  check("both shops offer their original menu",
    mohan.pages.length === 1 && tagore.pages.length === 3);

  // ---- Machaan ----
  // Its choices are second price columns rather than slashes, so the splits
  // are a reading of the layout; these pin that reading and its limits.
  const machaan = SHOPS.find((s) => s.id === "machaan");
  const mac = (n) => machaan?.items.find((i) => i.name === n);
  check("Machaan is there", machaan?.name === "Machaan");
  // The campus sheet's order, not the card's (the user's call, 2026-10-31).
  check("and orders go to the number the campus sheet lists first",
    shopPhone(machaan) === "8583083838");
  check("it is grouped, both pages photographed",
    hasCategories(machaan) && machaan.pages.length === 2);
  check("a boneless price became a boneless dish",
    Boolean(mac("Chicken Curry")) && Boolean(mac("Chicken Curry (Boneless)")));
  check("but not where the card prints none",
    Boolean(mac("Chicken Patiala")) && !mac("Chicken Patiala (Boneless)"));
  check("a chicken price on a soup became a chicken soup",
    Boolean(mac("Clear Soup (Veg)")) && Boolean(mac("Clear Soup (Chicken)")));
  check("a special thali sits beside the plain one",
    Boolean(mac("Veg Thali")) && Boolean(mac("Veg Thali (Special)")));
  check("the card's spelling is fixed so a search finds it",
    filterItems(machaan, { query: "paneer" }).some((i) => i.name === "Matar Paneer"));
  check("Lassi was printed twice and is listed once",
    machaan.items.filter((i) => i.name === "Lassi").length === 1);

  // ---- the basket ----
  const basket = [
    { name: "French Fries", qty: 2 },
    { name: "Paneer Masala Patty", qty: 1 },
  ];
  check("the count is items, not lines", tuckBasket(basket).count === 3);
  check("an empty basket is empty", tuckBasket([]).count === 0);
  survives("no lines at all", () => tuckBasket(null));
  // A phone may still hold a basket from when the same dish could be in it
  // at two prices. Nothing can tell those apart now, so they fold together.
  const folded = tuckBasket([
    { name: "Boiled Egg (1 piece)", price: 13, qty: 1 },
    { name: "Boiled Egg (1 piece)", price: 15, qty: 2 },
  ]);
  check("an old two-price basket folds into one line",
    folded.items.length === 1 && folded.items[0].qty === 3);
  check("and drops the prices", !("price" in folded.items[0]));

  const msg = tuckOrder(basket, {});
  check("quantities lead each line", msg.includes("2 x French Fries"));
  check("every basket line is in the message", msg.includes("1 x Paneer Masala Patty"));
  check("no prices or totals in the message", !/Rs|₹|Total|Subtotal/i.test(msg));
  check("nowhere chosen means no delivery line", !msg.includes("Deliver to:"));

  // ---- delivery ----
  // Where to bring it is still asked. What it costs to bring is not.
  check("the campus is listed once, in the workbook's order",
    LOCATIONS.join() === "NH,OH,Tagore,Annexe,NAB,OAB,Tata Hall,LVH,MDC,Family Quarters");
  const placed = tuckOrder(basket, { place: "LVH" });
  check("where it is going is in the message", placed.includes("Deliver to: LVH"));
  check("with no charge beside it", !/Delivery:|Rs/.test(placed));

  // ---- no payment ----
  // Payment was taken out with the prices: without a total there is nothing
  // for a UPI request to carry, and the counter is who gets paid.
  check("no shop carries payment details",
    SHOPS.every((s) => !["upi", "pay_note", "qr", "zones", "delivery"].some((k) => k in s)));
  check("nor the list of places", !JSON.stringify(tuckJson.locations).includes("fee"));

  survives("no shop at all", () => filterItems(null, { query: "x" }));
  survives("no options", () => filterItems(mohan));
  survives("no shop to phone", () => shopPhone(null));
}

console.log("");
console.log("install banner");
{
  // Which true thing the button can say depends entirely on the platform, so
  // the routing is the part worth pinning down.
  check("a stashed event means the OS sheet is reachable",
    installRoute({ deferred: {}, ios: false, standalone: false }) === "prompt");
  check("iPhone gets instructions, because there is no sheet to open",
    installRoute({ deferred: null, ios: true, standalone: false }) === "ios");
  check("an iPhone's stashed event would still win, if one ever arrived",
    installRoute({ deferred: {}, ios: true, standalone: false }) === "prompt");
  check("anything else is pointed at the browser menu",
    installRoute({ deferred: null, ios: false, standalone: false }) === "manual");

  // The one case that must never show a banner: it is already installed.
  check("already on the home screen, nothing is offered",
    installRoute({ deferred: null, ios: true, standalone: true }) === null);
  check("even with an event in hand",
    installRoute({ deferred: {}, ios: false, standalone: true }) === null);
  check("and once it has just been installed",
    installRoute({ deferred: {}, installed: true, ios: false, standalone: false }) === null);

  // These run where there is no window; a default parameter reaching for one
  // took out the sign-in screen before the smoke test caught it.
  survives("no arguments at all", () => installRoute());
  survives("an empty object", () => installRoute({}));

  // "Not now" lasts a day, so it clears the screen you are on and asks again
  // tomorrow rather than going quiet for a month.
  const noon = new Date("2026-09-04T12:00:00");
  const hoursAgo = (h) => new Date(noon.getTime() - h * 3600000).getTime();
  check("a dismissal lasts one day", QUIET_DAYS === 1);
  check("dismissed a minute ago is still quiet", stillQuiet(hoursAgo(0.02), noon));
  check("and eight hours later, still quiet", stillQuiet(hoursAgo(8), noon));
  check("but a day later it is offered again", !stillQuiet(hoursAgo(25), noon));
  check("never dismissed is not quiet", !stillQuiet(0, noon));
  check("a nonsense stamp is not quiet", !stillQuiet(null, noon));
  check("a stamp from the future is treated as spent",
    !stillQuiet(noon.getTime() + 86400000, noon));

  check("Chrome is named", browserHint("Mozilla/5.0 Chrome/120").includes("Chrome"));
  check("Edge is not mistaken for Chrome",
    browserHint("Mozilla/5.0 Chrome/120 Edg/120").includes("Edge"));
  check("Firefox is named", browserHint("Mozilla/5.0 Firefox/121").includes("Firefox"));
  check("an unknown browser still gets a sentence",
    browserHint("something else").length > 0);
  check("no user agent at all still gets a sentence", browserHint("").length > 0);
}

console.log("");
console.log("order history");
{
  // Literal shops and messages: the record is the text, and a test built on
  // real menu rows would stop testing anything the day a dish is renamed.
  const wh = { id: "wh", name: "WH" };
  const nh = { id: "nh", name: "NH" };
  const tagore = { id: "tagore", name: "Tagore" };
  const at = (mins) => new Date(Date.parse("2026-09-04T23:30:00") + mins * 60000);
  const msg = "2 x Veg Roll\n1 x Chicken Momo\n\nRoom: 214\nReg. No: 0446/62";

  const one = entryFor(wh, msg, { now: at(0) });
  check("the shop is recorded", one.canteen === "wh" && one.where === "WH");
  check("the message is kept word for word", one.message === msg);
  check("it is a night order unless said otherwise", one.kind === "night");
  check("a tuck order says so", entryFor(tagore, msg, { kind: "tuck" }).kind === "tuck");
  check("an unknown kind is not invented", entryFor(wh, msg, { kind: "lunch" }).kind === "night");
  check("the time is recorded", one.at === at(0).toISOString());
  check("surrounding whitespace is trimmed", entryFor(wh, "  hi \n").message === "hi");
  check("nothing else is recorded",
    Object.keys(one).sort().join() === "at,canteen,kind,message,where");

  // ---- entries from before the message was recorded ----
  const legacy = {
    at: at(-600).toISOString(), canteen: "wh", where: "WH", total: 191,
    items: [{ name: "Veg Roll", qty: 2, price: 86 }, { name: "Chicken Momo", qty: 1, price: 105 }],
    room: "214", reg: "0446/62",
  };
  check("an old entry is written back out as its message", textOf(legacy) === msg);
  check("an old entry with no room has just its dishes",
    textOf({ items: [{ name: "Maggi", qty: 1 }] }) === "1 x Maggi");
  check("an empty entry has no text", textOf({ items: [] }) === "" && textOf(null) === "");

  // ---- the list ----
  let h = appendOrder([], one);
  check("the first order is kept", h.length === 1);
  check("an empty message is not an order",
    appendOrder(h, entryFor(wh, "   ", { now: at(1) })).length === 1);

  h = appendOrder(h, entryFor(wh, msg, { now: at(1) }));
  check("a second tap on the same message does not double it", h.length === 1);
  check("but it moves the clock on", h[0].at === at(1).toISOString());
  check("and it is recognised as a repeat",
    isRepeat(one, entryFor(wh, msg, { now: at(1) })));

  h = appendOrder(h, entryFor(wh, msg + " extra", { now: at(2) }));
  check("an edited message is a different order", h.length === 2);

  h = appendOrder(h, entryFor(wh, msg, { now: at(21) }));
  check("the same message much later is a second order", h.length === 3);

  h = appendOrder(h, entryFor(nh, msg, { now: at(22) }));
  check("the same message to another canteen is its own order", h.length === 4);
  check("newest first", h[0].canteen === "nh");

  check("a repeat of an old entry is recognised against its rebuilt text",
    isRepeat({ ...legacy, at: at(0).toISOString() }, entryFor(wh, msg, { now: at(1) })));
  check("the same text to a tuck shop is not a repeat of a night order",
    !isRepeat(one, entryFor(wh, msg, { kind: "tuck", now: at(1) })));

  // ---- the window ----
  check("two months is the window", KEEP_DAYS === 60);
  const day = (n) => new Date(Date.parse("2026-09-04T20:00:00") - n * 86400000);
  const spread = [3, 20, 45, 59, 61, 200].map((n, i) =>
    entryFor(wh, `1 x Item ${i}`, { now: day(n) }));
  const kept = prune(spread, { now: day(0) });
  check("inside the window is kept", kept.length === 4);
  check("and it is the oldest that goes",
    kept.every(e => Date.parse(e.at) >= Date.parse(day(60).toISOString())));
  check("fifty-nine days still counts", kept.some(e => e.message === "1 x Item 3"));
  check("sixty-one days does not", !kept.some(e => e.message === "1 x Item 4"));

  // appendOrder prunes against the entry being added rather than the wall
  // clock, so a phone whose date has drifted forward cannot wipe a history
  // that is perfectly current.
  const old = entryFor(wh, "1 x Old", { now: day(30) });
  const older = entryFor(wh, "1 x Older", { now: day(50) });
  const added = appendOrder([old, older], entryFor(wh, "1 x New", { now: day(20) }));
  check("the window is measured from the history, not the clock", added.length === 3);
  check("and a far-future clock does not empty it",
    prune(added, { now: day(20) }).length === 3);
  check("an unreadable date is kept rather than dropped",
    prune([{ at: "nonsense", message: "x" }], { now: day(0) }).length === 1);

  const many = Array.from({ length: 500 }, (_, i) =>
    entryFor(wh, `1 x Item ${i}`, { now: day(1) }));
  check("a backstop cap still applies", prune(many, { now: day(0) }).length === CAP);

  // ---- reading it back ----
  const now = new Date("2026-09-04T23:59:00");
  check("today is Today", dayLabel("2026-09-04T23:30:00", now) === "Today");
  check("an order at 1am is yesterday's, and says so",
    dayLabel("2026-09-04T01:00:00", new Date("2026-09-05T12:00:00")) === "Yesterday");
  check("earlier in the week is named by its day",
    dayLabel("2026-09-01T22:00:00", now) === "Tuesday");
  check("older than a week is dated",
    dayLabel("2026-08-20T22:00:00", now) === "20 Aug");
  check("a broken date does not throw a label", dayLabel("not a date", now) === "");

  check("midnight reads as 12, not 0", clockOf("2026-09-05T00:14:00") === "12:14 am");
  check("noon reads as 12 pm", clockOf("2026-09-04T12:05:00") === "12:05 pm");
  check("late evening is pm", clockOf("2026-09-04T23:30:00") === "11:30 pm");
  check("a broken date has no clock", clockOf("nope") === "");

  const days = byDay([
    entryFor(wh, msg, { now: new Date("2026-09-04T23:30:00") }),
    entryFor(wh, msg, { now: new Date("2026-09-04T21:00:00") }),
    entryFor(wh, msg, { now: new Date("2026-09-03T23:00:00") }),
  ], now);
  check("orders group by day", days.length === 2);
  check("two orders on the first day", days[0].orders.length === 2);
  check("and the day is labelled once", days[0].label === "Today");

  // ---- the export ----
  // One row per order: the message is the record, and splitting somebody's
  // edited text back into dishes would be guessing at it.
  const csv = toCsv([one, entryFor(tagore, "1 x Maggi", { kind: "tuck", now: at(5) })]);
  check("the columns asked for",
    csv.split("\n")[0] === "Date,Time,Type,From,Message");
  check("the date is sortable", csv.includes("\n2026-09-04,23:30,Night canteen,WH,"));
  check("the message is one quoted cell, line breaks and all",
    csv.includes(`,"${msg}"\n`));
  check("a tuck order is labelled as one", csv.endsWith(",Tuck shop,Tagore,1 x Maggi"));
  check("an old entry exports its rebuilt message", toCsv([legacy]).endsWith(`"${msg}"`));
  // Orders saved before prices were taken out still carry a total.
  check("but not its old basket total", !toCsv([legacy]).includes("191"));

  const quoted = toCsv([entryFor(wh, 'Say "hi", please', { now: at(0) })]);
  check("quotes and commas in a message are escaped", quoted.includes('"Say ""hi"", please"'));

  check("an empty history exports just the header", toCsv([]).split("\n").length === 1);
  survives("no history to export", () => toCsv(null));

  // ---- removing one order ----
  const first = entryFor(wh, msg, { now: at(0) });
  const second = entryFor(wh, msg, { now: at(60) });
  const third = entryFor(nh, msg, { now: at(120) });
  const three = [third, second, first];

  check("removing one leaves the rest", withoutOrder(three, second.at).length === 2);
  check("and removes the right one",
    !withoutOrder(three, second.at).some(e => e.at === second.at));
  check("an identical message on another night stays",
    withoutOrder(three, second.at).some(e => e.at === first.at));
  check("removing something not there changes nothing",
    withoutOrder(three, "2026-01-01T00:00:00.000Z").length === 3);
  survives("no history to remove from", () => withoutOrder(null, first.at));
  check("a missing timestamp removes nothing", withoutOrder(three, undefined).length === 3);

  // ---- the file it saves as ----
  check("the export is dated", historyFilename(new Date(2026, 8, 4)) === "food-orders-2026-09-04.csv");
  check("and pads single digits", historyFilename(new Date(2026, 0, 7)) === "food-orders-2026-01-07.csv");
  check("a broken clock still names a file",
    /^food-orders-\d{4}-\d{2}-\d{2}\.csv$/.test(historyFilename(new Date("nonsense"))));
  survives("no history at all", () => byDay(null, now));
  survives("no shop", () => entryFor(null, msg, { now }));
  survives("no message", () => entryFor(wh, undefined, { now }));
}

console.log("");
console.log("final message");
{
  // Literal texts in the shape the order writers produce, so a change to a
  // menu cannot quietly hollow these out.
  const night2 = "1 x Veg Roll\n\nRoom: 214";
  const night3 = "1 x Veg Roll\n1 x Maggi\n\nRoom: 214";

  check("untouched, the message is what the basket writes",
    messageOf(UNTOUCHED, night2) === night2);
  check("a new dish goes after the last dish, above the room",
    insertLine(night2, "1 x Maggi") === night3);
  check("with no dishes left it goes first",
    insertLine("Room: 214", "1 x Maggi") === "1 x Maggi\nRoom: 214");
  check("into an empty message it is the message", insertLine("  ", "1 x Maggi") === "1 x Maggi");
  check("a line merely containing a number is not a dish",
    insertLine("Room 2 x block\n1 x Tea", "1 x Maggi") === "Room 2 x block\n1 x Tea\n1 x Maggi");

  // Editing: the text becomes the student's, and the base is taken once.
  let st = edited(UNTOUCHED, night2, "1 x Veg Roll, less spicy\n\nRoom: 214");
  check("an edit is what gets sent", messageOf(st, night2) === "1 x Veg Roll, less spicy\n\nRoom: 214");
  check("an edit alone is not behind", !isBehind(st, night2));
  const again = edited(st, "something newer", "typed more");
  check("typing again keeps the base from the first edit", again.finalBase === night2);

  // A dish added after the edit is appended, and the edit survives.
  st = withAdded(st, "1 x Maggi", night3);
  check("the new dish is appended to the edited text",
    st.final === "1 x Veg Roll, less spicy\n1 x Maggi\n\nRoom: 214");
  check("and when that was the whole change, it is not behind", !isBehind(st, night3));

  // On a tuck card the total moves with every dish, which the edited text
  // cannot be trusted to follow. That has to show.
  const tuck1 = "1 x Maggi — Rs 30\n\nTotal: Rs 30";
  const tuck2 = "1 x Maggi — Rs 30\n1 x Tea — Rs 10\n\nTotal: Rs 40";
  let t = edited(UNTOUCHED, tuck1, "1 x Maggi — Rs 30 (extra hot)\n\nTotal: Rs 30");
  t = withAdded(t, "1 x Tea — Rs 10", tuck2);
  check("a tuck dish is still appended", t.final.includes("1 x Tea — Rs 10\n\nTotal: Rs 30"));
  check("but a stale total is flagged", isBehind(t, tuck2));

  // Anything that is not a new dish is left alone and flagged.
  const moreRolls = "2 x Veg Roll\n\nRoom: 214";
  const e2 = edited(UNTOUCHED, night2, "custom");
  check("a quantity change is not written into an edit",
    messageOf(e2, moreRolls) === "custom");
  check("and says the message is behind", isBehind(e2, moreRolls));
  check("a room number changed after the edit is behind too",
    isBehind(e2, "1 x Veg Roll\n\nRoom: 301"));

  check("untouched is never behind", !isBehind(UNTOUCHED, night3));
  check("adding to an untouched message leaves it following the basket",
    withAdded(UNTOUCHED, "1 x Maggi", night3) === UNTOUCHED);
  survives("no state at all", () => withAdded(undefined, "1 x Maggi", night3));
}

console.log("");
console.log("day mess menu");
{
  const HOSTELS = hostels();
  check("every hostel has a full week",
    HOSTELS.length > 0 && HOSTELS.every(h => h.days.length === 7));
  check("every day names every meal",
    HOSTELS.every(h => h.days.every(d => MEALS.every(m => m in d.meals))));
  check("no meal is blank",
    HOSTELS.every(h => h.days.every(d => MEALS.every(m => d.meals[m].length > 0))));
  check("hostel ids are unique",
    new Set(HOSTELS.map(h => h.id)).size === HOSTELS.length);

  // The week starts on today and wraps. All seven days are always there —
  // the week is rotated, never trimmed — so nothing is ever unreachable.
  const sunday = new Date("2026-09-13T12:00:00");
  const wed = new Date("2026-09-09T12:00:00");
  check("today is the weekday it says", todayName(sunday) === "Sunday");
  check("Sunday is a Sunday", todayName(new Date("2026-09-13T23:59:00")) === "Sunday");

  const wk = weekOf(HOSTELS[0], wed);
  check("today comes first", wk[0].day === "Wednesday");
  check("and the rest follow in order",
    wk.map(d => d.day).join() ===
    "Wednesday,Thursday,Friday,Saturday,Sunday,Monday,Tuesday");
  check("seven days, none lost or repeated",
    wk.length === 7 && new Set(wk.map(d => d.day)).size === 7);

  // Sunday is the edge that a naive rotation drops: it is last in the stored
  // order, so slicing from it must still leave the whole week behind it.
  const sun = weekOf(HOSTELS[0], sunday);
  check("read on a Sunday, Sunday leads and Monday follows",
    sun[0].day === "Sunday" && sun[1].day === "Monday" && sun.length === 7);

  // Monday leads at index 0 already; the early return for that case must not
  // be mistaken for "not found" and leave the week unrotated by accident.
  const mon = weekOf(HOSTELS[0], new Date("2026-09-07T12:00:00"));
  check("read on a Monday, the week is unchanged",
    mon[0].day === "Monday" && mon[6].day === "Sunday");

  check("every hostel rotates the same way",
    HOSTELS.every(h => weekOf(h, wed).map(d => d.day).join() === wk.map(d => d.day).join()));
  check("today is in the week that marks it",
    wk.some(d => d.day === todayName(wed)));

  check("an unknown hostel falls back rather than throwing",
    hostelById("nope") === HOSTELS[0]);
  survives("no hostel at all", () => weekOf(null, wed));

  // OH publishes items served regardless of the day; losing them would
  // understate every one of its meals.
  const oh = HOSTELS.find(h => h.id === "oh");
  check("OH keeps its everyday offering",
    Boolean(oh) && Object.keys(oh.everyday).length === 4 && !oh.everyday._all);
  check("and the others do not invent one",
    HOSTELS.filter(h => h.id !== "oh").every(h => Object.keys(h.everyday).length === 0));

  // Serving times come from each hostel's own info sheet (2026-10-27). LVH's
  // menu was copied from WH's, which makes its times the likeliest thing to
  // be copied next — and a wrong closing time sends someone to a shut mess.
  // WH's snacks start at 5, the other three at 5:15, which is what shows they
  // are each hostel's own.
  const wh = HOSTELS.find(h => h.id === "wh");
  check("every hostel publishes a time for every meal",
    HOSTELS.every(h => MEALS.every(m => h.timings[m]?.length > 0)));
  check("timings only ever name a meal",
    HOSTELS.every(h => Object.keys(h.timings).every(m => MEALS.includes(m))));
  check("no other hostel has borrowed WH's times",
    HOSTELS.filter(h => h.id !== "wh").every(h => h.timings.Snacks !== wh.timings.Snacks));
}

console.log("");
console.log("POR dashboard: day mess menus");
{
  // A literal week, not a real hostel's: real menus get edited, and a test
  // built on one quietly stops testing anything when they do.
  const week = (fill = "Idli") => WEEK.map(day => ({
    day, meals: { Breakfast: fill, Lunch: "Dal", Snacks: "Tea", Dinner: "Roti" },
  }));
  const good = { id: "zz", name: "ZZ", everyday: {}, timings: { Lunch: "1 to 2" }, days: week() };
  const errs = (h, scope = "zz") => validateDayMess(h, scope).errors.join(" | ");

  check("a whole week passes", validateDayMess(good, "zz").ok);
  check("every bundled hostel would be accepted as it stands",
    ["nh", "oh", "lvh", "wh"].every(id => validateDayMess(bundledHostel(id), id).ok));

  check("a missing day is named",
    /Missing: Sunday/.test(errs({ ...good, days: good.days.slice(0, 6) })));
  check("a day twice over is refused even when all seven are present",
    !validateDayMess({ ...good, days: [...good.days, good.days[0]] }, "zz").ok);
  check("a menu published under another hostel's name is refused",
    /not "nh"/.test(errs(good, "nh")));
  check("a fifth meal is refused",
    /"Brunch" is not one of the four/.test(errs({ ...good,
      days: good.days.map((d, i) => (i ? d : { ...d, meals: { ...d.meals, Brunch: "x" } })) })));
  check("a field the screen doesn't read is refused",
    /Unexpected field/.test(errs({ ...good, phone: "9876543210" })));
  check("an essay in one meal is refused",
    /too long/.test(errs({ ...good, days: week("x".repeat(601)) })));
  check("a timing that is really a paragraph is refused",
    /Timings Lunch is too long/.test(errs({ ...good, timings: { Lunch: "x".repeat(61) } })));
  check("a timing against something that isn't a meal is refused",
    /Timings: "Supper"/.test(errs({ ...good, timings: { Supper: "9 PM" } })));
  check("no hostel name is refused", /no hostel name/.test(errs({ ...good, name: "  " })));

  const blank = validateDayMess({ ...good, days: week("") }, "zz");
  check("an empty meal is allowed", blank.ok);
  check("but said, by day and meal", /7 meals are empty.*Mon Breakfast/.test(blank.warnings.join()));

  survives("junk doesn't throw", () => {
    for (const v of [undefined, null, "", [], { days: "x" }, { days: [null] }, { everyday: [] }]) {
      validateDayMess(v, "zz");
    }
  });

  // What the form holds on its way to being published.
  const messy = cleanDayMess({
    id: "zz", name: " ZZ ",
    everyday: { Breakfast: "  Tea ", Lunch: "   " },
    timings: { Dinner: "", Snacks: " 5 PM " },
    days: [...week().reverse().slice(0, 6), { day: "Monday", meals: { Breakfast: " Poha " } }],
  });
  check("strings are trimmed", messy.name === "ZZ" && messy.everyday.Breakfast === "Tea");
  check("blank every-day and timing lines are dropped, not kept as empty boxes",
    !("Lunch" in messy.everyday) && Object.keys(messy.timings).join() === "Snacks");
  check("the week comes out Monday first whatever order it went in",
    messy.days.map(d => d.day).join() === WEEK.join());
  check("a meal left out comes back as blank, so the day still names all four",
    messy.days[0].meals.Breakfast === "Poha" && messy.days[0].meals.Lunch === "");
  check("and a cleaned menu passes", validateDayMess(messy, "zz").ok);

  // What students are shown once something is live.
  const nh = { ...good, id: "nh", name: "NH", days: week("Live dosa"),
    timings: { Breakfast: "7 AM to 9 AM" } };
  setLiveDatasets([
    { kind: "day-mess", scope: "nh", payload: nh },
    // Published with no timings at all: the dashboard still wins, and the
    // bundled times are not merged back in underneath (the user's rule,
    // 2026-10-27 — whatever the mess rep publishes is what is shown).
    { kind: "day-mess", scope: "lvh", payload: { ...nh, id: "lvh", name: "LVH", timings: {} } },
    // Says it is OH's but fails the checks: the bundle must win.
    { kind: "day-mess", scope: "oh", payload: { ...nh, id: "oh", days: [] } },
    // A kind this app does not read yet is ignored, not half-shown.
    { kind: "tuck", scope: "tagore", payload: { anything: true } },
    // A hostel the app has nowhere to show.
    { kind: "day-mess", scope: "zz", payload: good },
  ]);
  const shown = hostels();
  check("a published menu replaces the bundled one",
    shown.find(h => h.id === "nh").days[0].meals.Breakfast === "Live dosa");
  check("published timings replace the bundled ones",
    JSON.stringify(shown.find(h => h.id === "nh").timings) === '{"Breakfast":"7 AM to 9 AM"}');
  check("even when the published menu has none",
    Object.keys(shown.find(h => h.id === "lvh").timings).length === 0
    && Object.keys(bundledHostel("lvh").timings).length > 0);
  check("a hostel nobody published stays as built",
    shown.find(h => h.id === "wh") === bundledHostel("wh"));
  check("a published menu that fails the checks falls back to the bundle",
    shown.find(h => h.id === "oh") === bundledHostel("oh"));
  check("an unknown kind is not held", liveDataset("tuck", "tagore") === null);
  check("a hostel the bundle doesn't have is not invented",
    shown.length === 4 && !shown.some(h => h.id === "zz"));
  check("hostelById sees the live menu", hostelById("nh").days[0].meals.Breakfast === "Live dosa");

  setLiveDataset({ kind: "day-mess", scope: "wh", payload: { ...nh, id: "wh", name: "WH" } });
  check("publishing on this device shows at once, without a reload",
    hostelById("wh").days[0].meals.Breakfast === "Live dosa");

  setLiveDatasets([]);
  check("clearing goes back to the bundle", hostelById("nh") === bundledHostel("nh"));
  survives("no rows at all", () => { setLiveDatasets(null); setLiveDatasets(undefined); });

  // ---- nothing published: exactly today's app ----
  // The dashboard ships before anyone publishes. Until then a student must get
  // the very objects the bundle holds, not copies that merely look the same.
  resetLive();
  check("with nothing published, every hostel is the bundled object itself",
    ["nh", "oh", "lvh", "wh"].every(id => hostelById(id) === bundledHostel(id)));
  check("an empty version list asks for nothing and drops nothing",
    JSON.stringify(planSync([])) === JSON.stringify({ fetch: [], drop: [] }));
  applySync({ rows: [], drop: [] });
  check("and leaves the menus as built", hostelById("nh") === bundledHostel("nh"));

  // ---- syncing against the version list ----
  const v = (scope, version_id, kind = "day-mess") => ({ kind, scope, version_id });
  const row = (scope, version_id, fill = "Synced") => ({
    kind: "day-mess", scope, version_id,
    payload: { ...good, id: scope, name: scope.toUpperCase(), days: week(fill) },
  });

  check("a phone holding nothing fetches what is published",
    planSync([v("nh", 7), v("wh", 3)]).fetch.join() === "day-mess:nh,day-mess:wh");
  check("a kind this app can't show is never fetched",
    planSync([v("tagore", 2, "tuck")]).fetch.length === 0);
  survives("a version list with junk in it", () => planSync([null, {}, { kind: "day-mess" }, 7]));
  check("and junk asks for nothing", planSync([null, {}, { kind: "day-mess" }]).fetch.length === 0);

  applySync({ rows: [row("nh", 7), row("wh", 3)] });
  check("what was fetched is shown", hostelById("nh").days[0].meals.Breakfast === "Synced");
  check("the same versions again fetch nothing",
    planSync([v("nh", 7), v("wh", 3)]).fetch.length === 0);
  check("only the dataset whose version moved is fetched",
    planSync([v("nh", 8), v("wh", 3)]).fetch.join() === "day-mess:nh");
  check("a restore is a new version, so it is fetched like any change",
    planSync([v("nh", 9), v("wh", 3)]).fetch.join() === "day-mess:nh");
  const gone = planSync([v("wh", 3)]);
  check("a dataset the server no longer lists is dropped", gone.drop.join() === "day-mess:nh");
  applySync({ drop: gone.drop });
  check("and goes back to the bundled copy", hostelById("nh") === bundledHostel("nh"));

  // A payload this app refuses is remembered, so every return to the app
  // doesn't download it again — until a newer version replaces it.
  applySync({ rows: [{ ...row("oh", 4), payload: { id: "oh", days: [] } }] });
  check("a refused download leaves the bundled copy", hostelById("oh") === bundledHostel("oh"));
  check("and is not fetched again at the same version", !planSync([v("oh", 4)]).fetch.length);
  check("but is at the next", planSync([v("oh", 5)]).fetch.join() === "day-mess:oh");

  // ---- the copy saved on the phone ----
  const store = () => {
    const m = new Map();
    return { getItem: k => m.get(k) ?? null, setItem: (k, x) => m.set(k, String(x)), m };
  };
  const phone = store();
  saveLive(phone);
  resetLive();
  check("a fresh start begins from the bundle", hostelById("wh") === bundledHostel("wh"));
  restoreSavedLive(phone);
  check("and the saved copy is shown before any request",
    hostelById("wh").days[0].meals.Breakfast === "Synced");
  check("with its version, so nothing is downloaded again", planSync([v("wh", 3)]).fetch.length === 0);

  resetLive();
  const bad = store();
  bad.setItem("iimpresent-live-v1", "{not json");
  survives("a corrupted saved copy", () => restoreSavedLive(bad));
  check("is ignored", hostelById("wh") === bundledHostel("wh"));
  bad.setItem("iimpresent-live-v1", JSON.stringify({ items: [
    { kind: "day-mess", scope: "wh", version_id: 1, payload: { id: "wh", days: "old shape" } },
  ] }));
  restoreSavedLive(bad);
  check("so is a saved copy in a shape this app no longer accepts",
    hostelById("wh") === bundledHostel("wh"));

  // Merely touching localStorage can throw in a locked-down browser.
  const hostile = { getItem() { throw new Error("SecurityError"); }, setItem() { throw new Error("QuotaExceeded"); } };
  survives("a store that throws on read", () => restoreSavedLive(hostile));
  survives("a store that throws on write", () => saveLive(hostile));
  survives("no store at all", () => { restoreSavedLive(null); saveLive(null); });

  const one = store();
  applySync({ rows: [row("nh", 7)] });
  saveLive(one);
  applySync({ rows: [row("nh", 8, "Newer")] });
  saveLive(one);
  check("the phone keeps one copy per dataset, the newest",
    JSON.parse(one.m.get("iimpresent-live-v1")).items.length === 1 &&
    JSON.parse(one.m.get("iimpresent-live-v1")).items[0].version_id === 8);
  resetLive();
}

// Asynchronous, and the suite is bundled as CommonJS, which has no top-level
// await: so this runs as a promise the summary at the end waits for.
const later = [];
later.push((async () => {
console.log("");
console.log("POR dashboard: syncing with the server");
  // The failures that matter most are the ones before por-dashboard.sql has
  // even been run: every request fails, and students must see today's app.
  const week = (fill) => WEEK.map(day => ({
    day, meals: { Breakfast: fill, Lunch: "Dal", Snacks: "Tea", Dinner: "Roti" },
  }));
  const row = (scope, version_id, fill) => ({
    kind: "day-mess", scope, version_id,
    payload: { id: scope, name: scope.toUpperCase(), everyday: {}, timings: {}, days: week(fill) },
  });
  const missing = () => Promise.reject(Object.assign(new Error("Could not find the function public.live_versions"), { code: "PGRST202" }));
  const noStore = { getItem: () => null, setItem: () => {} };
  let asked = null;

  resetLive();
  let threw = false;
  await syncLive(undefined, { loadVersions: missing, storage: noStore }).catch(() => { threw = true; });
  check("before the SQL is run, the version request fails loudly to its caller", threw);
  check("and every hostel is still exactly as built",
    ["nh", "oh", "lvh", "wh"].every(id => hostelById(id) === bundledHostel(id)));

  await syncLive(undefined, {
    loadVersions: async () => [],
    loadDatasets: async (keys) => { asked = keys; return []; },
    storage: noStore,
  });
  check("with the SQL run but nothing published, nothing is downloaded", asked === null);
  check("and the menus are still as built", hostelById("nh") === bundledHostel("nh"));

  await syncLive(undefined, {
    loadVersions: async () => [{ kind: "day-mess", scope: "nh", version_id: 3 }],
    loadDatasets: async (keys) => { asked = keys; return [row("nh", 3, "Published")]; },
    storage: noStore,
  });
  check("the first publish downloads just that dataset", asked.join() === "day-mess:nh");
  check("and students see it", hostelById("nh").days[0].meals.Breakfast === "Published");

  asked = null;
  await syncLive(undefined, {
    loadVersions: async () => [{ kind: "day-mess", scope: "nh", version_id: 3 }],
    loadDatasets: async (keys) => { asked = keys; return []; },
    storage: noStore,
  });
  check("the next check, nothing changed, downloads nothing", asked === null);

  threw = false;
  await syncLive(undefined, { loadVersions: missing, storage: noStore }).catch(() => { threw = true; });
  check("a failed check keeps what the phone holds",
    threw && hostelById("nh").days[0].meals.Breakfast === "Published");

  threw = false;
  await syncLive(undefined, {
    loadVersions: async () => [{ kind: "day-mess", scope: "nh", version_id: 4 }],
    loadDatasets: () => Promise.reject(new TypeError("Failed to fetch")),
    storage: noStore,
  }).catch(() => { threw = true; });
  check("so does a download that fails halfway",
    threw && hostelById("nh").days[0].meals.Breakfast === "Published");
  check("and the changed version is asked for again next time",
    planSync([{ kind: "day-mess", scope: "nh", version_id: 4 }]).fetch.join() === "day-mess:nh");
  resetLive();
})());

console.log("");
console.log("POR dashboard: cards and messages");
{
  // The dashboard's list of cards.
  const cards = datasetsFrom([
    { email: "a", kind: "tuck", scope: "tagore" },
    { email: "a", kind: "day-mess", scope: "nh" },
    { email: "b", kind: "day-mess", scope: "nh" },
  ]);
  check("one card per dataset, however many accounts share it", cards.length === 2);
  check("what can be edited today comes first", cards[0].kind === "day-mess");
  check("titles read as words", datasetTitle("day-mess", "lvh") === "Day mess menu · LVH" &&
    datasetTitle("por-contacts", "all") === "POR contacts");
  // What a POR is told when a publish fails. The guide quotes these, and
  // tells them what to do about each, so the mapping has to hold.
  check("the policy refusing the account says so",
    publishErrorMessage({ code: "42501", message: "new row violates row-level security policy" }) === MSG.notAllowed);
  check("and is recognised by its words alone",
    publishErrorMessage({ message: "permission denied for table dataset_versions" }) === MSG.notAllowed);
  check("the server's own check is passed through, since it was written to be read",
    publishErrorMessage({ code: "P0001", message: "Monday has no meals." }) ===
      `${MSG.rejected} Monday has no meals.`);
  check("Chrome losing the network reads as offline",
    publishErrorMessage(new TypeError("Failed to fetch")) === MSG.offline);
  check("and Safari's way of saying it",
    publishErrorMessage(new TypeError("Load failed")) === MSG.offline);
  check("anything else is the general failure, not a stack trace",
    publishErrorMessage(new Error("duplicate key value")) === MSG.publishFailed &&
    publishErrorMessage(undefined) === MSG.publishFailed);
  check("every failure says students are unaffected, or how to fix it",
    [MSG.offline, MSG.publishFailed].every(m => /Nothing has changed for students/.test(m)));

  // Before por-dashboard.sql is run. Both errors are copied from what the
  // live app showed on 2026-10-19, so the wording PostgREST really uses.
  const noFunction = { code: "PGRST202",
    message: "Could not find the function public.live_versions without parameters in the schema cache" };
  const noTable = { code: "PGRST205", message: "Could not find the table 'public.por_access' in the schema cache" };
  check("a missing function reads as not set up", notSetUp(noFunction));
  check("so does a missing table", notSetUp(noTable));
  check("and is recognised by its words alone", notSetUp({ message: noTable.message }));
  check("both say the same plain thing, so whichever lands last doesn't matter",
    loadErrorMessage(noFunction, "x") === NOT_SET_UP && loadErrorMessage(noTable, "y") === NOT_SET_UP);
  check("a dropped connection is not mistaken for missing setup",
    !notSetUp(new TypeError("Failed to fetch")) &&
    loadErrorMessage(new TypeError("Failed to fetch"), MSG.loadFailed) === MSG.loadFailed);
  check("nor is the policy refusing an account",
    !notSetUp({ code: "42501", message: "permission denied for table por_access" }));
  survives("no error at all", () => { notSetUp(undefined); loadErrorMessage(null, "x"); });

  check("only kinds the app reads back are marked ready",
    Object.entries(KINDS).filter(([, k]) => k.ready).map(([id]) => id).join() === "day-mess");
}

console.log("");
console.log("POR details");
{
  // The six placement reps are listed twice on purpose — under CDPO, and
  // again on the Student Council where they also sit. Two copies of a phone
  // number is exactly the thing that drifts, so it is asserted rather than
  // trusted: same name, same number, both places.
  const groups = JSON.parse(JSON.stringify(porJson));
  const people = (id) => groups[id].sections.flatMap((s) => s.people);

  const reps = people("placement-representatives");
  const council = people("student-council");
  const crossListed = council.filter((p) => p.role === "Placement Representative");

  check("the placement reps list is intact", reps.length === 12);
  check("six of them are cross-listed on the Student Council",
    crossListed.length === 6);
  check("every cross-listed rep is a real placement rep",
    crossListed.every((c) => reps.some((r) => r.name === c.name)));
  check("and carries the same number in both places",
    crossListed.every((c) => {
      const match = reps.filter((r) => r.name === c.name);
      return match.length === 1 && match[0].phone === c.phone;
    }));
  check("nobody is cross-listed twice",
    new Set(crossListed.map((c) => c.name)).size === crossListed.length);
  check("every cross-listed rep has a usable number",
    crossListed.every((c) => /^[6-9]\d{9}$/.test(c.phone ?? "")));
  // "Abhishek Kumar" is also a SIG head on a different number; the one on the
  // council must be the placement rep's.
  check("the right Abhishek Kumar was cross-listed",
    crossListed.find((c) => c.name === "Abhishek Kumar")?.phone === "7605026267");
}

{
  // The menu is the hierarchy the council describes, not the workbook's tabs.
  check("five options at the top", POR_MENU.length === 5);
  check("in the order asked for",
    POR_MENU.map((n) => n.id).join(",") ===
    "student-council,cdpo,cultural-bodies,7-lakes-fest,sports-council");
  check("CDPO opens two", nodeAt(["cdpo"]).children.length === 2);

  // The fest team reaches the app through EXTRA_DATASETS in build_por.py
  // rather than through a sheet, so it is the one list a rebuild could
  // quietly drop. Pinned here, numbers included.
  {
    const fest = searchPor("7-lakes-fest", "");
    const people = fest.flatMap((s) => s.people);
    check("the fest team is there", people.length === 14);
    check("and everybody has a usable number",
      people.every((p) => /^[6-9][0-9]{9}$/.test(p.phone ?? "")));
    check("the roles are the seven given",
      new Set(people.map((p) => p.role)).size === 7);
    check("both coordinators are listed",
      people.filter((p) => p.role === "Overall Coordinator").length === 2);
    check("a number typed with a space was cleaned up",
      people.some((p) => p.name === "Neev Swarnakar" && p.phone === "9810899709"));
    check("the site and the feed are both linked",
      porLinks("7-lakes-fest").length === 2);
    check("and both are real absolute links",
      porLinks("7-lakes-fest").every((l) => /^https:\/\//.test(l.href) && l.label));
    // The chip's icon is read off its own address, so a mismatch between
    // the two is not expressible.
    const kindOf = (label) =>
      linkKind(porLinks("7-lakes-fest").find((l) => l.label === label).href);
    check("the Instagram chip gets the Instagram mark",
      kindOf("@7lakesfest_iimc") === "instagram");
    check("the website chip gets the globe", kindOf("7lakesfest.com") === "web");

    // Matched on the host, so a path cannot borrow somebody else's logo.
    check("a subdomain still counts",
      linkKind("https://www.instagram.com/x") === "instagram");
    check("but only the real host does",
      linkKind("https://7lakesfest.com/our-instagram") === "web");
    check("and not a lookalike domain",
      linkKind("https://instagram.com.example.net/x") === "web");
    check("anything unparseable is just a website",
      linkKind("not a url") === "web" && linkKind(null) === "web");

    check("a list with no links of its own gets an empty array",
      porLinks("student-council").length === 0);
    check("the same empty array every time, not a fresh one",
      porLinks("student-council") === porLinks("clubs"));
    check("the fest team is searchable like any other list",
      searchPor("7-lakes-fest", "kritika").flatMap((s) => s.people).length === 1);
  }
  check("Cultural Bodies opens three", nodeAt(["cultural-bodies"]).children.length === 3);
  // A node either opens a menu or shows people, never both — the screen picks
  // which to render on exactly that distinction.
  const walk = (nodes) => nodes.flatMap((n) => [n, ...walk(n.children ?? [])]);
  check("no node is both a menu and a list",
    walk(POR_MENU).every((n) => Boolean(n.children) !== Boolean(n.dataset)));
  check("every leaf resolves to people",
    walk(POR_MENU).filter((n) => n.dataset).every((n) => porSize(n.dataset) > 0));

  check("paths resolve", nodeAt(["cultural-bodies", "clubs"]).dataset === "clubs");
  check("a path that does not resolve is null", nodeAt(["nope", "clubs"]) === null);
  survives("no path at all", () => nodeAt());
  check("the trail names each step",
    trailOf(["cultural-bodies", "clubs"]).map((n) => n.label).join(" / ") ===
    "Cultural Bodies / Clubs");

  check("a branch counts everyone beneath it",
    countUnder(nodeAt(["cdpo"])) ===
    porSize("preparation-committee") + porSize("placement-representatives"));
  check("the total is every list added up",
    porTotal === POR_MENU.reduce((n, x) => n + countUnder(x), 0) && porTotal > 300);

  // Sports Council carries its captains in the same sheet, under a divider.
  const sports = searchPor("sports-council", "");
  check("sports keeps council and captains apart",
    sports.length === 2 && sports[0].label === "Sports Council" &&
    sports[1].label === "Sports Captains");

  // Two sheets, one screen — but a SIG is still tellable from a Chapter.
  const sigs = searchPor("sigs-chapters", "");
  check("SIGs and Chapters are merged but still tagged",
    sigs.some((s) => s.kind === "SIG") && sigs.some((s) => s.kind === "Chapter"));

  check("clubs keep one section per club", searchPor("clubs", "").length === 20);

  // Searching, including by the section name itself.
  const byName = searchPor("student-council", "Tushar");
  check("finds a person by name",
    byName.reduce((n, s) => n + s.people.length, 0) === 1);
  check("finds by post", searchPor("student-council", "treasurer").length >= 1);
  check("finds by role email", searchPor("student-council", "president@").length === 1);
  check("finds a whole club by its name", (() => {
    const hits = searchPor("clubs", "hult prize");
    return hits.length === 0;   // Hult Prize is a Chapter, not a Club
  })());
  check("and finds it on the screen that has it", (() => {
    const hits = searchPor("sigs-chapters", "hult");
    return hits.length === 1 && hits[0].people.length === 6;
  })());
  check("finds by phone number", (() => {
    const hits = searchPor("student-council", "7252895480");
    return hits.reduce((n, s) => n + s.people.length, 0) === 1;
  })());

  // Empty sections are dropped, so no heading is ever left over nothing.
  check("a search never leaves an empty section",
    searchPor("clubs", "avinash").every((s) => s.people.length > 0));
  check("every token has to match",
    searchPor("clubs", "avinash zzzznotathing").length === 0);
  check("a query of pure punctuation matches nobody",
    searchPor("clubs", "(((").length === 0);
  survives("an unknown dataset", () => searchPor("nope", "x"));
  check("an unknown dataset is empty", searchPor("nope", "").length === 0);

  // ---- the body on every row ----
  check("the post line joins post and body",
    postLine("President", "Consult Club") === "President · Consult Club");
  check("no post on file still names the body",
    postLine(null, "Placement Representatives") === "Placement Representatives");
  check("a post that already names its body isn't repeated",
    postLine("Hult Prize Lead", "Hult Prize") === "Hult Prize Lead");
  check("in any case",
    postLine("hult prize lead", "Hult Prize") === "hult prize lead");
  check("nothing on file stays blank", postLine("  ", "") === "");

  const allLists = ["student-council", "preparation-committee", "placement-representatives",
    "clubs", "sigs-chapters", "cultural-cell", "7-lakes-fest", "sports-council"];
  check("every POR row names its club or body", allLists.every((id) =>
    searchPor(id, "").every((s) => s.people.every((p) =>
      p.post && p.post.endsWith(s.label || porLabel(id))))));
  check("a club row names its club, not the list it's filed in",
    searchPor("clubs", "").every((s) => s.people.every((p) => !p.post.endsWith("Clubs"))));
  check("a single body's list is searchable by its own name",
    searchPor("cultural-cell", "cultural cell").reduce((n, s) => n + s.people.length, 0)
      === porSize("cultural-cell"));

  // ---- searching every list from the first screen ----
  const hult = searchAllPor("hult prize");
  check("a chapter is found without knowing which menu it's under",
    hult.length === 1 && hult[0].datasetId === "sigs-chapters");
  check("with everyone in it",
    hult[0]?.sections.reduce((n, s) => n + s.people.length, 0) === 6);
  check("and says where it's filed",
    hult[0]?.labels.join(" / ") === "Cultural Bodies / SIGs and Chapters");
  check("and carries the path that opens it",
    hult[0]?.path.join("/") === "cultural-bodies/sigs-chapters" && nodeAt(hult[0].path)?.dataset === "sigs-chapters");
  check("a club's name finds that club",
    searchAllPor("consult club").some((g) => g.datasetId === "clubs"
      && g.sections.some((s) => s.label === "Consult Club")));
  check("a single body is found by its name from the top too",
    searchAllPor("cultural cell").some((g) => g.datasetId === "cultural-cell"));
  // allLists is written in menu order, so positions in it must only climb.
  const positions = searchAllPor("president").map((g) => allLists.indexOf(g.datasetId));
  check("results come in menu order", positions.length > 1
    && positions.every((pos, i) => pos >= 0 && (i === 0 || pos > positions[i - 1])));
  check("an empty search shows the menu, not everyone",
    searchAllPor("").length === 0 && searchAllPor("   ").length === 0);
  check("punctuation alone finds nobody from the top either", searchAllPor("(((").length === 0);
  check("a search that matches nothing returns no groups",
    searchAllPor("zzzznotathing").length === 0);

  // Data integrity across every list.
  const everyone = Object.keys({
    "student-council": 1, "preparation-committee": 1, "placement-representatives": 1,
    clubs: 1, "sigs-chapters": 1, "cultural-cell": 1, "sports-council": 1,
  }).flatMap((id) => searchPor(id, "").flatMap((s) => s.people));
  check("every entry has a name", everyone.every((p) => p.name && p.name.trim()));
  check("every number on file is ten digits",
    everyone.every((p) => p.phone === null || /^[6-9]\d{9}$/.test(p.phone)));
  check("no sheet title was read as a person",
    !everyone.some((p) => /^(placement representatives|cultural cell|sports captains)$/i.test(p.name)));
  // The four corrections the build script applies.
  const sank = everyone.find((p) => /sankeerthana/i.test(p.name));
  check("the nine-digit number was corrected", sank?.phone === "6303444607");
  const algeria = everyone.find((p) => /algeria/i.test(p.name));
  const sourav = everyone.find((p) => p.name === "Sourav Deb");
  check("the swapped pair was put back",
    algeria?.phone === "8787415552" && sourav?.phone === "7449382453");
}

console.log("\nleave mail");
{
  const trip = {
    date: "2026-09-25", name: "  A Student ", reg: "0001/01", phone: "9876543210",
    hostel: "NH", hostelOther: "", room: "214",
    departDate: "2026-10-02", departTime: "18:00", returnDate: "2026-10-06", returnTime: "09:05",
    address: "12 Park Street\nKolkata 700016", reason: "Family function", info: "",
  };

  check("hostels are the five, Annexe and Tagore separate",
    LEAVE_HOSTELS.join() === "NH,OH,LVH,Annexe,Tagore");
  check("recipients are exactly the office's list",
    LEAVE_TO.join() === "pgpoffice@iimcal.ac.in,aso@iimcal.ac.in"
    && LEAVE_CC.join() === "securityofficer@iimcal.ac.in,manager_hostel@iimcal.ac.in,hasecy@email.iimcal.ac.in");

  check("dates are written out in full", longDate("2026-10-02") === "Friday, 2 October 2026");
  check("an impossible date is blank, not rolled over", longDate("2026-02-30") === "");
  for (const v of [undefined, null, "", "02/10/2026", {}])
    check("longDate(" + JSON.stringify(v) + ") is blank", longDate(v) === "");
  check("times on a 12-hour clock",
    clock("00:15") === "12:15 AM" && clock("12:00") === "12:00 PM" && clock("21:30") === "9:30 PM");

  check("a complete form has no problems", leaveProblems(trip).length === 0);
  const blank = leaveProblems(BLANK_LEAVE);
  check("a blank form lists every required field",
    blank.length === 1
    && LEAVE_FIELDS.filter((f) => !f.optional && !f.derived).every((f) => blank[0].includes(f.label)));
  check("the worked-out period is never asked for", !blank[0].includes("Total period"));
  check("additional info is never demanded", !blank[0].includes("Additional information"));
  check("a departure date without a time is missing",
    leaveProblems({ ...trip, departTime: "" }).some((p) => p.includes("departure")));
  check("whitespace is not an answer",
    leaveProblems({ ...trip, reason: "   " }).some((p) => p.includes("Reason for leave")));
  check("a short contact number is refused",
    leaveProblems({ ...trip, phone: "98765" }).some((p) => /contact number/i.test(p)));
  check("a number written with +91 and spaces is fine",
    leaveProblems({ ...trip, phone: "+91 98765 43210" }).length === 0);
  check("a return before the departure is refused",
    leaveProblems({ ...trip, returnDate: "2026-10-01" }).some((p) => /after the departure/.test(p)));
  check("a return at the very minute of departure is refused",
    leaveProblems({ ...trip, returnDate: "2026-10-02", returnTime: "18:00" }).length === 1);
  check("\"Other\" needs the hostel typed in",
    leaveProblems({ ...trip, hostel: "Other" }).some((p) => p.includes("Hostel")));
  check("\"Other\" resolves to what was typed",
    hostelOf({ hostel: "Other", hostelOther: " MDC " }) === "MDC" && hostelOf({ hostel: "OH" }) === "OH");
  survives("problems for no form at all", () => leaveProblems(undefined));

  const body = leaveBody(trip);
  check("every required field is in the body",
    LEAVE_FIELDS.filter((f) => !f.optional && !f.derived).every((f) => body.includes(f.label + ":")));
  check("blank additional info is left out entirely", !body.includes("Additional information"));
  check("filled additional info is included",
    leaveBody({ ...trip, info: "Reachable after 8 PM" }).includes("Additional information: Reachable after 8 PM"));
  check("departure carries its date and time",
    body.includes("Date and expected time of departure: Friday, 2 October 2026, 6:00 PM"));
  check("a multi-line address starts under its label",
    body.includes("Address during leave:\n12 Park Street\nKolkata 700016"));
  check("names are trimmed", body.includes("Name of student: A Student\n"));
  check("signed with name and registration number", body.endsWith("Thanking you,\nA Student\n0001/01"));
  check("opens by informing, not asking",
    body.startsWith("Respected Sir/Madam,\n\nI am writing to inform you regarding my leave details\n\nDate:"));
  check("no request line before the sign-off", !/grant/i.test(body)
    && body.includes("Total period of leave: 4 days\n\nThanking you,"));
  check("the period follows the return",
    body.includes("6 October 2026, 9:05 AM\nTotal period of leave: 4 days"));
  check("the dates come last, after the reason",
    body.indexOf("Reason for leave:") < body.indexOf("of departure:")
    && body.indexOf("of departure:") < body.indexOf("of return:"));

  check("subject names the student and the dates",
    leaveSubject(trip) === "Leave application – A Student (0001/01) – 2 Oct to 6 Oct 2026");
  check("a leave across new year carries both years",
    leaveSubject({ ...trip, departDate: "2026-12-28", returnDate: "2027-01-03" })
      .endsWith("28 Dec 2026 to 3 Jan 2027"));

  const mailto = leaveMailto(trip);
  check("mailto is addressed to both offices", mailto.startsWith("mailto:pgpoffice@iimcal.ac.in,aso@iimcal.ac.in?"));
  check("mailto copies all three", decodeURIComponent(mailto).includes("cc=" + LEAVE_CC.join(",")));
  check("mailto breaks lines as CRLF", mailto.includes("%0D%0A") && !mailto.replace(/%0D%0A/g, "").includes("%0A"));
  check("an ampersand in the reason cannot end the body early",
    new URLSearchParams(leaveMailto({ ...trip, reason: "Sister's wedding & reception" }).split("?")[1])
      .get("body").includes("wedding & reception"));

  const gmail = new URL(leaveGmailHref(trip, "abc2027@email.iimcal.ac.in"));
  check("Gmail opens in the institute account", gmail.searchParams.get("authuser") === "abc2027@email.iimcal.ac.in");
  check("Gmail carries to, cc, subject and body",
    gmail.searchParams.get("to") === LEAVE_TO.join(",") && gmail.searchParams.get("cc") === LEAVE_CC.join(",")
    && gmail.searchParams.get("su") === leaveSubject(trip) && gmail.searchParams.get("body") === body);
  check("Gmail spaces are %20, never +", !leaveGmailHref(trip, "").includes("+")
    && new URL(leaveGmailHref({ ...trip, reason: "1+1 days" }, "")).searchParams.get("body").includes("1+1 days"));
  const app = leaveGmailAppHref(trip);
  check("the Gmail app link uses Gmail's own scheme", app.startsWith("googlegmail://co?"));
  const appQ = new URLSearchParams(app.split("?")[1]);
  check("the Gmail app link carries to, cc, subject and body",
    appQ.get("to") === LEAVE_TO.join(",") && appQ.get("cc") === LEAVE_CC.join(",")
    && appQ.get("subject") === leaveSubject(trip) && appQ.get("body") === body);
  check("the Gmail app link writes spaces as %20", !app.includes("+"));
  check("no account, no authuser", !new URL(leaveGmailHref(trip, "")).searchParams.has("authuser"));

  const kept = rememberedPart(trip);
  check("who you are is remembered", kept.name === trip.name && kept.reg === "0001/01" && kept.address === trip.address);
  check("the reason is remembered", kept.reason === "Family function");
  check("the trip is not remembered", !("info" in kept) && !("departDate" in kept)
    && !("returnDate" in kept) && !("date" in kept));

  const at = new Date(2026, 8, 25, 7, 5);
  const fresh = startingLeave(at, null, null, "Google Name");
  check("a first visit starts on today with the account name",
    fresh.date === "2026-09-25" && fresh.name === "Google Name" && fresh.reason === "");
  check("departure starts at now, zero-padded",
    fresh.departDate === "2026-09-25" && fresh.departTime === "07:05");
  check("the return is left for the student", fresh.returnDate === "" && fresh.returnTime === "");
  check("a departure already typed this session wins over now",
    startingLeave(at, null, { savedOn: "2026-09-25", departDate: "2026-10-02", departTime: "18:00" })
      .departTime === "18:00");
  check("a trip left over from another day is dropped",
    startingLeave(at, null, { savedOn: "2026-09-22", departDate: "2026-09-22", info: "Old" })
      .departDate === "2026-09-25"
    && startingLeave(at, null, { savedOn: "2026-09-22", info: "Old" }).info === "");
  check("a trip with no day on it is dropped",
    startingLeave(at, null, { departDate: "2026-10-02" }).departDate === "2026-09-25");
  check("the mail's date is always today, even from today's trip",
    startingLeave(at, null, { savedOn: "2026-09-25", date: "2026-09-01" }).date === "2026-09-25");
  check("a stored name wins over the account's",
    startingLeave(at, { name: "Corrected Name" }, null, "Google Name").name === "Corrected Name");
  check("a cleared stored name falls back to the account's",
    startingLeave(at, { name: "" }, null, "Google Name").name === "Google Name");
  check("junk in storage is ignored, the shape kept",
    Object.keys(BLANK_LEAVE).every((k) =>
      typeof startingLeave(at, { name: 5, reg: null, room: {} }, "junk")[k] === "string"));
  check("a reloaded trip is picked back up",
    startingLeave(at, null, { savedOn: "2026-09-25", info: "Back early", returnDate: "2026-10-06" }).info === "Back early");
  check("a remembered reason comes back",
    startingLeave(at, { reason: "Going home" }).reason === "Going home");
  check("a reason in the trip store cannot override the remembered one",
    startingLeave(at, { reason: "Going home" }, { reason: "Old" }).reason === "Going home");
  check("the trip store cannot overwrite who you are",
    startingLeave(at, { name: "Me" }, { name: "Someone else" }).name === "Me");
}
console.log("\nleave mail as a Gmail draft");
{
  const url = new URL(authUrl({
    clientId: "id.apps.googleusercontent.com", redirectUri: "https://app.test/gmail-callback.html",
    email: "abc2027@email.iimcal.ac.in", state: "s1",
  }));
  const q = url.searchParams;
  check("the permission page asks for drafts, as a token, back to the callback",
    url.origin === "https://accounts.google.com" && q.get("scope") === GMAIL_SCOPE
    && q.get("response_type") === "token" && q.get("redirect_uri") === "https://app.test/gmail-callback.html");
  check("it puts the institute account first", q.get("login_hint") === "abc2027@email.iimcal.ac.in");
  check("it carries the state", q.get("state") === "s1");
  check("no account, no login hint", !new URL(authUrl({ clientId: "x", redirectUri: "y", email: "", state: "s" }))
    .searchParams.has("login_hint"));
  check("the callback page sits on the app's own origin",
    callbackUrl("https://app.test") === "https://app.test/gmail-callback.html");

  const t0 = 1_000_000;
  const good = readCallback("#state=s1&access_token=tok&expires_in=3599&token_type=Bearer", "s1", t0);
  check("a matching state gives the token", good.token === "tok");
  check("the token is let go a minute early", good.expiresAt === t0 + 3539_000);
  check("a state that doesn't match is refused",
    readCallback("#state=evil&access_token=tok", "s1", t0).error === "state");
  check("no state sent, nothing accepted", readCallback("#state=s1&access_token=tok", null, t0).error === "state");
  check("Google's refusal comes through",
    readCallback("#state=s1&error=access_denied", "s1", t0).error === "access_denied");
  check("a state with no token is not a token", readCallback("#state=s1", "s1", t0).error === "no_token");
  check("no storage, no held token", heldToken("abc2027@email.iimcal.ac.in") === null);
  check("no storage, nothing owed", takeRoundTrip().pending === false);

  // Literal bytes, not the real form: this is about the envelope, not the PDF.
  const pdfBytes = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0xff, 0x00, 0x0a]);
  const mime = mimeMessage({
    to: ["a@x.in", "b@x.in"], cc: ["c@x.in"],
    subject: "Leave application – A Student – 3 Oct to 6 Oct 2026",
    body: "Respected Sir/Madam,\n\nAddress:\n12 Park Street",
    file: { name: "Leave Application - A Student - 03-10-2026.pdf", type: "application/pdf", bytes: pdfBytes },
  });
  const decode = (b64) => new TextDecoder().decode(Uint8Array.from(atob(b64.replace(/\r\n/g, "")), (c) => c.charCodeAt(0)));
  check("addressed to both offices, copied to the third", mime.includes("To: a@x.in, b@x.in\r\n")
    && mime.includes("Cc: c@x.in\r\n"));
  const subj = /Subject: =\?UTF-8\?B\?([^?]+)\?=/.exec(mime);
  check("a subject with an en dash is encoded, and decodes back",
    Boolean(subj) && decode(subj[1]) === "Leave application – A Student – 3 Oct to 6 Oct 2026");
  check("an ASCII subject is left as it is",
    mimeMessage({ to: ["a@x.in"], subject: "Plain", body: "", file: { name: "f.pdf", bytes: pdfBytes } })
      .includes("Subject: Plain\r\n"));
  check("no CC, no Cc header",
    !mimeMessage({ to: ["a@x.in"], subject: "S", body: "", file: { name: "f.pdf", bytes: pdfBytes } }).includes("Cc:"));
  const parts = mime.split(/\r\n--leave-mail-boundary(?:--)?\r\n/);
  const textPart = parts.find((p) => p.startsWith("Content-Type: text/plain"));
  check("the body survives, its lines as CRLF",
    Boolean(textPart) && decode(textPart.split("\r\n\r\n")[1]) === "Respected Sir/Madam,\r\n\r\nAddress:\r\n12 Park Street");
  const filePart = parts.find((p) => p.startsWith("Content-Type: application/pdf"));
  check("the form is attached under its own name",
    Boolean(filePart) && filePart.includes('filename="Leave Application - A Student - 03-10-2026.pdf"'));
  check("the attachment's bytes survive exactly",
    Boolean(filePart) && atob(filePart.split("\r\n\r\n")[1].replace(/\r\n/g, ""))
      === String.fromCharCode(...pdfBytes));
  check("every line is CRLF", !/[^\r]\n/.test(mime));
  check("no line is longer than MIME allows", mime.split("\r\n").every((l) => l.length <= 998));
  check("a non-ASCII file name gets a plain fallback and the exact name",
    mimeMessage({ to: ["a@x.in"], subject: "S", body: "", file: { name: "Leave – Ré.pdf", bytes: pdfBytes } })
      .includes(`filename="Leave _ R_.pdf"; filename*=UTF-8''Leave%20%E2%80%93%20R%C3%A9.pdf`));
  const raw = rawOf(mime);
  check("Gmail's raw is URL-safe base64 with no padding", /^[A-Za-z0-9_-]+$/.test(raw));
  check("and decodes back to the message",
    atob(raw.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - (raw.length % 4)) % 4)) === mime);

  check("on a laptop, Open Gmail goes into the draft in the institute account",
    gmailOpenHref({ platform: "web", email: "abc2027@email.iimcal.ac.in", messageId: "18f3a" })
      === "https://mail.google.com/mail/?authuser=abc2027%40email.iimcal.ac.in#drafts?compose=18f3a");
  check("never the account in the path, which Gmail answers with a 404",
    !gmailOpenHref({ platform: "web", email: "abc2027@email.iimcal.ac.in", messageId: "1" }).includes("/u/"));
  check("on an iPhone it opens the Gmail app", gmailOpenHref({ platform: "ios" }) === "googlegmail://");
  // The link that opened the Gmail app before the loader went in, plus the
  // draft on the web to fall back on rather than the Play Store.
  {
    const a = gmailOpenHref({ platform: "android", email: "abc2027@email.iimcal.ac.in", messageId: "18f3a" });
    check("on Android it names the Gmail app to Chrome",
      a.startsWith("intent://#Intent;action=android.intent.action.MAIN;")
        && a.includes(";package=com.google.android.gm;") && a.endsWith(";end"));
    check("and falls back to the draft on the web, never the Play Store",
      a.includes(`;S.browser_fallback_url=${encodeURIComponent(
        "https://mail.google.com/mail/?authuser=abc2027%40email.iimcal.ac.in#drafts?compose=18f3a")};`));
  }
}
console.log("\nleave form PDF");
{
  const form = {
    date: "2026-08-30", name: "Debjit Sarkar", reg: "MBA 0178/62", hostel: "LVH", hostelOther: "",
    room: "220", departDate: "2026-08-30", departTime: "10:30", returnDate: "2026-09-01",
    returnTime: "18:00", address: "Sugam Sudhir, Kamalgazi, Garia", phone: "8585820504",
    reason: "Family", info: "",
  };

  check("period counts calendar days, as the printout does", leavePeriod("2026-08-30", "2026-09-01") === "2 days");
  check("one day is singular", leavePeriod("2026-08-30", "2026-08-31") === "1 day");
  check("same day is said in words", leavePeriod("2026-08-30", "2026-08-30") === "Less than a day");
  check("across a year end", leavePeriod("2026-12-28", "2027-01-03") === "6 days");
  check("backwards or missing is blank",
    leavePeriod("2026-09-02", "2026-09-01") === "" && leavePeriod("", "2026-09-01") === "");

  check("form dates are day first", formDate("2026-09-01") === "01/09/2026");
  check("form times are 24-hour", formWhen("2026-09-01", "18:00") === "01/09/2026 18:00");
  check("no time, no when", formWhen("2026-09-01", "") === "");

  const answers = formAnswers(form);
  check("reg. no. is printed exactly as typed", answers.reg === "MBA 0178/62");
  check("enclosures are the additional info", formAnswers({ ...form, info: " 2 tickets " }).info === "2 tickets");
  check("\"Other\" prints what was typed", formAnswers({ ...form, hostel: "Other", hostelOther: "MDC" }).hostel === "MDC");

  check("file named for the student and the departure",
    formFilename(form) === "Leave Application - Debjit Sarkar - 30-08-2026.pdf");
  check("characters a filename can't hold are dropped",
    formFilename({ ...form, name: 'A/B: "C"' }) === "Leave Application - A B C - 30-08-2026.pdf");

  check("ASCII passes through WinAnsi", winAnsi("Ab 1").join() === "65,98,32,49");
  check("curly quotes and dashes map to their WinAnsi codes",
    winAnsi("’–“").join() === "146,150,147");
  check("the rupee sign becomes Rs", winAnsi("₹500").join() === "82,115,53,48,48");
  check("a character Times can't draw becomes ?", winAnsi("ক").join() === "63");

  check("Times widths match the standard metrics", timesWidth("Hello", 1000) === 722 + 444 + 278 + 278 + 500);
  const wrapped = wrapText("one two three four", [timesWidth("one two", 10)], 10);
  check("wraps at spaces", wrapped.join("|") === "one two|three|four");
  check("keeps the student's own line breaks", wrapText("a\nb", [500], 9).join("|") === "a|b");
  check("cuts a word longer than the line",
    wrapText("abcdefghij", [timesWidth("abcd", 10)], 10).every((l) => timesWidth(l, 10) <= timesWidth("abcd", 10)));
  const fitted = fitBlock("word ".repeat(200), [100], 2);
  check("an overflowing block ends in an ellipsis on its last line",
    fitted.lines.length === 2 && fitted.lines[1].endsWith("…") && fitted.size === 7);
  check("a short block keeps full size", fitBlock("Family", [300], 3).size === 9);

  const runs = formLayout(form);
  const at = (str) => runs.find((r) => r.str === str);
  check("every answer on the printout lands on the page",
    ["30/08/2026", "Debjit Sarkar", "MBA 0178/62", "LVH", "220", "30/08/2026 10:30",
      "01/09/2026 18:00", "2 days", "Sugam Sudhir, Kamalgazi, Garia", "8585820504", "Family"]
      .every((s) => at(s)));
  check("each sits where the printout puts it",
    at("Debjit Sarkar").x === 254.7 && at("Debjit Sarkar").y === 225
    && at("Family").x === 227.7 && at("Family").y === 366.75);
  check("blank enclosures print nothing", runs.length === 11);
  check("nothing runs off the right edge", runs.every((r) => r.x + timesWidth(r.str, r.size) <= 526));
  const long = formLayout({ ...form, hostel: "Other", hostelOther: "Married Students' Quarters, Block C, Joka" });
  const hostelRun = long.find((r) => r.y === 242.25 && r.x === 265.4);
  check("a long hostel shrinks rather than running into Room No.",
    hostelRun.size < 9 && hostelRun.x + timesWidth(hostelRun.str, hostelRun.size) <= 374);
  const infoRuns = formLayout({ ...form, info: "1. Invitation card\n2. Train ticket\n3. Letter" })
    .filter((r) => r.y >= 402.5);
  check("enclosures wrap back under their label",
    infoRuns.length === 3 && infoRuns[0].x === 256 && infoRuns[1].x === 104);
  check("enclosures stay clear of the signature",
    infoRuns.every((r) => r.x + timesWidth(r.str, r.size) <= 385));

  // A JPEG in name only: the frame header the builder reads, and nothing else.
  const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x04, 0x00, 0x00,
    0xff, 0xc0, 0x00, 0x0b, 0x08, 0x00, 0x10, 0x00, 0x20, 0x01, 0x01, 0x11, 0x00, 0xff, 0xd9]);
  check("reads a JPEG's size past its other segments",
    JSON.stringify(jpegInfo(jpeg)) === JSON.stringify({ height: 16, width: 32, components: 1 }));
  check("not a JPEG, no info", jpegInfo(new Uint8Array([1, 2, 3])) === null);

  const pdf = buildPdf({
    form: jpeg,
    signature: { jpeg, x: 400, y: 395, w: 100, h: 20 },
    runs: formLayout({ ...form, reason: "Sister's (big) wedding \\ reception" }),
    title: "Leave Application - Debjit Sarkar",
  });
  const raw = Array.from(pdf, (b) => String.fromCharCode(b)).join("");
  check("starts as a PDF and ends as one", raw.startsWith("%PDF-1.4") && raw.trimEnd().endsWith("%%EOF"));
  const xrefAt = Number(/startxref\n(\d+)/.exec(raw)[1]);
  check("startxref points at the table", raw.slice(xrefAt, xrefAt + 4) === "xref");
  const offsets = [...raw.slice(xrefAt).matchAll(/^(\d{10}) 00000 n $/gm)].map((m) => Number(m[1]));
  check("every table entry points at its object",
    offsets.length === 8 && offsets.every((o, i) => raw.startsWith(`${i + 1} 0 obj`, o)));
  const lengthsRight = [...raw.matchAll(/\/Length (\d+)[^]*?stream\n/g)].every((m) => {
    const start = m.index + m[0].length;
    return raw.slice(start + Number(m[1]), start + Number(m[1]) + 10) === "\nendstream";
  });
  check("every stream is exactly as long as it says", lengthsRight);
  check("brackets and backslashes in answers are escaped",
    raw.includes("(Sister's \\(big\\) wedding \\\\ reception) Tj"));
  check("the answers are Times-Roman", raw.includes("/BaseFont /Times-Roman /Encoding /WinAnsiEncoding"));
  check("a grey form is drawn grey", raw.includes("/ColorSpace /DeviceGray"));
  const noSig = Array.from(buildPdf({ form: jpeg, runs: [] }), (b) => String.fromCharCode(b)).join("");
  // The form is the first image drawn; a signature would be the second.
  check("no signature, nothing drawn for one", !noSig.includes("/Im1 Do") && noSig.includes("/Im0 Do"));
  check("with a signature, both are drawn", raw.includes("/Im0 Do") && raw.includes("/Im1 Do"));
  check("no bold, no bold font", !raw.includes("Times-Bold"));
  survives("refuses a form image that isn't a JPEG", () => {
    try { buildPdf({ form: new Uint8Array([0]), runs: [] }); throw new Error("accepted"); }
    catch (e) { if (e.message === "accepted") throw e; }
  });
}

{
  console.log("\nOLT page reading");
  // Shaped like OLT's pages (ASP.NET WebForms), with made-up values. Not a
  // saved copy: that would carry a real student's record into the repo.
  const login = `<form method="post" action="./default?typeid=0" id="aspnetForm">
    <input type="hidden" name="__EVENTTARGET" id="__EVENTTARGET" value="" />
    <input type="hidden" name="__VIEWSTATE" id="__VIEWSTATE" value="abc+/=" />
    <input type="hidden" name="__EVENTVALIDATION" value="x&amp;y" />
    <input name="ctl00$Login1$TextBoxIP" type="text" style="display: none;" />
    <input name="ctl00$Login1$LoginView1$UserName" type="text" class="form-control" />
    <input name="ctl00$Login1$LoginView1$Password" type="password" id="Password" />
    <input type="checkbox" name="remember" />
    <input type="submit" name="ctl00$Login1$btnSendResetLink" value="Submit" />
  </form>`;
  const f = Object.fromEntries(formFields(login));
  check("hidden fields are carried, entities decoded",
    f.__VIEWSTATE === "abc+/=" && f.__EVENTVALIDATION === "x&y");
  check("empty text boxes are sent empty", f["ctl00$Login1$TextBoxIP"] === "");
  check("buttons and unticked boxes are not sent",
    !("ctl00$Login1$btnSendResetLink" in f) && !("remember" in f));
  check("a relative action resolves against the page",
    formAction(login, "https://olt.example/default?typeid=0") === "https://olt.example/default?typeid=0");
  // The bug that made OLT answer 500: a filter on the "__EVENT" prefix also
  // dropped __EVENTVALIDATION, and ASP.NET rejects a postback without it.
  const pb = postBackFields(login, "ctl00$Login1$LoginView1$ButtonLogin",
    { "ctl00$Login1$LoginView1$UserName": "a2027" });
  const pbf = Object.fromEntries(pb);
  check("a postback keeps __EVENTVALIDATION and the view state",
    pbf.__EVENTVALIDATION === "x&y" && pbf.__VIEWSTATE === "abc+/=");
  check("a postback names its click once",
    pbf.__EVENTTARGET === "ctl00$Login1$LoginView1$ButtonLogin" && pbf.__EVENTARGUMENT === ""
      && pb.filter(([k]) => k === "__EVENTTARGET").length === 1);
  check("a set field replaces the page's, not duplicates it",
    pb.filter(([k]) => k === "ctl00$Login1$LoginView1$UserName").length === 1
      && pbf["ctl00$Login1$LoginView1$UserName"] === "a2027");
  check("the sign-in page has a password box", hasPasswordBox(login));
  check("and no one-time-code field", !hasOtpField(login));
  check("an OTP field is noticed", hasOtpField('<input name="ctl00$Main$txtOTP" type="text">'));

  const attendance = `<form method="post" action="https://olt.example/StudentAttendance">
    <input type="hidden" name="__VIEWSTATE" value="v" />
    <select name="${TERM_SELECT}" onchange="javascript:setTimeout('__doPostBack(\\'${TERM_SELECT}\\',\\'\\')', 0)">
      <option value="Term-IV">Term-IV</option>
      <option selected="selected" value="Term-V">Term-V</option>
    </select>
    <select name="ctl00$Main$ProgTermSubSec1$DropDownListTermNo">
      <option selected="selected" value=""></option>
      <option value="Term-VI">Term-VI
      <option value="Project">Project
    </select>
    <table style="width:100%"><tr><td>layout</td><td>only</td></tr></table>
    <table style="width: 100%"><tr><td><div>
    <table class="GridViewStyle" id="ctl00_Main_GridView1">
      <tbody><tr class="HeaderStyle">
        <th scope="col">Subject</th><th scope="col">Total Classess</th>
        <th scope="col">Attended</th><th scope="col">Attendance Percentage</th>
      </tr><tr>
        <td>R&amp;D   Strategy</td><td>10</td><td>9</td><td>90</td>
      </tr><tr class="AlternateRowStyle">
        <td>Pricing</td><td>4</td><td>3</td><td>75</td>
      </tr><tr><td colspan="4">No records</td></tr>
    </tbody></table>
    </div></td></tr></table>
  </form>`;

  const terms = selectOptions(attendance, TERM_SELECT);
  check("the term picker is found by name, not by the other term list",
    terms?.map((o) => o.value).join() === "Term-IV,Term-V");
  check("its selected term is known", terms?.find((o) => o.selected)?.value === "Term-V");
  check("options with no closing tag still read",
    selectOptions(attendance, "ctl00$Main$ProgTermSubSec1$DropDownListTermNo")
      ?.map((o) => o.text).join() === ",Term-VI,Project");
  check("a missing select is null, not empty", selectOptions(attendance, "nope") === null);

  const af = Object.fromEntries(formFields(attendance));
  check("a postback carries every select's current value",
    af[TERM_SELECT] === "Term-V" && af["ctl00$Main$ProgTermSubSec1$DropDownListTermNo"] === "");
  check("signed in, there's no password box", !hasPasswordBox(attendance));

  const grid = readGrid(attendance);
  check("the grid's headings are OLT's own",
    grid?.columns.join("|") === "Subject|Total Classess|Attended|Attendance Percentage");
  check("cells are text: entities decoded, spaces collapsed", grid?.rows[0][0] === "R&D Strategy");
  check("the 'no records' row is not a course", grid?.rows.length === 2);
  check("no grid on the page is null", readGrid(login) === null);
  check("a grid with only headings has no rows",
    readGrid('<table id="ctl00_Main_GridView1"><tr><th>A</th><th>B</th></tr></table>')?.rows.length === 0);

  check("Term-V, TERM 5 and term v are one term",
    termKey("Term-V") === termKey("TERM 5") && termKey("term v") === "term 5");
  check("Term-IV is not Term-VI", termKey("Term-IV") !== termKey("Term-VI"));

  // The screen asks for a number; OLT answers in Roman numerals.
  check("termNumber reads OLT's names",
    termNumber("Term-V") === 5 && termNumber("Term-IV") === 4 && termNumber("Term-VI") === 6
      && termNumber("Term-I") === 1 && termNumber("Term-III") === 3);
  check("termNumber reads the app's own", termNumber("Term 5") === 5 && termNumber("TERM v") === 5);
  check("termNumber is null for a non-term", termNumber("Project") === null
    && termNumber(null) === null && termNumber("") === null);
  check("what the screen sends, the server matches", termKey("Term 5") === termKey("Term-V")
    && termKey("Term 1") !== termKey("Term-V"));
  check("numeric entities decode", decodeEntities("&#39;a&#x27;") === "'a'");
  // The date-wise section: one row (the student's own), a column per session
  // headed "number / dd-mm-yy / hh:mm", then OLT's totals. Made-up values.
  const datewise = `<table style="width:100%"><tr><td><div>
    <table class="GridViewStyle" id="ctl00_Main_GridViewDatewise">
      <tbody><tr class="HeaderStyle">
        <th scope="col">Roll no</th><th scope="col">Name</th>
        <th scope="col">1<br>04-08-26<br>10:15</th>
        <th scope="col">2<br>13-08-26<br>14:30</th>
        <th scope="col">3<br>02-09-26<br>8:30</th>
        <th scope="col">Attended</th><th scope="col">Total<br>classes<br>held</th>
      </tr><tr>
        <td>MBA/0000/62</td><td>A Student</td><td>P</td><td>A</td><td>p</td><td>2</td><td>3</td>
      </tr></tbody></table>
    </div></td></tr></table>`;
  const dw = readDatewise(datewise);
  check("date-wise: one session per dated column", dw?.sessions.length === 3);
  check("date-wise: dates are day-month-year", dw?.sessions[1].date === "2026-08-13");
  check("date-wise: times are 24-hour and padded",
    dw?.sessions[1].time === "14:30" && dw?.sessions[2].time === "08:30");
  check("date-wise: marks read, case ignored", dw?.sessions.map((s) => s.mark).join("") === "PAP");
  check("date-wise: OLT's totals come from its own columns", dw?.attended === "2" && dw?.total === "3");
  check("date-wise: roll number and name are not sessions",
    dw?.sessions.every((s) => s.no >= 1));
  check("no date-wise grid is null", readDatewise(attendance) === null);
  check("a date-wise grid with no row for the student is null",
    readDatewise('<table id="ctl00_Main_GridViewDatewise"><tr><th>Roll no</th><th>1<br>04-08-26<br>10:15</th></tr></table>') === null);

  check("datewise agrees when every count lines up", datewiseAgrees(dw, "2", "3"));
  check("but not when the term table says otherwise", !datewiseAgrees(dw, "3", "3"));
  check("nor when the P's don't add up to Attended",
    !datewiseAgrees({ ...dw, attended: "3" }, "3", "3"));

  // The term table and the date-wise picker name a course differently.
  const dwOptions = [
    { value: "", text: "", selected: false },
    { value: "Pricing  ", text: "Pricing (E-512)", selected: false },
    { value: "R&D Strategy", text: "R&D Strategy (E-301)", selected: false },
    { value: "Ethics A", text: "Ethics (C-101-A)", selected: false },
    { value: "Ethics B", text: "Ethics (C-101-B)", selected: false },
  ];
  check("course names match without their code", matchSubject(dwOptions, "Pricing").length === 1);
  check("& and 'and' are the same", courseKey("R and D Strategy") === courseKey("R&amp;D Strategy (E-301)"));
  check("two sections under one name are both returned, so neither is guessed",
    matchSubject(dwOptions, "Ethics").length === 2);
  check("an unknown course matches nothing", matchSubject(dwOptions, "Astrophysics").length === 0);
  check("the blank option never matches", matchSubject(dwOptions, "").length === 0);

  survives("junk input doesn't throw", () => {
    for (const v of [undefined, null, "", "<select", "<table id=x>"]) {
      formFields(v); selectOptions(v, "x"); readGrid(v); hasPasswordBox(v); termKey(v);
      readDatewise(v); courseKey(v); matchSubject([], v);
    }
  });
}

console.log("\nOLT beside the breakdown");
{
  // The app keeps its own copy of the function's course-name rule; they must
  // not drift, or a course pairs on the server and not on screen.
  for (const name of ["Pricing (E-512)", "R & D Strategy", "Consumption, Culture & Markets",
    "  Managing Technology for Industry 4.0 ", "Self in Organisations (X-1-A)"]) {
    check(`the app reads "${name.trim()}" as the function does`, appCourseKey(name) === courseKey(name));
  }

  const snap = {
    columns: ["Subject", "Total Classess", "Attended", "Attendance Percentage"],
    rows: [["Widget Theory", "3", "2", "67"], ["Twice Listed", "1", "1", "100"],
      ["Twice  Listed", "2", "2", "100"]],
    datewise: { "Widget Theory": { sessions: [], attended: "2", total: "3", agrees: true } },
  };
  const found = oltCourse(snap, "Widget theory");
  check("a course is found by name, case and spacing aside", found?.name === "Widget Theory");
  check("and carries OLT's numbers as printed",
    found?.pct === "67" && found.attended === "2" && found.total === "3");
  check("and its dates", found?.datewise === snap.datewise["Widget Theory"]);
  check("a name OLT lists twice is never guessed between", oltCourse(snap, "Twice Listed") === null);
  check("a course OLT doesn't have is null", oltCourse(snap, "Astrophysics") === null);
  survives("no copy at all", () => oltCourse(null, "Widget Theory"));

  const app = [
    { date: "2026-09-03", start_time: "16:15", status: "present" },
    { date: "2026-09-03", start_time: "18:00", status: "absent" },
    { date: "2026-09-10", start_time: "16:15", status: null },
  ];
  const olt = [
    // Out of order, and one slot booked a quarter-hour off the timetable.
    { no: 2, date: "2026-09-03", time: "18:15", mark: "A" },
    { no: 1, date: "2026-09-03", time: "16:15", mark: "P" },
    { no: 3, date: "2026-08-27", time: "16:15", mark: "P" },
  ];
  const paired = pairSessions(app, olt);
  const on = (d, t) => paired.find((p) => p.date === d && p.app?.start_time === t);
  check("same-day meetings pair by the nearest time", on("2026-09-03", "16:15")?.olt?.no === 1
    && on("2026-09-03", "18:00")?.olt?.no === 2);
  check("a timetable session OLT lacks stands alone", on("2026-09-10", "16:15")?.olt === null);
  check("an OLT date the timetable lacks stands alone",
    paired.some((p) => p.date === "2026-08-27" && p.app === null && p.olt?.no === 3));
  check("nothing is lost or doubled", paired.length === 4);
  check("newest first, later meeting first", paired.map((p) => p.date).join() ===
    "2026-09-10,2026-09-03,2026-09-03,2026-08-27" && paired[1].app.start_time === "18:00");
  check("one OLT entry on a two-meeting day takes the closer one",
    pairSessions(app.slice(0, 2), [{ no: 9, date: "2026-09-03", time: "17:55", mark: "P" }])
      .find((p) => p.olt)?.app?.start_time === "18:00");
  check("no OLT dates leaves every session unpaired",
    pairSessions(app, null).every((p) => p.olt === null) && pairSessions(app, null).length === 3);
  survives("no sessions either side", () => pairSessions(null, undefined));
}

console.log("\nOLT filling gaps and spotting mismatches");
{
  const W = { id: "w1", subject: "Widget Theory", start_time: "10:15" };
  const at = (date, status) => ({ cls: W, date, start_time: "10:15", status });
  const rows = [{
    subject: "Widget Theory",
    sessions: [
      at("2026-09-01", null),        // OLT P → filled present
      at("2026-09-02", null),        // OLT A → filled absent
      at("2026-09-03", "present"),   // OLT A → mismatch
      at("2026-09-04", "absent"),    // OLT P → mismatch
      at("2026-09-05", "present"),   // OLT P → agrees, left alone
      at("2026-09-06", "cancelled"), // retired status, OLT P → filled
      at("2026-09-07", null),        // OLT prints "L" → no verdict, left alone
      at("2026-09-08", null),        // not on OLT → left alone
    ],
  }];
  const s = (no, date, mark) => ({ no, date, time: "10:15", mark });
  const snap = {
    columns: ["Subject", "Attended", "Total"],
    rows: [["Widget Theory", "5", "8"]],
    datewise: { "Widget Theory": { sessions: [
      s(1, "2026-09-01", "P"), s(2, "2026-09-02", "A"), s(3, "2026-09-03", "A"),
      s(4, "2026-09-04", "P"), s(5, "2026-09-05", "P"), s(6, "2026-09-06", "p"),
      s(7, "2026-09-07", "L"), s(9, "2026-08-31", "P"),
    ] } },
  };
  const { fill, mismatches } = compareWithOlt(rows, snap);
  const pick = (list, d) => list.find((x) => x.date === d);
  check("an unmarked class OLT has Present is filled present", pick(fill, "2026-09-01")?.olt === "present");
  check("an unmarked class OLT has Absent is filled absent", pick(fill, "2026-09-02")?.olt === "absent");
  check("a retired 'cancelled' reads as unmarked", pick(fill, "2026-09-06")?.olt === "present");
  check("a fill carries the class row to mark it with", pick(fill, "2026-09-01")?.cls === W);
  check("exactly those three are filled", fill.length === 3);
  check("present here, absent on OLT, is a mismatch",
    pick(mismatches, "2026-09-03")?.app === "present" && pick(mismatches, "2026-09-03")?.olt === "absent");
  check("absent here, present on OLT, is a mismatch", pick(mismatches, "2026-09-04")?.olt === "present");
  check("agreement and unknown marks raise nothing", mismatches.length === 2);
  check("mismatches newest first", mismatches[0].date === "2026-09-04");
  check("a date only OLT has fills nothing", !pick(fill, "2026-08-31"));
  check("no copy, nothing to do", (() => {
    const r = compareWithOlt(rows, null);
    return r.fill.length === 0 && r.mismatches.length === 0;
  })());
  check("a course OLT lacks is skipped",
    compareWithOlt([{ ...rows[0], subject: "Astrophysics" }], snap).fill.length === 0);
  survives("rows without sessions", () => compareWithOlt([{ subject: "Widget Theory", sessions: null }], snap));
}

console.log("\nanimal DPs");
{
  const keys = AVATARS.map((a) => a.key);
  check("every DP has a key, a name and a colour",
    AVATARS.every((a) => /^[a-z]+$/.test(a.key) && a.name && /^#[0-9A-F]{6}$/i.test(a.bg) && a.art));
  check("no two DPs share a key", new Set(keys).size === keys.length);
  check("Monty comes first", keys[0] === "monty" && avatarByKey("monty").name === "Monty");
  // A template slip — a constant misspelt inside `${}` — draws nothing and
  // throws nothing; it only shows up as the word in the markup.
  check("no DP drawing has a hole in it",
    AVATARS.every((a) => !/undefined|null|NaN|\$\{/.test(avatarSvg(a))));
  check("a picked DP is an SVG data URI",
    keys.every((k) => avatarSrc(k)?.startsWith("data:image/svg+xml,%3Csvg%20xmlns")));
  // Null, and a key a newer build knows but this one doesn't, both fall back
  // to the Google photo.
  check("no pick draws nothing of ours", avatarSrc(null) === null && avatarSrc(undefined) === null);
  check("an unknown key draws nothing of ours", avatarSrc("dragon") === null && avatarByKey("dragon") === null);
  for (const v of [{}, [], 5, "", "MONTY", "__proto__", "constructor"])
    check("avatarSrc(" + JSON.stringify(v) + ") is null", avatarSrc(v) === null);

  // The database refuses any key not in its check constraint, so the two
  // lists must match exactly: one in the app but not the database fails on
  // save, and the reverse is a key nothing can draw.
  const sql = readFileSync(path.join(process.cwd(), "supabase/profile-avatar.sql"), "utf8");
  const listed = sql.match(/avatar in \(([^)]*)\)/)?.[1].match(/'([a-z]+)'/g)?.map((s) => s.slice(1, -1)) ?? [];
  check("profile-avatar.sql allows exactly the DPs the app draws",
    listed.length === keys.length && [...listed].sort().join() === [...keys].sort().join());

  // One-person DPs: anything not shaped like the table promises is dropped.
  const svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"/>';
  const good = { key: "only-dot", name: "Dot", svg };
  check("a well-formed one-person DP is kept", usableExclusive([good]).length === 1);
  check("one-person DPs that aren't well-formed are dropped", usableExclusive([
    { ...good, key: "dot" }, { ...good, key: "only-Dot" }, { ...good, key: "only-" },
    { ...good, name: "" }, { ...good, svg: "<script>alert(1)</script>" }, { ...good, svg: 5 },
    null, "only-dot", {},
  ]).length === 0);
  for (const v of [null, undefined, {}, "x", 5])
    check("usableExclusive(" + JSON.stringify(v) + ") is empty", usableExclusive(v).length === 0);
  check("a one-person DP keeps its own caption",
    usableExclusive([{ ...good, caption: "For Dot" }])[0].caption === "For Dot");
  check("no caption, or a blank or odd one, reads \"Just for you\"",
    [undefined, null, "", "  ", 5, {}].every((caption) =>
      usableExclusive([{ ...good, caption }])[0]?.caption === "Just for you"));
  check("a one-person DP is an SVG data URI", exclusiveSrc(good).startsWith("data:image/svg+xml,%3Csvg%20xmlns"));
  check("a one-person key never draws as a shared animal", avatarSrc("only-dot") === null);
  check("profile-avatar.sql accepts the only- keys the app expects",
    /avatar ~ '\^only-\[a-z0-9-\]\{1,40\}\$'/.test(sql));

  // The kitten as it goes into the database: the shape the table's check and
  // usableExclusive both demand, with no unfilled template left in it.
  const kittenSql = readFileSync(path.join(process.cwd(), "supabase/avatar-kitten.sql"), "utf8");
  const kitten = kittenSql.match(/'(only-[a-z0-9-]+)',\s*'([^']+)',\s*'([^']+)',\s*'([^']+)',\s*\$svg\$([\s\S]*?)\$svg\$/);
  check("avatar-kitten.sql holds one well-formed DP", Boolean(kitten) &&
    usableExclusive([{ key: kitten[1], name: kitten[3], caption: kitten[4], svg: kitten[5] }]).length === 1 &&
    kitten[5].length < 20000 && !/undefined|NaN|\$\{/.test(kitten[5]) && kitten[5].trim().endsWith("</svg>"));
  // The database refuses a caption longer than this, and the whole insert with it.
  check("the kitten's caption fits the column", Boolean(kitten) && kitten[4].length <= 24);
  check("the kitten is set on the account it was made for",
    Boolean(kitten) && kittenSql.includes(`lower(u.email) = '${kitten[2]}'`) &&
    kittenSql.includes(`set avatar = '${kitten[1]}'`));
}

console.log("\nmail services: shared student details");
{
  const leaveOld = { name: "Old Name", reg: "0001/01", phone: "9876543210", hostel: "NH", room: "1",
    address: "Home", reason: "Family" };
  check("only the student's own fields are shared",
    JSON.stringify(Object.keys(studentPart(leaveOld))) === JSON.stringify(["name", "reg", "phone", "hostel", "room"]));
  check("blank and non-string values are left out",
    JSON.stringify(studentPart({ name: "", reg: 5, room: null, hostel: "OH" })) === JSON.stringify({ hostel: "OH" }));
  check("before the shared record exists, the leave mail's older one is read",
    mergeStudent(null, leaveOld).name === "Old Name" && mergeStudent(null, leaveOld).address === undefined);
  check("once it exists, the shared record wins outright",
    mergeStudent({ name: "New Name", room: "" }, leaveOld).name === "New Name");
  check("a field cleared in one form doesn't come back from the other's old copy",
    mergeStudent({ name: "New Name", room: "" }, leaveOld).room === undefined);
  check("STUDENT_KEYS are the five the forms share, plus the hostel's Other box",
    STUDENT_KEYS.join() === "name,reg,phone,hostel,hostelOther,room");
}

console.log("\nguest entry mail");
{
  const g = {
    date: "2026-10-25", guestNames: "Rakesh Sarkar, Mitali Sarkar",
    guestAddress: "Sugam Sudhir\nGaria", guestMobiles: "98300 12345, +91 98300 67890",
    relationship: "Parents", visitHostel: "LVH", visitHostelOther: "",
    arriveDate: "2026-10-26", arriveTime: "11:00", departDate: "2026-10-26", departTime: "17:30",
    reason: "Visiting for the day", name: "Debjit Sarkar", reg: "MBA 0178/62",
    phone: "8585820504", hostel: "LVH", hostelOther: "", room: "220",
  };
  check("addressed to the five offices, all in To",
    GUEST_TO.join() === "saopgp@iimcal.ac.in,aso@iimcal.ac.in,securityofficer@iimcal.ac.in,"
      + "hasecy@email.iimcal.ac.in,manager_hostel@iimcal.ac.in" && GUEST_CC.length === 0);
  check("a complete form has no problems", guestProblems(g).length === 0);
  const blank = guestProblems(BLANK_GUEST);
  check("a blank form lists every field",
    blank.length === 1 && [...GUEST_FIELDS, ...STUDENT_FIELDS].every((f) => blank[0].includes(f.label)));
  check("the ID copy is asked for when the draft needs it",
    guestProblems(g, { hasId: false }).some((p) => p.includes("Guest ID")));
  check("several guest numbers each need ten digits",
    numbersLookComplete("98300 12345, +91 98300 67890") && !numbersLookComplete("98300 12345, 98300")
    && numbersLookComplete("9830012345 and 9830067890") && !numbersLookComplete(""));
  check("a short guest number is refused",
    guestProblems({ ...g, guestMobiles: "98300" }).some((p) => /guest's mobile/.test(p)));
  check("a short student number is refused",
    guestProblems({ ...g, phone: "858582" }).some((p) => /Your mobile/.test(p)));
  check("leaving before arriving is refused",
    guestProblems({ ...g, departTime: "10:00" }).some((p) => /after the arrival/.test(p)));
  check("\"Other\" hostels need naming",
    guestProblems({ ...g, visitHostel: "Other" }).some((p) => p.includes("Hostel to be visited")));
  survives("problems for no form at all", () => guestProblems(undefined));

  check("a one-day visit names the day once",
    guestSubject(g) === "Guest campus entry – Debjit Sarkar (MBA 0178/62) – 26 Oct 2026");
  check("a longer visit gives the range",
    guestSubject({ ...g, departDate: "2026-10-28" }).endsWith("26 Oct to 28 Oct 2026"));
  check("across a year end, both years",
    guestSubject({ ...g, arriveDate: "2026-12-30", departDate: "2027-01-02" }).endsWith("30 Dec 2026 to 2 Jan 2027"));

  const body = guestBody(g);
  check("the body opens to the offices",
    body.startsWith("Respected Offices,\n\nI am writing to inform you regarding the campus entry of my guest(s)."));
  check("the body says both attachments are there",
    body.includes("The guest entry form and a copy of the guest's ID are attached.\n\n"));
  check("every guest field is listed", GUEST_FIELDS.every((f) => body.includes(`${f.label}:`)));
  check("a multi-line address starts under its label", body.includes("Address:\nSugam Sudhir\nGaria"));
  check("arrival written out in full", body.includes("Date and expected time of arrival: Monday, 26 October 2026, 11:00 AM"));
  check("signed with name, reg. no., hostel and room, and mobile",
    body.endsWith("Thanking you,\nDebjit Sarkar\nMBA 0178/62\nLVH, Room 220\n8585820504"));

  check("mailto: all five in To, no CC line",
    guestMailto(g).startsWith("mailto:saopgp@iimcal.ac.in,aso@iimcal.ac.in,securityofficer@") && !guestMailto(g).includes("cc="));
  const web = new URL(guestGmailHref(g, "abc2027@email.iimcal.ac.in"));
  check("Gmail on the web: the institute account, To, no CC",
    web.searchParams.get("authuser") === "abc2027@email.iimcal.ac.in"
    && web.searchParams.get("to") === GUEST_TO.join(",") && !web.searchParams.has("cc"));
  check("Gmail app link carries subject and body",
    guestGmailAppHref(g).startsWith("googlegmail://co?to=")
    && new URLSearchParams(guestGmailAppHref(g).split("?")[1]).get("body") === body);
  check("mail links write spaces as %20",
    !mailtoHref({ to: ["a@x.in"], subject: "a b", body: "c d" }).includes("+")
    && !gmailComposeHref({ to: ["a@x.in"], subject: "a b", body: "c d" }).includes("+"));

  // What comes back next time.
  const at = new Date(2026, 9, 25, 9, 0);
  const fresh = startingGuest(at, { accountName: "Google Name" });
  check("a first visit: today's date, guest arriving today, account name",
    fresh.date === "2026-10-25" && fresh.arriveDate === "2026-10-25" && fresh.name === "Google Name"
    && fresh.guestNames === "" && fresh.reason === "");
  check("the arrival starts at now, zero-padded", fresh.arriveTime === "09:00"
    && startingGuest(new Date(2026, 9, 25, 7, 5)).arriveTime === "07:05");
  check("the departure is left for the student", fresh.departDate === "" && fresh.departTime === "");
  check("an arrival already typed this session wins over now",
    startingGuest(at, { trip: { savedOn: "2026-10-25", arriveTime: "18:30" } }).arriveTime === "18:30");
  const back = startingGuest(at, {
    student: { name: "Debjit Sarkar", reg: "MBA 0178/62", hostel: "LVH", room: "220", phone: "8585820504" },
    remembered: { reason: "Visiting for the day", guestNames: "should not come back" },
  });
  check("the student's details come back from the shared record",
    back.name === "Debjit Sarkar" && back.room === "220" && back.phone === "8585820504");
  check("the reason comes back", back.reason === "Visiting for the day");
  check("the guest's own details don't", back.guestNames === "" && back.guestMobiles === "");
  check("the visit is to the student's own hostel unless changed", back.visitHostel === "LVH");
  check("an Other hostel carries its name into the visit",
    startingGuest(at, { student: { hostel: "Other", hostelOther: "MDC" } }).visitHostelOther === "MDC");
  check("today's half-written visit is picked back up",
    startingGuest(at, { trip: { savedOn: "2026-10-25", guestNames: "R Sarkar", visitHostel: "OH" } }).guestNames === "R Sarkar");
  check("yesterday's is dropped",
    startingGuest(at, { trip: { savedOn: "2026-10-24", guestNames: "R Sarkar" } }).guestNames === "");
  check("the trip can't overwrite the student or the reason",
    startingGuest(at, { student: { name: "Me" }, remembered: { reason: "R" },
      trip: { savedOn: "2026-10-25", name: "Other", reason: "Old" } }).name === "Me");
  check("junk in storage is ignored, the shape kept",
    Object.keys(BLANK_GUEST).every((k) =>
      typeof startingGuest(at, { student: { name: 5 }, remembered: "junk", trip: [] })[k] === "string"));
}

console.log("\nguest entry form PDF");
{
  const g = {
    date: "2026-10-25", guestNames: "Rakesh Sarkar, Mitali Sarkar", guestAddress: "Sugam Sudhir, Garia",
    guestMobiles: "9830012345", relationship: "Parents", visitHostel: "LVH",
    arriveDate: "2026-10-26", arriveTime: "11:00", departDate: "2026-10-26", departTime: "17:30",
    reason: "Visiting for the day", name: "Debjit Sarkar", reg: "MBA 0178/62",
    phone: "8585820504", hostel: "LVH", room: "220",
  };
  const page = guestLayout(g);
  const find = (str) => page.runs.find((r) => r.str === str);
  check("the heading is the template's, bold and centred",
    find("INDIAN INSTITUTE OF MANAGEMENT CALCUTTA")?.bold === true
    && Math.abs(find("INDIAN INSTITUTE OF MANAGEMENT CALCUTTA").x - 125.9) < 1.5);
  check("the first question sits where the template's does",
    find("Name of Guest(s): ")?.x === 54 && find("Name of Guest(s): ")?.y === 189.6);
  check("an answer follows its label on the same line",
    find("Rakesh Sarkar, Mitali Sarkar")?.y === 189.6
    && Math.abs(find("Rakesh Sarkar, Mitali Sarkar").x - (54 + timesWidth("Name of Guest(s): ", 12))) < 0.01);
  check("the ID line says the masked copy is attached, underlined",
    Boolean(find("Masked copy attached")) && page.rules.length >= 3);
  check("dates are day first, 24-hour", Boolean(find("26/10/2026 11:00")) && Boolean(find("26/10/2026 17:30")));
  check("short answers leave the declaration where the template has it",
    Math.abs(find("Self-Declaration").y - 385.5) < 0.1);
  check("the declaration is the template's, word for word",
    page.runs.filter((r) => r.size === 11 && r.y > 385).map((r) => r.str).join(" ").startsWith(
      "I hereby declare that all the information provided above is true, accurate, and complete to the best of my knowledge"));
  check("Word's break after \"policy—\" is kept",
    page.runs.some((r) => r.size === 11 && r.str.endsWith("misuse of this policy—")));
  check("justified lines are stretched, last lines aren't",
    page.runs.some((r) => r.size === 11 && r.wordSpace > 0)
    && page.runs.find((r) => r.str.startsWith("rules, regulations")).wordSpace === 0);
  check("signed and dated", Boolean(find("Date: 25/10/2026")) && page.signature.cx > 54);
  check("the student's details close the page",
    Boolean(find("Debjit Sarkar")) && Boolean(find("Room No.: 220")) && Boolean(find("8585820504")));
  check("a short form ends where the template does", Math.abs(page.bottom - 721.5) < 0.5 && !page.cut);

  const long = guestLayout({ ...g, reason: "A long reason for the visit. ".repeat(60) });
  check("a very long reason still fits one page", long.bottom <= 800);
  check("…and is cut, and says so", long.cut === true
    && long.runs.some((r) => r.str.endsWith("…")));
  check("the reason steps down to 10 pt before anything is cut",
    long.runs.some((r) => r.size === 10));
  // Justified lines are stretched to the margin by their word spacing, so
  // it's their unstretched width that has to fit.
  check("nothing runs off the right margin",
    long.runs.every((r) => r.x + timesWidth(r.str, r.size, r.bold) <= 541.5));
  check("filename names the student and the arrival",
    guestFilename(g) === "Guest Entry - Debjit Sarkar - 26-10-2026.pdf");

  const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xc0, 0x00, 0x0b, 0x08, 0x00, 0x10, 0x00, 0x20, 0x03,
    0x01, 0x11, 0x00, 0xff, 0xd9]);
  const raw = Array.from(writePdf({ images: [{ jpeg, x: 269, y: 54, w: 57, h: 54 }], rules: page.rules,
    runs: page.runs, title: "Guest Entry" }), (b) => String.fromCharCode(b)).join("");
  const xrefAt = Number(/startxref\n(\d+)/.exec(raw)[1]);
  const offsets = [...raw.slice(xrefAt).matchAll(/^(\d{10}) 00000 n $/gm)].map((m) => Number(m[1]));
  check("the guest PDF's table points at every object",
    offsets.length > 0 && offsets.every((o, i) => raw.startsWith(`${i + 1} 0 obj`, o)));
  check("bold is Times-Bold, set only because it is used", raw.includes("/BaseFont /Times-Bold"));
  check("a colour crest is drawn in colour", raw.includes("/ColorSpace /DeviceRGB"));
  check("justified lines carry their word spacing", / Tw\n/.test(raw));
  check("underlines are drawn", / l\nS/.test(raw));
}

console.log("\nguest ID copy");
{
  check("photos and PDFs are accepted", idCopyKind({ type: "image/jpeg" }) === "image"
    && idCopyKind({ type: "image/heic" }) === "image" && idCopyKind({ type: "application/pdf" }) === "pdf"
    && idCopyKind({ type: "", name: "scan.PDF" }) === "pdf");
  check("anything else isn't", idCopyKind({ type: "text/plain" }) === null && idCopyKind(null) === null);
  check("the attachment's name says what it is, not what the phone called it",
    idCopyName("image/jpeg") === "Guest ID.jpg" && idCopyName("application/pdf") === "Guest ID.pdf");
  const named = namedIdCopies([
    { type: "image/jpeg", bytes: new Uint8Array(10), name: "IMG_1.jpg" },
    { type: "application/pdf", bytes: new Uint8Array(20) },
    { type: "image/jpeg", bytes: new Uint8Array(30) },
  ]);
  check("several are numbered in the order picked",
    named.map((c) => c.name).join() === "Guest ID 1.jpg,Guest ID 2.pdf,Guest ID 3.jpg");
  check("one alone isn't numbered",
    namedIdCopies([{ type: "image/jpeg", bytes: new Uint8Array(1) }])[0].name === "Guest ID.jpg");
  check("no copies, no names", namedIdCopies(null).length === 0 && namedIdCopies([]).length === 0);
  check("their weight is added up", idCopiesBytes(named) === 60 && idCopiesBytes(null) === 0);
  // As they travel, attachments are base64: four bytes for every three.
  // With a megabyte for the form and the text, the mail must stay under
  // Gmail's 25 MB, or the student can draft it but not send it.
  check("the limits keep a full mail under Gmail's 25 MB",
    MAX_ID_COPIES >= 2 && MAX_TOTAL_BYTES >= MAX_PDF_BYTES
    && (MAX_TOTAL_BYTES * 4) / 3 + 1024 * 1024 <= 25 * 1024 * 1024);
  check("a PDF up to 10 MB is taken", MAX_PDF_BYTES >= 10 * 1024 * 1024);
  later.push(prepareIdCopy({ type: "application/pdf", name: "big.pdf", size: MAX_PDF_BYTES + 1 })
    .then(() => check("an oversized PDF is refused", false))
    .catch((e) => check("an oversized PDF is refused", e?.code === "too-big")));
  later.push(prepareIdCopy({ type: "text/plain", name: "a.txt", size: 3 })
    .then(() => check("a text file is refused", false))
    .catch((e) => check("a text file is refused", e?.code === "type")));
}

console.log("\nGmail drafts for two mails");
{
  const two = mimeMessage({
    to: ["a@x.in"], subject: "S", body: "B",
    files: [{ name: "form.pdf", type: "application/pdf", bytes: new Uint8Array([1, 2, 3]) },
      { name: "Guest ID.jpg", type: "image/jpeg", bytes: new Uint8Array([4, 5, 6]) }],
  });
  check("two attachments, two parts", (two.match(/Content-Disposition: attachment/g) || []).length === 2);
  check("each keeps its own type and name",
    two.includes('Content-Type: image/jpeg; name="Guest ID.jpg"')
    && two.includes('Content-Type: application/pdf; name="form.pdf"'));
  check("one attachment still reads as before",
    (mimeMessage({ to: ["a@x.in"], subject: "S", body: "", file: { name: "f.pdf", bytes: new Uint8Array([1]) } })
      .match(/Content-Disposition: attachment/g) || []).length === 1);

  // A tab's sessionStorage, for the round trip: which screen asked is kept,
  // and only that screen may take it.
  const store = new Map();
  globalThis.sessionStorage = {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => store.set(k, String(v)),
    removeItem: (k) => store.delete(k),
  };
  const now = Date.now();
  store.set("iimpresent.gmail.pending", JSON.stringify({ email: "a@x.in", at: now, kind: "guest" }));
  check("the app is told a guest entry trip is waiting", pendingKind() === "guest");
  check("the guest's trip isn't the leave mail's to take",
    takeRoundTrip(now, "leave").pending === false && store.has("iimpresent.gmail.pending"));
  check("the guest entry screen takes it", takeRoundTrip(now, "guest").pending === true
    && !store.has("iimpresent.gmail.pending"));
  store.set("iimpresent.gmail.pending", JSON.stringify({ email: "a@x.in", at: now }));
  check("a trip from before there were two mails is the leave mail's", pendingKind() === "leave");
  store.clear();
  check("nothing waiting, no kind", pendingKind() === null);
  store.set("iimpresent.gmail.draft", JSON.stringify({ draftId: "L", key: "k" }));
  store.set("iimpresent.gmail.draft.guest", JSON.stringify({ draftId: "G", key: "k" }));
  check("each mail keeps its own draft",
    lastDraft("leave").draftId === "L" && lastDraft("guest").draftId === "G" && lastDraft().draftId === "L");
  delete globalThis.sessionStorage;
}

console.log("\nMDC & Tata Hall booking mail");
{
  const h = {
    hall: "MDC", guestName: "Rakesh Sarkar", relation: "Father",
    checkIn: "2026-10-27", checkOut: "2026-10-29",
    name: "Debjit Sarkar", reg: "MBA 0178/62", phone: "8585820504",
    hostel: "LVH", hostelOther: "", room: "220",
  };
  check("addressed to admin_mdp@ and saopgp@, both in To",
    HALL_TO.join() === "admin_mdp@iimcal.ac.in,saopgp@iimcal.ac.in");
  check("the subject names the guest house",
    hallSubject(h) === "Request for MDC Guest House Booking Approval"
    && hallSubject({ ...h, hall: "Tata Hall" }) === "Request for Tata Hall Guest House Booking Approval");
  check("nights are counted from the dates", hallNights("2026-10-27", "2026-10-29") === "2 nights"
    && hallNights("2026-10-27", "2026-10-28") === "1 night" && hallNights("2026-12-30", "2027-01-02") === "3 nights");
  check("no nights for a same-day or backwards stay",
    hallNights("2026-10-27", "2026-10-27") === "" && hallNights("2026-10-29", "2026-10-27") === "");
  check("dates written out", hallDate("2026-10-27") === "27 October 2026" && hallDate("2026-02-30") === "");

  // The wording the student body gave, word for word, with the bold and
  // italic marks taken off for the plain text.
  check("the plain mail is the given wording", hallBody(h) === [
    "Dear Offices,",
    "",
    "I am Debjit Sarkar (MBA 0178/62), writing to request permission for booking the MDC Guest House "
      + "for my relative from 27 October 2026 to 29 October 2026. I have attached the photo ID for "
      + "your verification and validation.",
    "",
    "Booking summary",
    "The guest details-->",
    "Name of guest: Rakesh Sarkar",
    "Relation to the guest: Father",
    "",
    "Booking details-->",
    "Stay being booked: 2 nights",
    "Check in date: 27 October 2026",
    "Check out date: 29 October 2026",
    "",
    "I would be grateful if you could kindly approve the booking request.",
    "",
    "Best Regards,",
    "Debjit Sarkar",
    "MBA 0178/62",
    "8585820504",
  ].join("\n"));
  const html = hallHtml(h);
  check("the formatted mail sets the summary heading in italics", html.includes("<i>Booking summary</i>"));
  check("…and each label in bold, its answer plain",
    html.includes("<b>Name of guest</b>: Rakesh Sarkar") && html.includes("<b>Stay being booked</b>: 2 nights")
    && html.includes("<b>Check out date</b>: 29 October 2026"));
  check("…one line per line", (html.match(/<br>/g) || []).length === hallBody(h).split("\n").length - 1);
  check("whatever is typed is escaped, never markup",
    hallHtml({ ...h, guestName: "<script>x</script> & <b>y</b>" }).includes(
      "&lt;script&gt;x&lt;/script&gt; &amp; &lt;b&gt;y&lt;/b&gt;")
    && !hallHtml({ ...h, guestName: "<script>" }).includes("<script>"));
  check("the arrows stay arrows", html.includes("The guest details--&gt;"));

  check("a complete form has no problems", hallProblems(h).length === 0);
  const blank = hallProblems(BLANK_HALL);
  check("a blank form lists every field",
    blank.length === 1 && HALL_FIELDS.every((f) => blank[0].includes(f.label)));
  check("the photo ID is asked for when the draft needs it",
    hallProblems(h, { hasId: false }).some((p) => p.includes("Guest ID")));
  check("checking out before checking in is refused",
    hallProblems({ ...h, checkOut: "2026-10-26" }).some((p) => /after the check-in/.test(p)));
  check("only the two guest houses count", hallProblems({ ...h, hall: "Taj" }).some((p) => p.includes("Guest house")));
  check("a short contact number is refused",
    hallProblems({ ...h, phone: "85858" }).some((p) => /contact number/.test(p)));

  check("mail links carry the plain words, no marks",
    decodeURIComponent(hallMailto(h)).includes("Name of guest: Rakesh Sarkar") && !hallMailto(h).includes("cc="));

  const at = new Date(2026, 9, 27, 9, 0);
  const start = startingHall(at, {
    student: { name: "Debjit Sarkar", reg: "MBA 0178/62", phone: "8585820504", hostel: "LVH", room: "220" },
  });
  check("the student's details come back, the booking doesn't",
    start.name === "Debjit Sarkar" && start.phone === "8585820504" && start.hall === ""
    && start.guestName === "" && start.checkIn === "");
  check("the hostel and room ride along unseen, so saving here can't blank them",
    start.hostel === "LVH" && start.room === "220");
  check("today's half-written booking comes back, yesterday's doesn't",
    startingHall(at, { trip: { savedOn: "2026-10-27", guestName: "R" } }).guestName === "R"
    && startingHall(at, { trip: { savedOn: "2026-10-26", guestName: "R" } }).guestName === "");

  // The formatted mail, as it goes to Gmail: plain and formatted twins.
  const mime = mimeMessage({ to: ["a@x.in"], subject: "S", body: "plain", html: "<b>rich</b>",
    files: [{ name: "Guest ID.jpg", type: "image/jpeg", bytes: new Uint8Array([1]) }] });
  check("a formatted mail goes as plain and HTML side by side",
    mime.includes("Content-Type: multipart/alternative;") && mime.includes("Content-Type: text/plain; charset=UTF-8")
    && mime.includes("Content-Type: text/html; charset=UTF-8"));
  check("…with the ID still attached", mime.includes('filename="Guest ID.jpg"'));
  check("a mail without HTML is as it was", !mimeMessage({ to: ["a@x.in"], subject: "S", body: "x" })
    .includes("multipart/alternative"));
}

console.log("\nGmail refusing a draft for its size");
{
  // Gmail answered by a stub, with no draft made yet, so saveDraft goes
  // straight to creating one.
  const refuse = async (status, message) => {
    const was = globalThis.fetch;
    globalThis.fetch = async () => ({
      ok: false, status, json: async () => ({ error: { code: status, message } }),
    });
    try {
      return await saveDraft("tok", "RAW", "k", "guest").catch((e) => e);
    } finally {
      globalThis.fetch = was;
    }
  };
  later.push((async () => {
    check("a 413 is read as too large", (await refuse(413, "Request Entity Too Large")).tooLarge === true);
    check("so is a 400 that names the size",
      (await refuse(400, "Request payload size exceeds the limit: 10485760 bytes.")).tooLarge === true);
    check("an ordinary 400 isn't", (await refuse(400, "Invalid to header")).tooLarge === false);
    check("nor is an expired permission", (await refuse(401, "Invalid Credentials")).tooLarge === false);
  })());
}

console.log("\ncampus & hostel services");
{
  // campus.json copies the tuck shops at build time. A rebuild of tuck.json
  // without one of campus.json would leave two numbers for one counter —
  // fail instead.
  const nums = (text) => String(text ?? "").split("/").map((p) => p.replace(/\D/g, "")).filter(Boolean).join();
  const items = [...PLACES.flatMap((p) => p.items), ...CAMPUS_HOSTELS.flatMap((h) => h.items)];
  const tuck = items.filter((i) => i.menu === "tuck");
  check("every tuck shop matches its menu", tuck.length > 0 && tuck.every((i) => {
    const s = tuckJson.shops.find((x) => x.name === i.name);
    return s && nums(s.phone) === i.phones.map((p) => p.number).join() && s.hours === i.hours;
  }));
  // The night messes and reps have screens of their own, and were dropped
  // from this one (2026-10-28).
  check("no night mess is listed", !items.some((i) => i.menu === "night"));
  check("no hostel lists its reps", CAMPUS_HOSTELS.every((h) => !("reps" in h)));
  // Every shop is under All Shops & Food; a hostel tab is its own staff only.
  const shopNames = new Set(PLACES.flatMap((p) => p.items.map((i) => i.name)));
  check("no hostel repeats a shop", CAMPUS_HOSTELS.every((h) =>
    h.items.every((i) => !i.menu && !shopNames.has(i.name))));
  // Rows with a number to ring come before rows without one.
  const numbersFirst = (list) => list.every((i, n) => n === 0 || i.phones.length === 0
    || list[n - 1].phones.length > 0);
  check("rows with a number come first", [...CAMPUS_HOSTELS, ...PLACES].every((g) => numbersFirst(g.items)));
  // One electrician serves the whole campus: the same row in every hostel.
  const electricians = CAMPUS_HOSTELS.map((h) => h.items.find((i) => i.name === "Campus Electrician"));
  check("every hostel lists the campus electrician", electricians.every(Boolean)
    && electricians.every((e) => JSON.stringify(e) === JSON.stringify(electricians[0])));
  check("no delivery charge is shown", items.every((i) => !/₹|Rs/.test(i.delivery)));
  // A "contact the rep" row links to POR details with a search for that rep.
  // It must find the one person, or the link lands on a list to scroll.
  const repRows = CAMPUS_HOSTELS.flatMap((h) => h.items.filter((i) => i.rep).map((i) => [h.id, i.rep]));
  check("'contact the rep' rows name their own hostel",
    repRows.length > 0 && repRows.every(([hid, rep]) => hid === rep));
  check("and say the hostel's book is the other way in",
    CAMPUS_HOSTELS.every((h) => h.items.filter((i) => i.rep)
      .every((i) => i.note === `Contact ${h.id} Rep or write in ${h.id} book`)));
  check("and the search they open finds exactly that rep",
    CAMPUS_HOSTELS.every((h) => {
      const found = searchPor("student-council", `${h.id} Hostel Representative`)
        .flatMap((s) => s.people);
      return found.length === 1 && found[0].role === `${h.id} Hostel Representative`;
    }));

  const doctor = MEDICAL.find((m) => m.week);
  check("the doctor shows timings, no numbers", doctor?.phones.length === 0);
  check("and comes first in Medical", MEDICAL[0] === doctor);
  check("the doctor's week runs Monday to Sunday",
    doctor?.week.map((d) => d.day).join() === "Monday,Tuesday,Wednesday,Thursday,Friday,Saturday,Sunday");
  check("27 Oct 2026 is a Tuesday", dayName(new Date(2026, 9, 27, 12)) === "Tuesday");
  check("the forms' Tagore opens the WH tab", hostelTab("Tagore") === "WH");
  check("case doesn't matter", hostelTab("lvh") === "LVH");
  // Annexe has no tab of its own; nor does a hostel nobody typed.
  check("Annexe opens the first tab", hostelTab("Annexe") === CAMPUS_HOSTELS[0].id);
  survives("no saved hostel", () => hostelTab(undefined));
}

console.log("");
console.log("Pre MT / Post MT ticks");
{
  const t = { id: "t2", term_start: "2026-09-07", pre_mid_end: "2026-10-09", post_mid_start: "2026-11-02" };
  const same = (a, b) => a.pre === b.pre && a.post === b.post;

  check("opens on pre-mid in the first half", same(defaultHalves("2026-09-20", t), { pre: true, post: false }));
  // The mid-term exams and Puja sit between the two halves; the first half
  // stays until the second begins, or nothing would be ticked for three weeks.
  check("stays on pre-mid through the gap", same(defaultHalves("2026-10-20", t), { pre: true, post: false }));
  check("moves to post-mid the day it starts", same(defaultHalves("2026-11-02", t), { pre: false, post: true }));
  check("with no term neither is ticked", same(defaultHalves("2026-11-02", null), { pre: false, post: false }));

  // A full-term course that changes slots at the mid-term, a half-term
  // course, and a plain full-term one.
  const rows = [
    { subject: "Ops", term_phase: "pre_mid", day_of_week: 1 },
    { subject: "Ops", term_phase: "post_mid", day_of_week: 2 },
    { subject: "Models", term_phase: "pre_mid", day_of_week: 3 },
    { subject: "Macro", term_phase: "full", day_of_week: 4 },
  ];
  const postOnly = { pre: false, post: true };
  const none = { pre: false, post: false };
  const names = (list) => list.map((r) => `${r.subject}${r.day_of_week}`).join();

  check("a full-term course shows with nothing ticked", halfShown("full", none));
  check("a missing phase counts as full-term", halfShown(undefined, none));
  check("the grid keeps only the ticked half's meetings", names(rowsForHalves(rows, postOnly)) === "Ops2,Macro4");
  check("the grid with nothing ticked keeps full-term rows", names(rowsForHalves(rows, none)) === "Macro4");
  // Profile keeps the whole course: dropping its pre-mid row would drop the
  // marks made in it from the total.
  check("Profile keeps every row of a course it shows",
    names(coursesForHalves(rows, postOnly)) === "Ops1,Ops2,Macro4");
  check("Profile hides a course of the unticked half", !coursesForHalves(rows, postOnly).some((r) => r.subject === "Models"));
  check("a course in both halves is full-term", courseHalf(rows.filter((r) => r.subject === "Ops")) === "full");
  check("a course in one half is that half", courseHalf(rows.filter((r) => r.subject === "Models")) === "pre_mid");
  check("no rows is full-term", courseHalf([]) === "full");
  // Only the split full-term course: ticks change the grid, not Profile.
  const splitOnly = rows.filter((r) => r.subject !== "Models");
  check("the grid offers ticks for a split full-term course", gridHasHalves(splitOnly));
  check("Profile doesn't, since they would change nothing", !profileHasHalves(splitOnly));
  check("Profile offers them for a half-term course", profileHasHalves(rows));

  const memory = () => {
    const m = new Map();
    return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)) };
  };
  const s = memory();
  check("nothing saved opens on the default",
    same(loadHalves("timetable", t, "2026-11-10", s), { pre: false, post: true }));
  saveHalves("timetable", t, { pre: true, post: true }, s);
  check("a saved choice is what opens", same(loadHalves("timetable", t, "2026-11-10", s), { pre: true, post: true }));
  check("the grid's choice isn't Profile's", same(loadHalves("profile", t, "2026-11-10", s), { pre: false, post: true }));
  saveHalves("profile", t, { pre: false, post: false }, s);
  check("Profile keeps its own", same(loadHalves("profile", t, "2026-11-10", s), { pre: false, post: false }));
  check("and saving it left the grid's alone", same(loadHalves("timetable", t, "2026-11-10", s), { pre: true, post: true }));
  check("a new term opens on its own default",
    same(loadHalves("timetable", { ...t, id: "t3", post_mid_start: "2027-02-01" }, "2026-12-20", s), { pre: true, post: false }));

  const broken = { getItem: () => { throw new Error("blocked"); }, setItem: () => { throw new Error("blocked"); } };
  check("storage that throws opens on the default",
    same(loadHalves("timetable", t, "2026-11-10", broken), { pre: false, post: true }));
  survives("saving to storage that throws", () => saveHalves("timetable", t, { pre: true, post: true }, broken));
  const junk = { getItem: () => "{not json", setItem: () => {} };
  check("junk in storage opens on the default", same(loadHalves("timetable", t, "2026-11-10", junk), { pre: false, post: true }));
  const odd = { getItem: () => JSON.stringify({ timetable: { term: "t2", pre: "yes", post: 1 } }), setItem: () => {} };
  check("a half-written choice opens on the default", same(loadHalves("timetable", t, "2026-11-10", odd), { pre: false, post: true }));
}

{
  console.log("\ngraduated batches");
  check("a batch is enrolled on the last day of April",
    !isGraduated(2027, new Date("2027-04-30T23:30:00")));
  check("and graduated from 1 May of its year", isGraduated(2027, new Date("2027-05-01T00:05:00")));
  check("an earlier batch is long graduated", isGraduated(2026, new Date("2026-12-18T10:00:00")));
  check("the batches on campus are not", !isGraduated(2027, new Date("2026-12-18T10:00:00"))
    && !isGraduated(2028, new Date("2026-12-18T10:00:00")));
  check("an address with no year never graduates", !isGraduated(null, new Date("2040-01-01T10:00:00")));
  // The alert sender keeps its own copy of the date (Deno can't import this
  // file), so this is what stops the two from parting ways.
  const sender = readFileSync(path.join(process.cwd(), "supabase/functions/send-class-alerts/index.ts"), "utf8");
  check("send-class-alerts stops alerts on the same date",
    sender.includes(`GRADUATED_FROM_MONTH_DAY = "${GRADUATED_FROM}"`));
  const retire = readFileSync(path.join(process.cwd(), "supabase/retire-graduated.sql"), "utf8");
  check("retire-graduated.sql picks out graduates by the same date",
    retire.includes(`make_date(p.cohort_year, ${Number(GRADUATED_FROM.slice(0, 2))}, ${Number(GRADUATED_FROM.slice(3))})`));
}

Promise.all(later).catch((err) => {
  fail++;
  console.log("  FAIL an asynchronous check threw\n       " + (err?.stack || err));
}).then(() => {
  console.log(`\n${fail === 0 ? "all logic checks passed" : fail + " FAILURES"}`);
  process.exit(fail ? 1 : 0);
});
