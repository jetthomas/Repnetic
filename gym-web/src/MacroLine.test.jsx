import { render } from '@testing-library/react';
import { expect, test } from 'vitest';
import MacroLine from './MacroLine';

test('sums the foods into calories then each macro, spaced apart with no dots between', () => {
  const { container } = render(
    <MacroLine
      foods={[
        { kcal: 200, proteinG: 10.04, carbsG: 20, fatG: 5.56 },
        { kcal: 100, proteinG: 5, carbsG: 0, fatG: 0 },
      ]}
    />,
  );
  const parts = [...container.querySelectorAll('.macro-line > span')].map((s) => s.textContent);
  expect(parts).toEqual(['300 kcal', 'P 15g', 'C 20g', 'F 5.6g']);
  expect(container.textContent).not.toContain('·');
});
