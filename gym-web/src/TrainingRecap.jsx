import { useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { duration } from './week';
import { trainingRecap } from './trainingRecap';
import { exportCardImage } from './ExportImage';
import useSubmit from './useSubmit';
import ErrorMsg from './ErrorMsg';
import Brand from './Brand';

// A quick read on the last seven days from the workout summaries already loaded for History.
export default function TrainingRecap({ workouts }) {
  const recap = trainingRecap(workouts);
  const exporting = useSubmit();
  const [sharing, setSharing] = useState(false);
  const cardRef = useRef(null);

  function share() {
    exporting.run(async () => {
      flushSync(() => setSharing(true));
      try {
        await exportCardImage(cardRef.current, { name: 'weekly-training-recap' });
      } finally {
        setSharing(false);
      }
    });
  }

  return (
    <section className="card training-recap" aria-labelledby="training-recap-title">
      <div className="training-recap-head">
        <h2 id="training-recap-title" className="section-title">
          Training recap
        </h2>
        <span className="row-sub">Last 7 days</span>
        <button className="ghost-btn" type="button" onClick={share} disabled={exporting.loading}>
          {exporting.loading ? 'Preparing…' : 'Share'}
        </button>
      </div>
      <dl className="recap-stats">
        <div>
          <dt>Workouts</dt>
          <dd>{recap.workouts}</dd>
        </div>
        <div>
          <dt>Sets logged</dt>
          <dd>{recap.sets}</dd>
        </div>
        <div>
          <dt>Recorded time</dt>
          <dd>{recap.durationSec ? duration(recap.durationSec) : '–'}</dd>
        </div>
      </dl>
      <ErrorMsg>{exporting.message}</ErrorMsg>
      {sharing && (
        <div style={{ position: 'fixed', left: -99999, top: 0 }} aria-hidden="true">
          <div ref={cardRef} className="share-card training-recap-share">
            <header>
              <p className="eyebrow">Last 7 days</p>
              <h1 className="share-title">Training recap</h1>
            </header>
            <dl className="share-stats">
              <div>
                <dt>Workouts</dt>
                <dd>{recap.workouts}</dd>
              </div>
              <div>
                <dt>Sets logged</dt>
                <dd>{recap.sets}</dd>
              </div>
              <div>
                <dt>Recorded time</dt>
                <dd>{recap.durationSec ? duration(recap.durationSec) : '–'}</dd>
              </div>
            </dl>
            <footer className="share-foot">
              <Brand />
              repnetic.app
            </footer>
          </div>
        </div>
      )}
    </section>
  );
}
