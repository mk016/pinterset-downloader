/**
 * Pinterest Bulk Saver — Filename Module
 * Handles filename sanitization and pattern-based generation.
 */

var FilenameUtil = (() => {
  // Characters not allowed in filenames on Windows/macOS/Linux
  const INVALID_CHARS = /[\/\\:*?"<>|#%&{}$!'@+`=\x00-\x1f]/g;
  const WHITESPACE_COLLAPSE = /\s+/g;
  const MAX_FILENAME_LENGTH = 200;

  /**
   * Remove invalid characters from a filename
   * @param {string} name - Raw filename
   * @returns {string} Sanitized filename
   */
  function sanitize(name) {
    if (!name || typeof name !== 'string') return 'untitled';
    
    let clean = name
      .replace(INVALID_CHARS, '_')
      .replace(WHITESPACE_COLLAPSE, ' ')
      .replace(/^\.+/, '')        // Remove leading dots
      .replace(/\.+$/, '')        // Remove trailing dots
      .replace(/_+/g, '_')        // Collapse multiple underscores
      .replace(/^_+|_+$/g, '')    // Trim underscores
      .trim();

    if (!clean) return 'untitled';

    // Truncate to max length (preserving extension later)
    if (clean.length > MAX_FILENAME_LENGTH) {
      clean = clean.substring(0, MAX_FILENAME_LENGTH);
    }

    return clean;
  }

  /**
   * Extract file extension from URL
   * @param {string} url - URL string
   * @returns {string} Extension (e.g., 'jpg', 'png', 'mp4')
   */
  function getExtensionFromUrl(url) {
    if (!url) return 'jpg';
    try {
      // Video CDN URLs — treat as mp4 regardless of path structure
      if (url.includes('v.pinimg.com') || url.includes('v1.pinimg.com')) return 'mp4';
      const pathname = new URL(url).pathname;
      const lastDot = pathname.lastIndexOf('.');
      if (lastDot !== -1) {
        const ext = pathname.substring(lastDot + 1).toLowerCase().split(/[?#]/)[0];
        const allowed = ['jpg', 'jpeg', 'png', 'gif', 'webp', 'svg', 'mp4', 'webm', 'mov'];
        return allowed.includes(ext) ? ext : 'jpg';
      }
      return 'jpg';
    } catch {
      return 'jpg';
    }
  }

  /**
   * Generate a filename based on a pattern
   * Supported tokens: {pinId}, {title}, {board}, {index}, {ext}, {quality}
   * @param {object} pin - Pin data object
   * @param {number} index - Download index
   * @param {string} pattern - Filename pattern (default: 'pinterest_{pinId}_{index}')
   * @returns {string} Generated filename with extension
   */
  function generate(pin, index, pattern = 'pinterest_{pinId}_{index}') {
    const ext = getExtensionFromUrl(pin.downloadUrl || pin.imageUrl || '');
    const pinId = pin.pinId || 'unknown';
    const title = pin.title ? sanitize(pin.title).substring(0, 50) : '';
    const board = pin.board ? sanitize(pin.board).substring(0, 30) : '';
    const quality = pin.quality || 'unknown';

    let filename = pattern
      .replace(/\{pinId\}/g, pinId)
      .replace(/\{title\}/g, title)
      .replace(/\{board\}/g, board)
      .replace(/\{index\}/g, String(index).padStart(3, '0'))
      .replace(/\{ext\}/g, ext)
      .replace(/\{quality\}/g, quality);

    // Clean up the result
    filename = sanitize(filename);

    // Ensure it has the right extension
    if (!filename.endsWith(`.${ext}`)) {
      filename = `${filename}.${ext}`;
    }

    return filename;
  }

  /**
   * Build the full relative path including subfolder
   * @param {string} folder - Subfolder name (e.g., 'Pinterest Downloads')
   * @param {string} filename - Sanitized filename
   * @returns {string} Relative path for chrome.downloads
   */
  function buildPath(folder, filename) {
    const cleanFolder = sanitize(folder || 'Pinterest Downloads');
    return `${cleanFolder}/${filename}`;
  }

  return { sanitize, getExtensionFromUrl, generate, buildPath };
})();

if (typeof globalThis !== 'undefined') {
  globalThis.PBSFilename = FilenameUtil;
}
