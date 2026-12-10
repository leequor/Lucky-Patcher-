const preferenceKey = "hope-remember-session";

export function rememberSession(remember) {
  window.localStorage.setItem(preferenceKey, remember ? "yes" : "no");
}

// Session-only sign-in survives reloads, while closing the browser ends its storage.
export const authStorage = {
  getItem(key) {
    return window.sessionStorage.getItem(key) ?? window.localStorage.getItem(key);
  },
  setItem(key, value) {
    const persistent = window.localStorage.getItem(preferenceKey) !== "no";
    const target = persistent ? window.localStorage : window.sessionStorage;
    const other = persistent ? window.sessionStorage : window.localStorage;
    target.setItem(key, value);
    other.removeItem(key);
  },
  removeItem(key) {
    window.localStorage.removeItem(key);
    window.sessionStorage.removeItem(key);
  },
};
