// Cache only the public application shell. Financial rows and Auth responses
// remain in the application's existing storage / Supabase, never HTTP caches.
let registrationPromise;

export function registerOfflineShell() {
  if (!('serviceWorker' in navigator)) return Promise.resolve(null);
  if (registrationPromise) return registrationPromise;
  const firstControlledSession = !navigator.serviceWorker.controller;
  registrationPromise = navigator.serviceWorker.register(
    new URL('./sw.js', document.baseURI), { scope: './', updateViaCache: 'none' },
  ).then(async (registration) => {
    const prime = () => {
      const worker = navigator.serviceWorker.controller || registration.active;
      if (!worker) return Promise.resolve(null);
      const urls = performance.getEntriesByType('resource')
        .filter((entry) => ['script', 'link', 'css', 'img'].includes(entry.initiatorType))
        .map((entry) => ({ url: entry.name, initiatorType: entry.initiatorType }));
      return new Promise((resolve) => {
        const channel = new MessageChannel();
        const timeout = setTimeout(() => {
          channel.port1.close();
          resolve(null);
        }, 5000);
        channel.port1.onmessage = ({ data }) => {
          clearTimeout(timeout);
          channel.port1.close();
          resolve(data);
        };
        worker.postMessage({ type: 'CACHE_PUBLIC_ASSETS', urls }, [channel.port2]);
      });
    };
    let primeScheduled = false;
    const schedulePrime = () => {
      if (primeScheduled) return;
      primeScheduled = true;
      const run = () => { void prime(); };
      if (typeof window.requestIdleCallback === 'function') {
        window.requestIdleCallback(run, { timeout: 1500 });
      } else {
        window.setTimeout(run, 900);
      }
    };
    navigator.serviceWorker.addEventListener('controllerchange', schedulePrime, { once: true });
    await navigator.serviceWorker.ready;
    if (firstControlledSession && navigator.serviceWorker.controller) schedulePrime();
    return registration;
  }).catch((error) => {
    console.warn('Offline shell could not be prepared:', error.message);
    registrationPromise = null;
    return null;
  });
  return registrationPromise;
}
