// A pop-up slides away on a phone, and fades on a wider screen, as it closes (index.css, .leaving).
// React takes it off the page at once, so its contents leave in a copy of its box. The copy is inert:
// the page under it answers a tap straight away. Call this while the pop-up is still on the page
export default function leave(dialog) {
  // Swiped away, it's already out of sight (sheetSwipe.js). An older browser has no popovers
  if (!dialog.open || dialog.style.translate || !dialog.showPopover) return;
  const { left, top, width, height } = dialog.getBoundingClientRect();
  const parent = dialog.parentNode;
  // Off the page, everything in it goes back to its top
  const scrolled = [...dialog.querySelectorAll('*')]
    .filter((el) => el.scrollTop)
    .map((el) => [el, el.scrollTop]);
  const { scrollTop } = dialog;
  queueMicrotask(() => {
    // Still there: React's double run in development, not a close
    if (dialog.isConnected) return;
    const box = dialog.cloneNode(false);
    box.open = true; // useModal.js has closed the real one, which gives the focus back
    box.append(...dialog.childNodes);
    Object.assign(box.style, {
      position: 'fixed',
      inset: 'auto',
      left: `${left}px`,
      top: `${top}px`,
      width: `${width}px`,
      height: `${height}px`,
      maxWidth: 'none',
      maxHeight: 'none',
      margin: 0,
    });
    const layer = document.createElement('div');
    layer.className = 'leaving';
    layer.popover = 'manual';
    layer.inert = true;
    layer.append(box);
    // Beside where it was, for the text size and colour it had there, unless that went too
    (parent.isConnected ? parent : document.body).append(layer);
    layer.showPopover();
    box.scrollTop = scrollTop;
    for (const [el, at] of scrolled) el.scrollTop = at;
    // With reduced motion there's no animation to wait for, so it goes before it's ever drawn
    Promise.allSettled(box.getAnimations().map((a) => a.finished)).then(() => layer.remove());
  });
}
