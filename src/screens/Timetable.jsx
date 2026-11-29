import { useMemo, useState } from "react";
import {
  DAYS, SLOT_STARTS, SLOT_ENDS,
  pretty, toMinutes, weekdayOf, isoDate, breakOn, undecidedReschedules,
  rescheduleProposals, loadDismissedProposals, dismissProposal,
} from "../lib/api";
import { HALF_LABEL, gridHasHalves, rowsForHalves } from "../lib/halves";
import HalfTicks, { useHalves } from "./HalfTicks";
import PickReminder from "./PickReminder";

const fmtWhen = (iso) =>
  new Date(`${iso}T00:00:00`).toLocaleDateString(undefined, {
    weekday: "short", day: "numeric", month: "short",
  });

/**
 * The week as an actual grid — time down the left, days across the top.
 *
 * This is how the published timetable looks and how students picture their
 * week, so spatial memory ("Tuesday afternoon block") transfers directly.
 * The day columns scroll horizontally on a phone while the time gutter stays
 * pinned, because six readable columns don't fit in 380px.
 */
export default function Timetable({
  classes, now, term, overrides = [], consensus = [], onShowCalendar, onReschedule,
  onShowBreakdown, onShowAttendance, onMove, pendingCount = 0, oltSync = false,
  // Classes OLT and the student have marked differently; any at all puts a
  // red mark on the button that leads to the list of them.
  oltMismatches = 0,
  // What the reminder offers before anything is picked. See PickReminder.
  pickKind, onPickCourses,
  // Stands in for the remembered Pre MT / Post MT ticks in the smoke test.
  halvesInitial,
}) {
  const today = weekdayOf(now);
  const date = isoDate(now);
  const nowMinutes = now.getHours() * 60 + now.getMinutes();
  const activeBreak = breakOn(date, term);

  // Only the halves the student has ticked, opening on the one that is
  // running. Without ticks the grid drew whichever half the calendar said —
  // right for the week, but there was no way to look at the other one, and
  // a first-year grid runs both halves through the same five slots, so
  // drawing both at once showed two courses in every cell.
  const [halves, setHalves] = useHalves("timetable", term, date, halvesInitial);
  const ticks = gridHasHalves(classes);
  const shown = useMemo(() => rowsForHalves(classes, halves), [classes, halves]);
  const bothHalves = halves.pre && halves.post;

  // The Reschedule badge counts classes still waiting for a date — the same
  // kind of number as Edit attendance's badge: something left to do, rather
  // than a tally of changes already made, which the screen itself lists.
  const waitingForDate = useMemo(
    () => undecidedReschedules(overrides, classes).length,
    [overrides, classes],
  );

  // Moves enough of the section has recorded that this student hasn't. This
  // sits on the grid rather than behind the Reschedule button because it is
  // news about the week being looked at — a badge on a button only reaches
  // the people who were already going to press it.
  const [dismissed, setDismissed] = useState(loadDismissedProposals);
  const [busy, setBusy] = useState(false);
  const proposals = useMemo(
    () => rescheduleProposals(classes, term, consensus, overrides, dismissed),
    [classes, term, consensus, overrides, dismissed],
  );

  // Accepting is an ordinary move, made through the same call the Reschedule
  // form uses — so the mark already made travels with it, and this student's
  // own report joins the count they just agreed with.
  const accept = async (p) => {
    if (!onMove) return;
    setBusy(true);
    try {
      await onMove(p.cls, p.originalDate, {
        newDate: p.newDate,
        newStart: p.newStart,
        newEnd: SLOT_ENDS[p.newStart] ?? null,
      });
    } finally {
      setBusy(false);
    }
  };

  // Only render days and slots that are actually in use — an empty Sunday
  // column is just noise, and trimming makes the columns wider. In use by
  // what is shown: a slot only the unticked half meets in is an empty row.
  const days = useMemo(() => {
    const used = new Set(shown.map((c) => c.day_of_week));
    const list = [1, 2, 3, 4, 5, 6, 7].filter((d) => used.has(d));
    return list.length ? list : [1, 2, 3, 4, 5];
  }, [shown]);

  const slots = useMemo(() => {
    const used = new Set(shown.map((c) => c.start_time));
    const known = SLOT_STARTS.filter((s) => used.has(s));
    // Anything off the standard grid (a hand-entered class) still gets a row.
    const extra = [...used].filter((s) => !SLOT_STARTS.includes(s));
    const all = [...known, ...extra].sort((a, b) => toMinutes(a) - toMinutes(b));
    return all.length ? all : SLOT_STARTS;
  }, [shown]);

  const cell = useMemo(() => {
    const map = new Map();
    for (const c of shown) {
      const k = `${c.day_of_week}|${c.start_time}`;
      const list = map.get(k) ?? [];
      // A fixed-date course occupies the same weekday slot on several dates.
      // The grid is a weekly view, so collapse them into one block and let the
      // tag say it only runs on specific days.
      if (c.session_date && list.some((x) => x.subject === c.subject)) {
        const existing = list.find((x) => x.subject === c.subject);
        existing._dateCount = (existing._dateCount ?? 1) + 1;
      } else {
        list.push({ ...c, _dateCount: c.session_date ? 1 : undefined });
      }
      map.set(k, list);
    }
    return map;
  }, [shown]);

  // Only the term calendar under it: the other three act on the student's own
  // classes, and with none they would open on empty screens. The calendar's
  // dates are the term's, picked or not.
  if (!classes.length) {
    return (
      <>
        <div className="eyebrow">Timetable</div>
        <PickReminder kind={pickKind} where="timetable" onPick={onPickCourses} />
        {onShowCalendar && (
          <div className="tt-actions">
            <button className="btn ghost" onClick={onShowCalendar}>
              Term calendar
            </button>
          </div>
        )}
      </>
    );
  }

  return (
    <>
      {/* The ticks only for a student who has a half-term course; for anyone
          else both would do nothing. */}
      <div className="eyebrow">
        Timetable
        {ticks && <HalfTicks halves={halves} onChange={setHalves} />}
      </div>

      {activeBreak && (
        <div className="banner warn" style={{ marginTop: 0, marginBottom: 14 }}>
          <p>
            <strong>{activeBreak.label}</strong> until{" "}
            {new Date(`${activeBreak.to_date}T00:00:00`).toLocaleDateString(undefined, {
              day: "numeric", month: "short",
            })}
            . No classes, and no alerts.
          </p>
        </div>
      )}

      {shown.length === 0 ? (
        <div className="empty">Tick Pre MT or Post MT to see those courses.</div>
      ) : (
      <div className="tt-scroll">
        <div
          className="tt-grid"
          style={{ gridTemplateColumns: `52px repeat(${days.length}, minmax(126px, 1fr))` }}
        >
          {/* header row */}
          <div className="tt-corner" />
          {days.map((d) => (
            <div key={d} className={`tt-day${d === today ? " today" : ""}`}>
              {DAYS[d - 1]}
            </div>
          ))}

          {/* one row per slot */}
          {slots.map((slot) => {
            const start = toMinutes(slot);
            const end = toMinutes(SLOT_ENDS[slot] ?? slot);
            const liveSlot = nowMinutes >= start && nowMinutes < end;

            return (
              <div className="tt-row" key={slot} style={{ display: "contents" }}>
                <div className={`tt-time${liveSlot ? " live" : ""}`}>
                  {pretty(slot).replace(" ", "")}
                  <small>{pretty(SLOT_ENDS[slot] ?? slot).replace(" ", "")}</small>
                </div>

                {days.map((d) => {
                  const items = cell.get(`${d}|${slot}`) ?? [];
                  const isNow = liveSlot && d === today;

                  return (
                    <div className={`tt-cell${isNow ? " now" : ""}`} key={`${d}|${slot}`}>
                      {items.map((c) => {
                        // The half is worth a tag only when both are on the
                        // grid; with one ticked, every block would say it.
                        const half = bothHalves ? HALF_LABEL[c.term_phase] : null;
                        return (
                          <div className="tt-block" key={c.id}>
                            <div className="tt-name">{c.subject}</div>
                            <div className="tt-meta">
                              {c.room || "—"}
                              {c.section ? ` · ${c.section}` : ""}
                            </div>
                            {(half || c._dateCount) && (
                              <div className="tt-tags">
                                {c._dateCount ? (
                                  <span className="tag signal">
                                    {c._dateCount} date{c._dateCount === 1 ? "" : "s"}
                                  </span>
                                ) : null}
                                {half && <span className="tag">{half}</span>}
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  );
                })}
              </div>
            );
          })}
        </div>
      </div>
      )}

      {/* Only what concerns this week's schedule: the two about what was
          recorded against it on top, as the ones reached for most, then the
          two that explain or change it. The directories are reference
          material rather than the week itself, so they live under Utils;
          choosing courses is an account-level decision and lives on Profile. */}
      <div className="tt-actions">
        {onShowBreakdown && (
          <button
            className={`btn ghost${oltSync && oltMismatches > 0 ? " has-bang" : ""}`}
            onClick={onShowBreakdown}
          >
            {oltSync && oltMismatches > 0 && (
              <span
                className="tt-bang"
                role="img"
                aria-label={`OLT disagrees with ${oltMismatches} ${oltMismatches === 1 ? "mark" : "marks"}`}
              >
                !
              </span>
            )}
            {/* Short forms of the screen's heading, kept to fit the row. */}
            {oltSync ? "Date-wise status & OLT Sync" : "Date-wise attendance"}
          </button>
        )}
        {onShowAttendance && (
          <button className="btn ghost" onClick={onShowAttendance}>
            Edit Attendance
            {pendingCount > 0 && (
              <span className="tag signal" style={{ marginLeft: 6 }}>{pendingCount}</span>
            )}
          </button>
        )}
        {onShowCalendar && (
          <button className="btn ghost" onClick={onShowCalendar}>
            Term calendar
          </button>
        )}
        {onReschedule && (
          <button className="btn ghost" onClick={onReschedule}>
            Reschedule Classes
            {waitingForDate > 0 && (
              <span className="tag signal" style={{ marginLeft: 6 }}>{waitingForDate}</span>
            )}
          </button>
        )}
      </div>

      {/* Stated, not applied. The section being sure is good evidence about a
          class and no evidence at all about whether this student takes it the
          way the others do — so it stays a sentence with two answers until
          one of them is given. */}
      {onMove && proposals.map((p) => (
        <div className="banner compact" key={p.key}>
          <p>
            <strong>{p.cls.subject}</strong> moved to {fmtWhen(p.newDate)}{" "}
            {pretty(p.newStart)} — {p.reports} in your section recorded this.
          </p>
          <div className="banner-acts">
            <button className="mark" disabled={busy} onClick={() => accept(p)}>
              Accept
            </button>
            <button className="mark" onClick={() => setDismissed(dismissProposal(p.key))}>
              Reject
            </button>
          </div>
        </div>
      ))}
    </>
  );
}
