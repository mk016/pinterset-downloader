/**
 * Pinterest Bulk Saver — Logger Module
 * Conditional logging that only outputs in dev mode.
 * Dev mode is toggled via chrome.storage.local key 'devMode'.
 */

var Logger = (() => {
  let _devMode = false;

  // Try to load dev mode setting on init
  if (typeof chrome !== 'undefined' && chrome.storage?.local) {
    chrome.storage.local.get('devMode', (result) => {
      _devMode = result.devMode === true;
    });
  }

  /**
   * Enable or disable dev mode
   * @param {boolean} enabled
   */
  function setDevMode(enabled) {
    _devMode = enabled;
    if (typeof chrome !== 'undefined' && chrome.storage?.local) {
      chrome.storage.local.set({ devMode: enabled });
    }
  }

  /**
   * Check if dev mode is active
   * @returns {boolean}
   */
  function isDevMode() {
    return _devMode;
  }

  /**
   * Log info messages (only in dev mode)
   * @param  {...any} args
   */
  function info(...args) {
    if (_devMode) {
      console.log('[PBS:INFO]', ...args);
    }
  }

  /**
   * Log warning messages (only in dev mode)
   * @param  {...any} args
   */
  function warn(...args) {
    if (_devMode) {
      console.warn('[PBS:WARN]', ...args);
    }
  }

  /**
   * Log error messages (always — errors are important)
   * @param  {...any} args
   */
  function error(...args) {
    console.error('[PBS:ERROR]', ...args);
  }

  /**
   * Log debug messages (only in dev mode)
   * @param  {...any} args
   */
  function debug(...args) {
    if (_devMode) {
      console.debug('[PBS:DEBUG]', ...args);
    }
  }

  return { setDevMode, isDevMode, info, warn, error, debug };
})();

// Export for module contexts, safe for non-module contexts
if (typeof globalThis !== 'undefined') {
  globalThis.PBSLogger = Logger;
}
