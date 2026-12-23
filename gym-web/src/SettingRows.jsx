// A setting's row with an on/off switch
export function SwitchRow({ id, label, sub, checked, disabled = false, onChange }) {
  return (
    <div className="row static">
      <label className="row-text" htmlFor={id}>
        {label}
        <span className="row-sub">{sub}</span>
      </label>
      <input
        id={id}
        type="checkbox"
        className="switch"
        role="switch"
        checked={checked}
        disabled={disabled}
        onChange={(e) => onChange(e.target.checked)}
      />
    </div>
  );
}

// A setting's row with a drop-down. options: [value, text] pairs; `spoken`: a fuller name for a
// screen reader where the label alone doesn't say enough
export function SelectRow({ id, label, spoken, sub, value, options, onChange }) {
  return (
    <div className="row static">
      <label className="row-text" htmlFor={id}>
        {label}
        {sub && <span className="row-sub">{sub}</span>}
      </label>
      <select
        id={id}
        className="role-select"
        aria-label={spoken}
        value={value}
        onChange={(e) => onChange(e.target.value)}
      >
        {options.map(([v, text]) => (
          <option key={v} value={v}>
            {text}
          </option>
        ))}
      </select>
    </div>
  );
}
