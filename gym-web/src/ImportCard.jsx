import { useEffect, useRef, useState } from 'react';
import {
  addFoods,
  getExercises,
  getExport,
  IMPORT_BATCH,
  importWorkouts,
  logMeasurement,
  logWeight,
  setWater,
} from './api';
import ErrorMsg from './ErrorMsg';
import Notice from './Notice';
import ExercisePicker from './ExercisePicker';
import {
  EXAMPLE_CSV,
  importId,
  matchExercises,
  newLog,
  newWorkouts,
  readWorkouts,
  workoutBody,
} from './importCsv';
import Segmented from './Segmented';
import ShowWord from './ShowWord';
import { weightUnit } from './units';
import { shortDate } from './week';
import { t } from './text';

// "85 foods, 1 weigh-in": how many of each there are, without the ones there are none of
const KINDS = ['workouts', 'food', 'bodyWeights', 'water', 'measurements'];
const counted = (counts) =>
  KINDS.filter((kind) => counts[kind])
    .map((kind) => t(`importCard.${kind}Count`, { n: counts[kind] }))
    .join(', ');
const sizes = (log) => Object.fromEntries(KINDS.map((kind) => [kind, log?.[kind]?.length ?? 0]));

// Account: brings in workout history from another app's CSV export, or everything from Repnetic's own.
// The member checks which library exercise each name in the file is (or skips it), then each workout is
// saved like a new one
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
      if (found.workouts.length === 0 && !counted(sizes(found.log)))
        throw new Error(t('importCard.thisFileHasNothingTo'));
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
    setError('');
    let done = 0;
    let total = 0;
    let ms = 1500; // a guess for the first batch; each later one is timed by the one before
    setShown(0);
    setProgress({ done, sending: 0, total: 1, ms });
    try {
      // Repnetic's own export may be of this very account, so only what's missing from it is saved
      const there = file.log && (await getExport(token));
      const fresh = there ? newWorkouts(file.workouts, there) : file.workouts;
      const log = there && newLog(file.log, there);
      // The API refuses a workout in the future
      const todo = fresh
        .map((w) => [w, workoutBody(w, unit, ids)])
        .filter(([, body]) => body && Date.parse(body.date) <= Date.now());
      // A request each: [how many it saves, sends it]. Workouts go a batch at a time, as a file can hold
      // years of them
      const jobs = [];
      for (let i = 0; i < todo.length; i += IMPORT_BATCH) {
        const batch = todo.slice(i, i + IMPORT_BATCH);
        jobs.push([
          batch.length,
          async () =>
            importWorkouts(
              token,
              await Promise.all(
                batch.map(async ([w, body]) => ({ clientId: await importId(w), ...body })),
              ),
            ),
        ]);
      }
      if (log)
        jobs.push(
          ...log.food.map((m) => [m.foods.length, () => addFoods(token, m)]),
          ...log.bodyWeights.map((w) => [1, () => logWeight(token, w.date, w.kg)]),
          ...log.water.map((w) => [1, () => setWater(token, w.date, w.ml)]),
          ...log.measurements.map((m) => [1, () => logMeasurement(token, m.date, m.part, m.cm)]),
        );
      total = jobs.reduce((sum, [n]) => sum + n, 0);
      for (const [sending, send] of jobs) {
        setProgress({ done, sending, total, ms });
        const start = Date.now();
        await send();
        done += sending;
        ms = Math.max(Date.now() - start, 200);
      }
      setProgress({ done, sending: 0, total, ms });
      // Full again for a moment, so the bar is seen to finish before the card moves on
      await new Promise((resolve) => setTimeout(resolve, 300));
      if (log) {
        const added = counted({
          ...sizes(log),
          workouts: todo.length,
          food: log.food.reduce((sum, m) => sum + m.foods.length, 0),
        });
        const same = log.there + file.workouts.length - fresh.length;
        setNotice(
          [
            added ? t('importCard.added', { list: added }) : t('importCard.nothingNewToAdd'),
            same && t('importCard.alreadyInYourAccount', { number: same }),
            log.old && t('importCard.over10YearsOldLeft', { number: log.old }),
          ]
            .filter(Boolean)
            .join(' '),
        );
      } else setNotice(t('importCard.doneWorkoutsFromTheFile', { count: todo.length }));
      setFile(null);
    } catch (err) {
      setError(
        total
          ? t('importCard.stoppedAfterOfImportingThe', { done, total, message: err.message })
          : err.message,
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
  const dates =
    file?.workouts.length > 0 &&
    t('importCard.workoutsFromTo', {
      workouts: counted({ workouts: file.workouts.length }),
      from: shortDate(file.workouts[0].start),
      to: shortDate(file.workouts.at(-1).start),
    });
  // "12 workouts, 1 Nov to 20 Dec." and, from Repnetic's own export, "Also 85 foods, 10 weigh-ins."
  const more = counted(sizes(file?.log));
  const about = [dates, more && t(dates ? 'importCard.alsoMore' : 'importCard.more', { more })]
    .filter(Boolean)
    .join(' ');
  const label = progress
    ? t('importCard.saving', { percent: Math.floor(shown) })
    : t('importCard.import');

  return (
    // Its own page's heading names it (App.jsx), so the card starts with what it does
    <section
      className={file ? 'card hero' : 'card hero split'}
      aria-label={t('importCard.importWorkouts')}
    >
      <div>
        <p className="row-sub explain">{file ? about : t('importCard.chooseACsvFileAnother')}</p>
        {/* Every column importCsv.js reads (LAYOUTS); ImportCard.test.jsx checks none is missing */}
        {!file && (
          <details className="import-help">
            <summary>
              {t('importCard.whatTheFileShouldLook')}
              <ShowWord />
            </summary>
            <div className="import-help-body">
              <p className="hint">{t('importCard.aCsvFileWithA')}</p>
              {/* Scrolls sideways on a phone, so it takes focus for the keyboard to scroll it */}
              <pre
                className="import-example"
                tabIndex={0}
                aria-label={t('importCard.exampleCsvFile')}
              >
                <code>
                  <b>{EXAMPLE_CSV.split('\n')[0]}</b>
                  {EXAMPLE_CSV.slice(EXAMPLE_CSV.indexOf('\n'))}
                </code>
              </pre>
              <table className="import-columns">
                <thead>
                  <tr>
                    <th scope="col">{t('importCard.column')}</th>
                    <th scope="col">{t('importCard.example')}</th>
                  </tr>
                </thead>
                {[
                  [
                    t('importCard.needed'),
                    [
                      ['Date', '2026-05-11 18:30'],
                      ['Exercise Name', 'Bench Press'],
                      ['Reps', '8'],
                    ],
                  ],
                  [
                    t('importCard.optional'),
                    [
                      ['Weight', t('importCard.n80OrBlankForBodyweight')],
                      ['Workout Name', t('importCard.pushDay')],
                      ['Duration', '1h 5m'],
                      ['Set Order', t('importCard.n123OrW')],
                      ['RPE', '8'],
                      ['Workout Notes', t('importCard.feltStrong')],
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
              <p className="hint">{t('importCard.weightsCanBeKgOr')}</p>
              <p className="hint">{t('importCard.filesWithStartTimeExercise')}</p>
              <p className="hint">{t('importCard.aFileSavedWithExport')}</p>
            </div>
          </details>
        )}
        <ErrorMsg>{error}</ErrorMsg>
        <Notice>{notice}</Notice>
      </div>
      {/* Hidden, opened by the button: a file box can't be styled like the other buttons */}
      <input ref={input} type="file" accept=".csv,text/csv" hidden onChange={read} />
      {!file && (
        <button className="pill-btn filled" type="button" onClick={() => input.current.click()}>
          {t('importCard.chooseFile')}
        </button>
      )}

      {file && (
        <>
          {file.skipped > 0 && (
            <p className="hint">{t('importCard.timedOrDistanceSetsHave', { n: file.skipped })}</p>
          )}
          {/* The file says its unit only in some layouts */}
          {!file.unit && (
            <Segmented
              className="field import-unit"
              legend={t('importCard.weightsInThisFileAre')}
              name="import-unit"
              options={[
                ['kg', 'kg'],
                ['lb', 'lb'],
              ]}
              value={unit}
              onChange={setUnit}
            />
          )}
          {names.length > 0 && (
            <>
              <h3 className="group-title">
                {t('importCard.exercises')}
                {unmatched > 0 && (
                  <span className="row-sub">{t('importCard.toPickOrSkip', { unmatched })}</span>
                )}
              </h3>
              <div className="group">
                {names.map((name) => {
                  const exercise = choices.get(name);
                  return (
                    <div className="row static" key={name}>
                      <span className="row-text">
                        {name}
                        <span className="row-sub">
                          {exercise
                            ? t('importCard.savedAsSets', {
                                n: file.sets.get(name),
                                name: exercise.name,
                              })
                            : t('importCard.skippedSets', { n: file.sets.get(name) })}
                        </span>
                      </span>
                      <button
                        className="ghost-btn"
                        type="button"
                        aria-label={t('importCard.pickTheExerciseFor', { name })}
                        disabled={!!progress}
                        onClick={() => setPicking(name)}
                      >
                        {exercise ? t('importCard.change') : t('importCard.pick')}
                      </button>
                      {exercise && (
                        <button
                          className="ghost-btn"
                          type="button"
                          aria-label={t('importCard.skip2', { name })}
                          disabled={!!progress}
                          onClick={() => choose(name, null)}
                        >
                          {t('importCard.skip')}
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            </>
          )}
          <div className="form-buttons">
            <button
              className="outline-btn wide"
              type="button"
              disabled={!!progress}
              onClick={() => setFile(null)}
            >
              {t('importCard.cancel')}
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
          title={t('importCard.saveAs', { picking })}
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
