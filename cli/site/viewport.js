// Only the development server injects this check. Sampling catches late asset
// loads and DOM changes even when the root's border box stays the same size.
(() => {
  let warned = false;
  setInterval(() => {
    // The local shell hosts a same-origin game. Leave exported game HTML untouched.
    const frame = document.querySelector("#player")?.firstElementChild?.shadowRoot?.querySelector("iframe");
    const root = frame?.contentDocument?.documentElement;
    if (!root) return;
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
