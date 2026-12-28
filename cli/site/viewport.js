// Only the development server injects this check. Sampling catches late asset
// loads and DOM changes even when the root's border box stays the same size.
(() => {
  let warned = false;
  setInterval(() => {
    const root = document.documentElement;
    const { clientWidth, clientHeight, scrollWidth, scrollHeight } = root;
    if (!clientWidth || !clientHeight) return;
    const overflow = scrollWidth > clientWidth + 1 || scrollHeight > clientHeight + 1;
    if (overflow && !warned) {
      console.warn(
        `[GameBudgie] VIEWPORT_OVERFLOW: viewport ${clientWidth} × ${clientHeight}, document ${scrollWidth} × ${scrollHeight}. Keep gameplay within #game.`,
      );
    }
    warned = overflow;
  }, 500);
})();
