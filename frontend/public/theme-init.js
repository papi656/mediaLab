/*
 * Apply the stored theme before the first paint.
 *
 * This lives in `public/` and is loaded with `<script src>` rather than as an
 * inline snippet because the API ships a strict CSP (`script-src 'self'`) with no
 * 'unsafe-inline' and no nonce. next-themes' own init script is inline, so on a
 * built SPA the browser blocks it — this file is what actually prevents the
 * light-mode flash for dark-mode users. It reads the same key (`theme`) and sets
 * the same attribute (`.dark` on <html>) that `<ThemeProvider>` manages later.
 */
;(function () {
  try {
    var stored = localStorage.getItem('theme')
    var prefersDark = window.matchMedia('(prefers-color-scheme: dark)').matches
    var dark = stored === 'dark' || (stored !== 'light' && prefersDark)
    var root = document.documentElement
    root.classList.toggle('dark', dark)
    root.style.colorScheme = dark ? 'dark' : 'light'
  } catch {
    // Private mode with storage disabled: fall through to the CSS defaults.
  }
})()
