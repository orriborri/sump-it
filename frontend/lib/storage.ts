// Browser storage that may be missing, blocked or full. Preferences kept here
// are conveniences, so a failure means "not remembered", never an error.

/** Read a stored value; `null` when there is none or storage is unavailable. */
export function readStored(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

/** Store a value if the browser allows it. */
export function writeStored(key: string, value: string): void {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    // Not remembered; the page keeps working with what it has in memory.
  }
}
