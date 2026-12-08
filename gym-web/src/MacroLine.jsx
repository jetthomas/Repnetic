import { total } from './meals';

const g = (foods, field) => Math.round(total(foods, field) * 10) / 10;

// "450 kcal  P 30g  C 40g  F 10g" for one food or a whole meal: spaced apart, no dots between,
// the macros in their colours. No-break spaces, so "F 22g" never splits across two lines
export default function MacroLine({ foods, className = 'row-sub' }) {
  return (
    <span className={`${className} macro-line`}>
      <span className="macro-kcal">{total(foods, 'kcal')}&nbsp;kcal</span>
      <span className="macro-protein">P&nbsp;{g(foods, 'proteinG')}g</span>
      <span className="macro-carbs">C&nbsp;{g(foods, 'carbsG')}g</span>
      <span className="macro-fat">F&nbsp;{g(foods, 'fatG')}g</span>
    </span>
  );
}
