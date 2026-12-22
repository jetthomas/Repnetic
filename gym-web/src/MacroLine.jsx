import { total } from './meals';
import { roundToTenth } from './utils';

// "450 kcal  P 30g  C 40g  F 10g" for one food or a whole meal: spaced apart, no dots between,
// the macros in their colours. No-break spaces, so "F 22g" never splits across two lines
export default function MacroLine({ foods, className = 'row-sub' }) {
  return (
    <span className={`${className} macro-line`}>
      <span className="macro-kcal">{total(foods, 'kcal')}&nbsp;kcal</span>
      <span className="macro-protein">P&nbsp;{roundToTenth(total(foods, 'proteinG'))}g</span>
      <span className="macro-carbs">C&nbsp;{roundToTenth(total(foods, 'carbsG'))}g</span>
      <span className="macro-fat">F&nbsp;{roundToTenth(total(foods, 'fatG'))}g</span>
    </span>
  );
}
