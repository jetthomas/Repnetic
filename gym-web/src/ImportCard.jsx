import { useEffect, useRef, useState } from 'react';
import { getExercises, IMPORT_BATCH, importWorkouts } from './api';
import ErrorMsg from './ErrorMsg';
import Notice from './Notice';
import ExercisePicker from './ExercisePicker';
import { ChevronRight } from './icons';
import { EXAMPLE_CSV, importId, matchExercises, readWorkouts, workoutBody } from './importCsv';
import { weightUnit } from './units';
import { shortDate } from './week';

// Account: brings in workout history from another app's CSV export. The member checks which
// library exercise each name in the file is (or skips it), then each workout is saved like a new one
export default function ImportCard({ token }) {
  const input = useRef(null);
  const [file, setFile] = useState(null); // what readWorkouts found in the file; null = none chosen
  const [choices, setChoices] = useState(new Map()); // each name in the file -> its exercise, null = skip
  const [unit, setUnit] = useState(weightUnit);
  const [picking, setPicking] = useState(null); // the name whose exercise is being picked
  const [progress, setProgress] = useState(null); // { done, sending, total, ms } while saving
  const [shown, setShown] = useState(0); // the bar's percentage, which moves on while a batch is out
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');

  // A batch takes a moment to save, so the bar moves on at a steady pace meanwhile, timed by how
  // long the last batch took (ms), stopping just short of the batch's end until the server answers
  useEffect(() => {
    if (!progress) return;
    const { done, sending, total, ms } = progress;
    const saved = total ? (100 * done) / total : 100;
    const aim = total ? (100 * (done + 0.95 * sending)) / total : 100;
    const step = ((aim - saved) * 100) / ms;
    const creep = setInterval(
      () => setShown((s) => Math.max(s, saved, Math.min(aim, s + step))),
      100,
    );
    return () => clearInterval(creep);
  }, [progress]);

  async function read(event) {
    const chosen = event.target.files[0];
    event.target.value = ''; // so picking the same file again still reads it
    if (!chosen) return;
    setError('');
    setNotice('');
    try {
      const found = readWorkouts(await chosen.text());
      if (found.workouts.length === 0) throw new Error('This file has no sets to import.');
      const sets = new Map();
      for (const e of found.workouts.flatMap((w) => w.exercises)) {
        sets.set(e.name, (sets.get(e.name) ?? 0) + e.sets.length);
      }
      setChoices(matchExercises([...sets.keys()], await getExercises(token)));
      setFile({ ...found, sets });
      if (found.unit) setUnit(found.unit);
    } catch (err) {
      setError(err.message);
    }
  }

  async function save() {
    const ids = new Map([...choices].filter(([, e]) => e).map(([name, e]) => [name, e.id]));
    // The API refuses a workout in the future
    const todo = file.workouts
      .map((w) => [w, workoutBody(w, unit, ids)])
      .filter(([, body]) => body && Date.parse(body.date) <= Date.now());
    setError('');
    let done = 0;
    let ms = 1500; // a guess for the first batch; each later one is timed by the one before
    setShown(0);
    try {
      // A batch a request, not one request per workout (a file can hold years of them)
      for (let i = 0; i < todo.length; i += IMPORT_BATCH) {
        const batch = todo.slice(i, i + IMPORT_BATCH);
        setProgress({ done, sending: batch.length, total: todo.length, ms });
        const start = Date.now();
        await importWorkouts(
          token,
          await Promise.all(
            batch.map(async ([w, body]) => ({ clientId: await importId(w), ...body })),
          ),
        );
        done += batch.length;
        ms = Math.max(Date.now() - start, 200);
      }
      setProgress({ done, sending: 0, total: todo.length, ms });
      // Full again for a moment, so the bar is seen to finish before the card moves on
      await new Promise((resolve) => setTimeout(resolve, 300));
      setNotice(`Done: ${todo.length} workouts from the file are in your history.`);
      setFile(null);
    } catch (err) {
      setError(
        `Stopped after ${done} of ${todo.length}: ${err.message} Importing the file again skips the ones already saved.`,
      );
    } finally {
      setProgress(null);
    }
  }

  const choose = (name, exercise) => setChoices(new Map(choices).set(name, exercise));
  // Ones with no match first: they're the ones to look at
  const names = file
    ? [...file.sets.keys()].sort(
        (a, b) => !!choices.get(a) - !!choices.get(b) || file.sets.get(b) - file.sets.get(a),
      )
    : [];
  const unmatched = names.filter((n) => !choices.get(n)).length;
  const label = progress ? `Saving ${Math.floor(shown)}%…` : 'Import';

  return (
    // Its own page's heading names it (App.jsx), so the card starts with what it does
    <section className={file ? 'card hero' : 'card hero split'} aria-label="Import workouts">
      <div>
        <p className="row-sub">
          {file
            ? `${file.workouts.length} workouts, ${shortDate(file.workouts[0].start)} to ${shortDate(file.workouts.at(-1).start)}.`
            : 'Bring your history from another app: export it there as a CSV file, then choose it here.'}
        </p>
        {/* Every column importCsv.js reads (LAYOUTS); ImportCard.test.jsx checks none is missing */}
        {!file && (
          <details className="import-help">
            <summary>
              What the file should look like
              <ChevronRight size={18} />
            </summary>
            <div className="import-help-body">
              <p className="hint">
                A CSV file with a header row, then one row per set. Sets with the same date and
                workout name make one workout, like this:
              </p>
              {/* Scrolls sideways on a phone, so it takes focus for the keyboard to scroll it */}
              <pre className="import-example" tabIndex={0} aria-label="Example CSV file">
                <code>
                  <b>{EXAMPLE_CSV.split('\n')[0]}</b>
                  {EXAMPLE_CSV.slice(EXAMPLE_CSV.indexOf('\n'))}
                </code>
              </pre>
              <table className="import-columns">
                <thead>
                  <tr>
                    <th scope="col">Column</th>
                    <th scope="col">Example</th>
                  </tr>
                </thead>
                {[
                  [
                    'Needed',
                    [
                      ['Date', '2026-05-11 18:30'],
                      ['Exercise Name', 'Bench Press'],
                      ['Reps', '8'],
                    ],
                  ],
                  [
                    'Optional',
                    [
                      ['Weight', '80, or blank for bodyweight'],
                      ['Workout Name', 'Push day'],
                      ['Duration', '1h 5m'],
                      ['Set Order', '1, 2, 3… or W, D, F for warm-up, drop, failure'],
                      ['RPE', '8'],
                      ['Workout Notes', 'Felt strong'],
                    ],
                  ],
                ].map(([group, rows]) => (
                  <tbody key={group}>
                    <tr>
                      <th scope="rowgroup" colSpan={2}>
                        {group}
                      </th>
                    </tr>
                    {rows.map(([column, example]) => (
                      <tr key={column}>
                        <td>{column}</td>
                        <td>{example}</td>
                      </tr>
                    ))}
                  </tbody>
                ))}
              </table>
              <p className="hint">
                Weights can be kg or lb: you choose after picking the file. Rows without reps (timed
                or distance sets) are skipped, and other columns are ignored.
              </p>
              <p className="hint">
                Files with start_time, exercise_title and reps columns work too, along with title,
                end_time, description, superset_id, set_type, weight_kg or weight_lbs, and rpe.
              </p>
            </div>
          </details>
        )}
        <ErrorMsg>{error}</ErrorMsg>
        <Notice>{notice}</Notice>
      </div>
      {/* Hidden, opened by the button: a file box can't be styled like the other buttons */}
      <input ref={input} type="file" accept=".csv,text/csv" hidden onChange={read} />
      {!file && (
        <button className="outline-btn" type="button" onClick={() => input.current.click()}>
          Choose file
        </button>
      )}

      {file && (
        <>
          {file.skipped > 0 && (
            <p className="hint">
              {file.skipped} timed or distance {file.skipped === 1 ? 'set has' : 'sets have'} no
              reps, so {file.skipped === 1 ? 'it’s' : 'they’re'} left out.
            </p>
          )}
          {/* The file says its unit only in some layouts */}
          {!file.unit && (
            <fieldset className="field import-unit">
              <legend>Weights in this file are in</legend>
              <div className="segmented">
                {['kg', 'lb'].map((u) => (
                  <label key={u}>
                    <input
                      type="radio"
                      name="import-unit"
                      value={u}
                      checked={unit === u}
                      onChange={() => setUnit(u)}
                    />
                    {u}
                  </label>
                ))}
              </div>
            </fieldset>
          )}
          <h3 className="group-title">
            Exercises
            {unmatched > 0 && <span className="row-sub">, {unmatched} to pick or skip</span>}
          </h3>
          <div className="group">
            {names.map((name) => {
              const exercise = choices.get(name);
              return (
                <div className="row static" key={name}>
                  <span className="row-text">
                    {name}
                    <span className="row-sub">
                      {exercise ? `Saved as ${exercise.name}` : 'Skipped'}, {file.sets.get(name)}{' '}
                      {file.sets.get(name) === 1 ? 'set' : 'sets'}
                    </span>
                  </span>
                  <button
                    className="ghost-btn"
                    type="button"
                    aria-label={`Pick the exercise for ${name}`}
                    disabled={!!progress}
                    onClick={() => setPicking(name)}
                  >
                    {exercise ? 'Change' : 'Pick'}
                  </button>
                  {exercise && (
                    <button
                      className="ghost-btn"
                      type="button"
                      aria-label={`Skip ${name}`}
                      disabled={!!progress}
                      onClick={() => choose(name, null)}
                    >
                      Skip
                    </button>
                  )}
                </div>
              );
            })}
          </div>
          <div className="form-buttons">
            <button
              className="outline-btn wide"
              type="button"
              disabled={!!progress}
              onClick={() => setFile(null)}
            >
              Cancel
            </button>
            {/* While saving, the button is the progress bar: grey covers the part still to go */}
            <button
              className="login-btn import-btn"
              type="button"
              disabled={!!progress}
              onClick={save}
              style={{
                '--done': `${progress ? shown : 100}%`,
              }}
            >
              {label}
              <span className="import-btn-left" aria-hidden="true">
                {label}
              </span>
            </button>
          </div>
        </>
      )}
      {picking && (
        <ExercisePicker
          token={token}
          title={`Save “${picking}” as`}
          onPick={(e) => {
            choose(picking, e);
            setPicking(null);
          }}
          onClose={() => setPicking(null)}
        />
      )}
    </section>
  );
}
