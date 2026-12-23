// The errors under a routine's or a ready-made plan's row, which is too narrow to hold them. checks and
// boxes: each box's rangeCheck and useFieldError, by field
export default function RowErrors({ id, checks, boxes, className }) {
  const shown = Object.keys(boxes).filter((field) => boxes[field].shown);
  if (shown.length === 0) return null;
  return (
    <div className={className}>
      {shown.map((field) => (
        <p key={field} id={`${id}-${field}`} className="field-error">
          {checks[field].error}
        </p>
      ))}
    </div>
  );
}
