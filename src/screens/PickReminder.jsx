/**
 * What Today and the Timetable show before a student has picked anything.
 *
 * Picking used to be a wall: the app opened on the picker and nothing else
 * could be reached until it was saved. That held a student who only wanted
 * the mess menu or a phone number hostage to a choice they might not be
 * ready to make — electives aren't always settled on the first day of term.
 * So the picker waits behind this instead, and it is loud on purpose: with
 * nothing picked there are no classes, no alerts and no attendance, and the
 * two screens that would show them are where the student looks for them.
 *
 * `kind` is the catalogue's, as for the picker itself: a core curriculum is
 * chosen by section, electives by course, and the button names the screen it
 * opens.
 */
export default function PickReminder({ kind, where, onPick, full = false }) {
  const thing = kind === "sections" ? "section" : "courses";
  return (
    <div className={`pick-reminder${full ? " full" : ""}`}>
      <h2>Pick your {thing}</h2>
      <p>
        {where === "today"
          ? `Today's classes show here once you've picked your ${thing}.`
          : `Your week's grid shows here once you've picked your ${thing}.`}
        {" "}Alerts before class and attendance start then too.
      </p>
      {onPick && (
        <button className="btn pick-reminder-go" onClick={onPick}>
          Pick your {thing}
        </button>
      )}
    </div>
  );
}
