// Figures side by side. stats: [label, value] pairs
export default function StatRow({ stats, ...rest }) {
  return (
    <dl className="stat-grid stat-row" {...rest}>
      {stats.map(([label, value]) => (
        <div key={label} className="stat">
          <dt>{label}</dt>
          <dd>{value}</dd>
        </div>
      ))}
    </dl>
  );
}
