/**
 * Pinterest Bulk Saver — Download Queue Module
 * Async queue with configurable concurrency, retry, progress tracking.
 */

var DownloadQueue = (() => {
  /**
   * Create a new download queue
   * @param {object} options
   * @param {number} options.concurrency - Max concurrent downloads (1-8)
   * @param {number} options.retryCount - Max retries per item (0-5)
   * @param {Function} options.onProgress - Progress callback
   * @param {Function} options.onItemComplete - Item complete callback
   * @param {Function} options.onItemFailed - Item failed callback
   * @param {Function} options.onQueueComplete - Queue done callback
   * @param {Function} options.downloadFn - Actual download function
   * @returns {object} Queue controller
   */
  function create(options = {}) {
    const concurrency = Math.min(8, Math.max(1, options.concurrency || 3));
    const maxRetries = Math.min(5, Math.max(0, options.retryCount || 2));
    const onProgress = options.onProgress || (() => {});
    const onItemComplete = options.onItemComplete || (() => {});
    const onItemFailed = options.onItemFailed || (() => {});
    const onQueueComplete = options.onQueueComplete || (() => {});
    const downloadFn = options.downloadFn;

    // Non-retryable HTTP status codes
    const NO_RETRY_CODES = [401, 403, 404, 410, 451];

    let items = [];
    let activeCount = 0;
    let cancelled = false;
    let paused = false;
    let startTime = 0;

    const stats = { total: 0, completed: 0, failed: 0, skipped: 0, pending: 0 };

    /**
     * Add items to the queue
     * @param {Array} pins - Pin data objects
     * @param {Set} existingIds - Set of already-downloaded pin IDs for dedup
     */
    function addItems(pins, existingIds = new Set()) {
      const seenInQueue = new Set(items.map(i => i.pin.pinId));

      for (const pin of pins) {
        if (existingIds.has(pin.pinId)) {
          items.push({ pin, status: 'skipped', reason: 'Duplicate — already downloaded', retries: 0 });
          stats.skipped++;
        } else if (seenInQueue.has(pin.pinId)) {
          // Skip duplicates within this batch
          continue;
        } else {
          items.push({ pin, status: 'pending', reason: '', retries: 0 });
          seenInQueue.add(pin.pinId);
        }
      }

      stats.total = items.length;
      stats.pending = items.filter(i => i.status === 'pending').length;
      emitProgress();
    }

    function emitProgress() {
      const elapsed = startTime ? (Date.now() - startTime) / 1000 : 0;
      const speed = elapsed > 0 ? stats.completed / elapsed : 0;
      const remaining = speed > 0 ? (stats.pending / speed) : 0;

      onProgress({
        ...stats,
        activeCount,
        elapsed: Math.round(elapsed),
        speed: Math.round(speed * 100) / 100,
        estimatedRemaining: Math.round(remaining),
        items: items.map(i => ({ pinId: i.pin.pinId, status: i.status, reason: i.reason }))
      });
    }

    async function processNext() {
      if (cancelled || paused) return;

      const nextIdx = items.findIndex(i => i.status === 'pending');
      if (nextIdx === -1) {
        if (activeCount === 0) {
          onQueueComplete({ ...stats });
        }
        return;
      }

      const item = items[nextIdx];
      item.status = 'downloading';
      activeCount++;
      stats.pending--;
      emitProgress();

      try {
        if (!downloadFn) throw new Error('No download function provided');
        await downloadFn(item.pin, nextIdx);
        item.status = 'completed';
        stats.completed++;
        onItemComplete(item.pin, nextIdx);
      } catch (err) {
        const statusCode = err.statusCode || 0;
        const canRetry = !NO_RETRY_CODES.includes(statusCode) && item.retries < maxRetries;

        if (canRetry) {
          item.retries++;
          item.status = 'pending';
          stats.pending++;
          // Exponential backoff: 1s, 3s, 9s...
          const delay = Math.pow(3, item.retries - 1) * 1000;
          setTimeout(() => processNext(), delay);
        } else {
          item.status = 'failed';
          item.reason = err.message || 'Unknown error';
          stats.failed++;
          onItemFailed(item.pin, item.reason, nextIdx);
        }
      }

      activeCount--;
      emitProgress();
      processNext();
    }

    /**
     * Start processing the queue
     */
    function start() {
      cancelled = false;
      paused = false;
      startTime = Date.now();
      const toStart = Math.min(concurrency, items.filter(i => i.status === 'pending').length);
      for (let i = 0; i < toStart; i++) {
        processNext();
      }
    }

    function cancel() {
      cancelled = true;
    }

    function pause() {
      paused = true;
    }

    function resume() {
      paused = false;
      const toStart = Math.min(concurrency - activeCount, items.filter(i => i.status === 'pending').length);
      for (let i = 0; i < toStart; i++) processNext();
    }

    /**
     * Retry all failed items
     */
    function retryFailed() {
      for (const item of items) {
        if (item.status === 'failed') {
          item.status = 'pending';
          item.reason = '';
          item.retries = 0;
          stats.failed--;
          stats.pending++;
        }
      }
      emitProgress();
      start();
    }

    function getItems() { return [...items]; }
    function getStats() { return { ...stats }; }
    function getFailedItems() { return items.filter(i => i.status === 'failed'); }

    return {
      addItems, start, cancel, pause, resume, retryFailed,
      getItems, getStats, getFailedItems
    };
  }

  return { create };
})();

if (typeof globalThis !== 'undefined') globalThis.PBSDownloadQueue = DownloadQueue;
