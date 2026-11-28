// Runs before the body can paint and retains the first host update for the SDK.
export const themeBootstrapScript = `(() => {
  if (document.pioneerDesignThemeBootstrap) return;
  document.pioneerDesignThemeBootstrap = () => {};
  const root = document.documentElement;
  if (window.parent === window && typeof window.__pioneerAppBaseUrl !== 'string') {
    root.dataset.theme = matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
    return;
  }
  root.dataset.designThemePending = '';
  setTimeout(() => delete root.dataset.designThemePending, 3000);
  const latest = new Map();
  const pending = new Set(['pioneer.theme', 'pioneer.locale']);
  const capture = event => {
    if (window.parent === window) {
      if (event.source !== window || event.origin !== location.origin) return;
    } else if (event.source !== window.parent) return;
    const type = event.data?.type;
    if (pending.has(type)) {
      latest.set(type, { data: event.data, origin: event.origin, source: event.source });
    }
  };
  window.addEventListener('message', capture);
  document.pioneerDesignThemeBootstrap = (type, replay) => {
    pending.delete(type);
    const message = latest.get(type);
    latest.delete(type);
    if (!pending.size) {
      window.removeEventListener('message', capture);
      document.pioneerDesignThemeBootstrap = () => {};
    }
    if (replay && message) window.dispatchEvent(new MessageEvent('message', message));
  };
})();`

export const themeBootstrapStyle = `
  html[data-design-theme-pending] { background: var(--pioneer-background, transparent); }
  html[data-design-theme-pending] body { opacity: 0; pointer-events: none; }
`

export function finishHostBootstrap(type: 'pioneer.theme' | 'pioneer.locale', replay: boolean) {
  const page = document as Document & { pioneerDesignThemeBootstrap?: (type: string, replay: boolean) => void }
  page.pioneerDesignThemeBootstrap?.(type, replay)
}
