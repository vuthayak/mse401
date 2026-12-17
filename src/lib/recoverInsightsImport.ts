// An old Pages tab can still point to a bundle removed by a newer deployment.
// Only retry once per app version in this tab, and only while still viewing reports.
export function recoverInsightsImport(error: unknown): never {
  const key = 'mse401.insights.retried';
  if (navigator.onLine && /^#\/insights(?:[/?]|$)/.test(location.hash)) {
    try {
      if (sessionStorage.getItem(key) !== import.meta.url) {
        sessionStorage.setItem(key, import.meta.url);
        location.reload();
      }
    } catch {
      // Storage may be blocked. Keep the existing manual reload option.
    }
  }
  throw error;
}
