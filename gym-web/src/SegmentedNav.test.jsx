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
  fireEvent.click(tab, { detail: 1 }); // a tap's click counts 1; only the keyboard's counts 0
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

test("a press let go off its tab (so no click) doesn't swallow the keyboard's next Enter on it", () => {
  const { onChange, tab } = bar();
  fireEvent.pointerDown(tab, { button: 0 }); // dragged off: the browser sends no click
  fireEvent.click(tab, { detail: 0 }); // later, Enter on the same tab
  expect(onChange).toHaveBeenCalledTimes(2);
});

test("a press let go off one tab doesn't swallow a screen reader's click on another", () => {
  const { onChange, tab } = bar();
  fireEvent.pointerDown(tab, { button: 0 }); // Calories, dragged off: no click
  fireEvent.click(screen.getByRole('button', { name: 'Dashboard' }), { detail: 1 });
  expect(onChange.mock.calls).toEqual([['calories'], ['home']]);
});

test("the pill knows which way it's going, so its front end can lead (index.css)", () => {
  // jsdom lays nothing out: each tab sits 104px after the one before, 100px wide
  vi.spyOn(window, 'getComputedStyle').mockReturnValue({ width: '100px' });
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function () {
    return { left: this.textContent === 'Calories' ? 104 : 0, width: 100 };
  });
  const props = { label: 'Main', items, onChange: () => {} };
  const { container, rerender } = render(<SegmentedNav {...props} value="home" />);
  const pill = container.querySelector('.seg-nav-pill');
  rerender(<SegmentedNav {...props} value="calories" />);
  expect(pill.dataset.dir).toBe('right');
  expect(pill.style.left).toBe('104px');
  rerender(<SegmentedNav {...props} value="home" />);
  expect(pill.dataset.dir).toBe('left');
  expect(pill.style.left).toBe('0px');
});
