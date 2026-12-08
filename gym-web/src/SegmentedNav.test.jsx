import { fireEvent, render, screen } from '@testing-library/react';
import { expect, test, vi } from 'vitest';
import SegmentedNav from './SegmentedNav';

const items = [
  { value: 'home', label: 'Dashboard' },
  { value: 'calories', label: 'Calories' },
];
function bar(props) {
  const onChange = vi.fn();
  render(<SegmentedNav label="Main" items={items} value="home" onChange={onChange} {...props} />);
  return { onChange, tab: screen.getByRole('button', { name: 'Calories' }) };
}

test('a tab opens on the press, and the click that follows does not open it again', () => {
  const { onChange, tab } = bar();
  fireEvent.pointerDown(tab, { button: 0 });
  expect(onChange.mock.calls).toEqual([['calories']]);
  fireEvent.click(tab);
  expect(onChange).toHaveBeenCalledTimes(1);
});

test('a click with no press (the keyboard, a screen reader) still opens it, each time', () => {
  const { onChange, tab } = bar();
  fireEvent.click(tab);
  fireEvent.click(tab);
  expect(onChange).toHaveBeenCalledTimes(2);
});

test('a right-button press opens nothing, and a press the browser cancels leaves clicks working', () => {
  const { onChange, tab } = bar();
  fireEvent.pointerDown(tab, { button: 2 });
  expect(onChange).not.toHaveBeenCalled();
  fireEvent.pointerDown(tab, { button: 0 });
  fireEvent.pointerCancel(tab);
  fireEvent.click(tab);
  expect(onChange).toHaveBeenCalledTimes(2);
});

test('a mouse over a tab tells onHover; a finger does not', () => {
  const onHover = vi.fn();
  const { tab } = bar({ onHover });
  fireEvent.pointerEnter(tab, { pointerType: 'touch' });
  fireEvent.pointerEnter(tab, { pointerType: 'mouse' });
  expect(onHover.mock.calls).toEqual([['calories']]);
});
