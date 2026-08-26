/**
 * Storage Layer
 * Handles persisting and retrieving auth tokens and user data using chrome.storage.local
 */

const STORAGE_KEYS = {
  TOKEN: 'authToken',
  USER: 'authUser',
};

/**
 * Get stored JWT token
 * @returns {Promise<string|null>} JWT token or null if not found
 */
export async function getToken() {
  return new Promise((resolve) => {
    chrome.storage.local.get([STORAGE_KEYS.TOKEN], (result) => {
      resolve(result[STORAGE_KEYS.TOKEN] || null);
    });
  });
}

/**
 * Store JWT token
 * @param {string} token - JWT token to store
 * @returns {Promise<void>}
 */
export async function setToken(token) {
  return new Promise((resolve) => {
    chrome.storage.local.set({ [STORAGE_KEYS.TOKEN]: token }, resolve);
  });
}

/**
 * Clear stored JWT token
 * @returns {Promise<void>}
 */
export async function clearToken() {
  return new Promise((resolve) => {
    chrome.storage.local.remove([STORAGE_KEYS.TOKEN], resolve);
  });
}

/**
 * Get stored user data
 * @returns {Promise<Object|null>} User object or null if not found
 */
export async function getUser() {
  return new Promise((resolve) => {
    chrome.storage.local.get([STORAGE_KEYS.USER], (result) => {
      resolve(result[STORAGE_KEYS.USER] || null);
    });
  });
}

/**
 * Store user data
 * @param {Object} user - User object to store
 * @returns {Promise<void>}
 */
export async function setUser(user) {
  return new Promise((resolve) => {
    chrome.storage.local.set({ [STORAGE_KEYS.USER]: user }, resolve);
  });
}

/**
 * Clear stored user data
 * @returns {Promise<void>}
 */
export async function clearUser() {
  return new Promise((resolve) => {
    chrome.storage.local.remove([STORAGE_KEYS.USER], resolve);
  });
}
