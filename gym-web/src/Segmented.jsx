// Radio buttons drawn as one segmented bar. options: [value, label] pairs
export default function Segmented({ legend, name, options, value, onChange, className = 'field' }) {
  return (
    <fieldset className={className}>
      <legend>{legend}</legend>
      <div className="segmented">
        {options.map(([id, label]) => (
          <label key={id}>
            <input
              type="radio"
              name={name}
              value={id}
              checked={value === id}
              onChange={() => onChange(id)}
            />
            {label}
          </label>
        ))}
      </div>
    </fieldset>
  );
}
