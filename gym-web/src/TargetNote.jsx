// Why a calorie estimate is higher than the member's answers came to (targets.js), or nothing.
// `target` is targets()' answer
export default function TargetNote({ target }) {
  const { raised } = target;
  if (!raised) return null;
  return (
    <div className="target-note">
      <h2 className="card-title">
        {raised.under18 ? 'No calories taken off' : 'Your target was raised'}
      </h2>
      <p className="row-sub">
        {raised.under18
          ? "You're under 18, so this is what you need to stay at your weight. Talk to a doctor before trying to lose weight."
          : `Your answers came to ${raised.from.toLocaleString()} kcal. We don't go below ${raised.min.toLocaleString()} a day. Talk to a doctor before eating less.`}
      </p>
    </div>
  );
}
