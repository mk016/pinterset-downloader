/**
 * Pinterest Bulk Saver — Downloader Module
 * Two strategies: chrome.downloads API and File System Access API.
 */

var Downloader = (() => {
  /**
   * Download a file using chrome.downloads API
   * @param {string} url - File URL to download
   * @param {string} relativePath - Path relative to Downloads folder
   * @param {object} opts - Options {conflictAction}
   * @returns {Promise<number>} Download ID
   */
  function downloadViaChrome(url, relativePath, opts = {}) {
    return new Promise((resolve, reject) => {
      if (!url) return reject(new Error('No URL provided'));

      chrome.downloads.download({
        url: url,
        filename: relativePath,
        conflictAction: opts.conflictAction || 'uniquify',
        saveAs: false
      }, (downloadId) => {
        if (chrome.runtime.lastError) {
          reject(new Error(chrome.runtime.lastError.message));
        } else if (downloadId === undefined) {
          reject(new Error('Download failed to start'));
        } else {
          resolve(downloadId);
        }
      });
    });
  }

  /**
   * Download a file using File System Access API
   * Must be called from a context with DOM (side panel, dashboard)
   * @param {string} url - File URL
   * @param {string} filename - Filename to save as
   * @param {FileSystemDirectoryHandle} dirHandle - Directory handle
   * @returns {Promise<void>}
   */
  async function downloadViaFileSystem(url, filename, dirHandle) {
    if (!dirHandle) throw new Error('No directory selected');
    if (!url) throw new Error('No URL provided');

    const response = await fetch(url, { mode: 'cors', credentials: 'omit' });
    if (!response.ok) {
      const err = new Error(`HTTP ${response.status}: ${response.statusText}`);
      err.statusCode = response.status;
      throw err;
    }

    const blob = await response.blob();
    const fileHandle = await dirHandle.getFileHandle(filename, { create: true });
    const writable = await fileHandle.createWritable();
    await writable.write(blob);
    await writable.close();
  }

  /**
   * Check if File System Access API is available
   * @returns {boolean}
   */
  function isFileSystemAvailable() {
    return typeof window !== 'undefined' && 'showDirectoryPicker' in window;
  }

  /**
   * Prompt user to pick a directory (must be called from user gesture)
   * @returns {Promise<FileSystemDirectoryHandle|null>}
   */
  async function pickDirectory() {
    if (!isFileSystemAvailable()) return null;
    try {
      return await window.showDirectoryPicker({ mode: 'readwrite' });
    } catch (err) {
      if (err.name === 'AbortError') return null;
      throw err;
    }
  }

  /**
   * Verify we still have write permission to a directory handle
   * @param {FileSystemDirectoryHandle} dirHandle
   * @returns {Promise<boolean>}
   */
  async function verifyPermission(dirHandle) {
    if (!dirHandle) return false;
    try {
      const opts = { mode: 'readwrite' };
      if ((await dirHandle.queryPermission(opts)) === 'granted') return true;
      if ((await dirHandle.requestPermission(opts)) === 'granted') return true;
      return false;
    } catch {
      return false;
    }
  }

  return {
    downloadViaChrome, downloadViaFileSystem,
    isFileSystemAvailable, pickDirectory, verifyPermission
  };
})();

if (typeof globalThis !== 'undefined') globalThis.PBSDownloader = Downloader;
