import { act, render } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import useModal, { focusOnOpen } from './useModal';

afterEach(() => vi.unstubAllGlobals());

function Sheet() {
  return <dialog ref={useModal()} />;
}

function Form() {
  return (
    <dialog ref={useModal()}>
      <input aria-label="Food" />
    </dialog>
  );
}

test('on a touch screen the sheet takes focus, not its first box, so no keyboard jumps up', () => {
  vi.stubGlobal('matchMedia', (q) => ({ matches: q === '(pointer: coarse)' }));
  const { container } = render(<Form />);
  expect(container.querySelector('dialog').autofocus).toBe(true);
});

test('with a mouse the first box still takes focus', () => {
  vi.stubGlobal('matchMedia', () => ({ matches: false }));
  const { container } = render(<Form />);
  expect(container.querySelector('dialog').autofocus).toBe(false);
});

test('with an iPhone keyboard up, a sheet stands on it, as tall as the space left', () => {
  const vv = new EventTarget();
  Object.assign(vv, { height: innerHeight, offsetTop: 0 });
  vi.stubGlobal('visualViewport', vv);
  const { container } = render(<Sheet />);
  const dialog = container.querySelector('dialog');
  // The keyboard covers 300px, and the screen is panned 100px up to the box being typed in
  act(() => {
    Object.assign(vv, { height: innerHeight - 300, offsetTop: 100 });
    vv.dispatchEvent(new Event('resize'));
  });
  expect(dialog.style.getPropertyValue('--keyboard')).toBe('200px');
  expect(dialog.style.getPropertyValue('--visible')).toBe(`${innerHeight - 300}px`);
  act(() => {
    Object.assign(vv, { height: innerHeight, offsetTop: 0 });
    vv.dispatchEvent(new Event('resize'));
  });
  expect(dialog.style.getPropertyValue('--keyboard')).toBe('');
});

test('focusOnOpen puts the cursor in the box without scrolling, then shows it once the sheet has risen', () => {
  const dialog = document.createElement('dialog');
  dialog.open = true;
  const box = document.createElement('input');
  dialog.append(box);
  document.body.append(dialog);
  const focus = vi.spyOn(box, 'focus');
  box.scrollIntoView = vi.fn();
  dialog.scrollTop = 200;

  const stop = focusOnOpen(dialog, box);
  expect(focus).toHaveBeenCalledWith({ preventScroll: true });
  expect(document.activeElement).toBe(box);
  dialog.dispatchEvent(new Event('animationend'));
  expect(dialog.scrollTop).toBe(0);
  expect(box.scrollIntoView).toHaveBeenCalledWith({ block: 'nearest' });

  stop();
  dialog.remove();
  expect(focusOnOpen(dialog, null)).toBeUndefined();
});
