// Plays the confirm pulse on a button whose save went through: a ring in the button's own colour
// spreads out and fades (.pulse in index.css, which skips it for reduced motion). Removing the class
// and reading a size first restarts it, so a second tap pulses again
export default function pulse(button) {
  if (!button) return;
  button.classList.remove('pulse');
  void button.offsetWidth;
  button.classList.add('pulse');
}
