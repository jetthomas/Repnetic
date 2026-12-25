import { act, render, waitFor } from '@testing-library/react';
import { useEffect } from 'react';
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

// A page behind the sheets, which changes page on Back as App does
function Page({ onPage }) {
  useEffect(() => {
    const back = () => onPage();
    window.addEventListener('popstate', back);
    return () => window.removeEventListener('popstate', back);
  }, [onPage]);
  return null;
}

function Closable({ name, onClose, children }) {
  return (
    <dialog ref={useModal()} aria-label={name} onCancel={onClose}>
      {children}
    </dialog>
  );
}

test('Back closes the sheet on top, as Escape does, and the page under it stays', async () => {
  window.history.replaceState({ page: 'calories' }, '');
  window.history.pushState({ page: 'calories' }, '');
  const onPage = vi.fn();
  const closeSheet = vi.fn();
  const closeConfirm = vi.fn();
  // The confirm opens over the sheet, later, as a tap on Delete opens it
  const page = (confirming) => (
    <>
      <Page onPage={onPage} />
      <Closable name="Add food" onClose={closeSheet} />
      {confirming && <Closable name="Delete?" onClose={closeConfirm} />}
    </>
  );
  const { rerender } = render(page(false));
  rerender(page(true));
  const entries = window.history.length;
  act(() => window.history.back());
  await waitFor(() => expect(closeConfirm, 'the newest sheet').toHaveBeenCalledOnce());
  expect(closeSheet).not.toHaveBeenCalled();
  expect(onPage, 'no change of page').not.toHaveBeenCalled();
  expect(window.history.length, 'back in its place in history').toBe(entries);
  expect(window.history.state).toEqual({ page: 'calories' });
});

// The fake browser has no popovers or animations: this one's sheet leaves until `land` is called
function leaving(animations) {
  HTMLElement.prototype.showPopover = vi.fn();
  Element.prototype.getAnimations = () => animations;
}
afterEach(() => {
  delete HTMLElement.prototype.showPopover;
  delete Element.prototype.getAnimations;
});

test('a closed sheet slides away with what was in it, untouchable, then is gone', async () => {
  let land;
  leaving([{ finished: new Promise((done) => (land = done)) }]);
  const page = (open) => <main>{open && <Form />}</main>;
  const { container, rerender } = render(page(true));
  container.querySelector('input').value = 'Oats';
  rerender(page(false));
  await act(async () => {});
  const layer = container.querySelector('main > .leaving');
  expect(layer.showPopover).toHaveBeenCalledOnce();
  expect(layer.inert).toBe(true);
  expect(layer.querySelector('dialog').open, 'open, or a browser hides it').toBe(true);
  expect(layer.querySelector('input').value).toBe('Oats');
  land();
  await waitFor(() => expect(container.querySelector('.leaving')).toBeNull());
});

test('a sheet swiped away, or closed with reduced motion, has no second exit', async () => {
  leaving([]);
  const { container, rerender } = render(
    <main>
      <Form />
    </main>,
  );
  rerender(<main />);
  await act(async () => {});
  expect(container.querySelector('.leaving'), 'no animation to wait for').toBeNull();

  rerender(
    <main>
      <Form />
    </main>,
  );
  leaving([{ finished: new Promise(() => {}) }]);
  container.querySelector('dialog').style.translate = '0 800px';
  rerender(<main />);
  await act(async () => {});
  expect(container.querySelector('.leaving'), 'already off the screen').toBeNull();
});
