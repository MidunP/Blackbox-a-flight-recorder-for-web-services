const ADMIN_KEY_STORAGE_KEY = 'blackbox_admin_key';

/**
 * Reads the admin key stored for the current browser session.
 * @returns {string}
 */
export function getStoredAdminKey() {
  try {
    return window.sessionStorage.getItem(ADMIN_KEY_STORAGE_KEY) ?? '';
  } catch {
    return '';
  }
}

/**
 * Saves the admin key into sessionStorage only (never localStorage).
 * @param {string} key
 */
export function setStoredAdminKey(key) {
  try {
    if (key) {
      window.sessionStorage.setItem(ADMIN_KEY_STORAGE_KEY, key);
    } else {
      window.sessionStorage.removeItem(ADMIN_KEY_STORAGE_KEY);
    }
  } catch {
    // Ignore storage unavailability in restricted contexts.
  }
}

/**
 * Clears the admin key from sessionStorage.
 */
export function clearStoredAdminKey() {
  try {
    window.sessionStorage.removeItem(ADMIN_KEY_STORAGE_KEY);
  } catch {
    // Ignore storage unavailability.
  }
}
