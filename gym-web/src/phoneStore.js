// This phone's storage, for what a screen must open without: a damaged copy reads as none (null), and
// `keep` says false when the phone is full. Neither throws, which would leave the crash screen
export function readKept(key) {
  try {
    return JSON.parse(localStorage.getItem(key));
  } catch {
    return null;
  }
}

export function keep(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}
