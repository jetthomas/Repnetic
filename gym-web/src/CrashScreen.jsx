import { Component } from 'react';
import { reportError } from './api';
import { t } from './text';

// Shown instead of a blank page when a screen throws while drawing. The workout in progress is kept
// in localStorage (Draft.jsx), so Reload brings it back. React still needs a class for this.
// shortcut: Reload only; if a saved workout is itself what crashes, it crashes again. Add a
// "Discard workout" button if that ever happens
export default class CrashScreen extends Component {
  state = { crashed: false };

  static getDerivedStateFromError() {
    return { crashed: true };
  }

  componentDidCatch(error) {
    reportError('crash', error);
  }

  render() {
    if (!this.state.crashed) return this.props.children;
    return (
      <div className="admin-page">
        <main className="admin-content">
          <section className="card empty-state" role="alert">
            <p className="headline">{t('crashScreen.somethingWentWrong')}</p>
            <p className="hint">{t('crashScreen.ifYouWereInA')}</p>
            <button className="login-btn" type="button" onClick={() => window.location.reload()}>
              {t('crashScreen.reload')}
            </button>
          </section>
        </main>
      </div>
    );
  }
}
