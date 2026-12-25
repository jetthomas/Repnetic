import { total } from './meals';
import { roundToTenth } from './utils';
import { t } from './text';

// "450 kcal  P 30g  C 40g  F 10g" for one food or a whole meal: spaced apart, no dots between,
// the macros in their colours. No-break spaces, so "F 22g" never splits across two lines
export default function MacroLine({ foods, className = 'row-sub' }) {
  return (
    <span className={`${className} macro-line`}>
      <span className="macro-kcal">{t('macroLine.kcal', { total: total(foods, 'kcal') })}</span>
      <span className="macro-protein">
        {t('macroLine.protein', { g: roundToTenth(total(foods, 'proteinG')) })}
      </span>
      <span className="macro-carbs">
        {t('macroLine.carbs', { g: roundToTenth(total(foods, 'carbsG')) })}
      </span>
      <span className="macro-fat">
        {t('macroLine.fat', { g: roundToTenth(total(foods, 'fatG')) })}
      </span>
    </span>
  );
}
