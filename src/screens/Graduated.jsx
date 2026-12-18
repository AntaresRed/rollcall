/**
 * What a graduate finds where the timetable and attendance used to be.
 *
 * Those features are kept for the batches still enrolled (see isGraduated in
 * src/lib/api.js), and only those. A graduate keeps the rest of the app,
 * Leave Mail included, so this stands in place — on Today, the Timetable and
 * Profile's attendance — rather than the tab vanishing: a missing tab looks
 * like a fault, a note says why. Warm on purpose: the person reading it has
 * just finished two years here.
 *
 *   feature   "today" | "timetable" | "attendance" — which one this stands
 *             in for
 *   cohort    the graduating year, to congratulate by name
 *   onUtils   opens the Utils tab; left out where it would be no help
 */
const COPY = {
  today: {
    head: "Your timetable has graduated too",
    body: "Class schedules and attendance stay with the batches still on campus — you've more than earned your break from them.",
  },
  timetable: {
    head: "No more 8:30s",
    body: "The weekly timetable, attendance and reschedules are kept for the batches currently enrolled. Yours is a finished chapter, and a good one.",
  },
  attendance: {
    head: "Attendance has hung up its boots",
    body: "It's kept for the batches currently enrolled. However the numbers ended, you made it.",
  },
};

/** The Utils features a graduate keeps, as they're named there. */
const STILL_YOURS = ["Mess menus", "Directories", "Campus services", "J-Maps", "and the rest of Utils"];

export default function Graduated({ feature, cohort, onUtils = null }) {
  const copy = COPY[feature] ?? COPY.today;
  return (
    <div className={`graduated${feature === "attendance" ? " compact" : ""}`}>
      <CapIcon />
      <h2>{copy.head}</h2>
      {cohort && feature !== "attendance" && (
        <p className="graduated-class">Congratulations, class of {cohort}.</p>
      )}
      <p>{copy.body}</p>
      {/* What's still theirs, each one picked out so it reads at a glance
          rather than as the tail of a sentence, and the button names them
          too: "Open Utils" meant nothing to someone who never used the tab. */}
      {onUtils && (
        <>
          <p className="graduated-still">Still all yours:</p>
          <ul className="graduated-kept">
            {STILL_YOURS.map((f) => <li key={f}>{f}</li>)}
          </ul>
          <button className="btn block graduated-go" onClick={onUtils}>
            See mess menus, directories & more
          </button>
        </>
      )}
    </div>
  );
}

/** A mortarboard, in the line style of the tab icons. */
function CapIcon() {
  return (
    <svg className="graduated-cap" width="30" height="30" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path d="M2.5 9.5 12 5l9.5 4.5L12 14 2.5 9.5Z" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" />
      <path d="M6.5 11.5v4c0 1.4 2.5 2.8 5.5 2.8s5.5-1.4 5.5-2.8v-4" stroke="currentColor" strokeWidth="1.6"
            strokeLinecap="round" strokeLinejoin="round" />
      <path d="M21.5 9.5v5" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
    </svg>
  );
}
