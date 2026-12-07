import { Fragment } from 'react';

// A number whose digits roll like an odometer when it changes (see .odo-digit in index.css).
// `text` is the number as it's shown ("1,250", "1:05"). Each character is keyed by its place from
// the right, so a digit keeps its element, and rolls, while the number grows or shrinks on the left
export default function Odometer({ text }) {
  const chars = [...text];
  return chars.map((ch, i) => {
    const key = chars.length - i;
    return /\d/.test(ch) ? (
      <span key={key} className="odo-digit" style={{ '--d': ch }}>
        {ch}
      </span>
    ) : (
      <Fragment key={key}>{ch}</Fragment>
    );
  });
}
