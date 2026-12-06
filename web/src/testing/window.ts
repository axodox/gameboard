/**
 * Makes jsdom's window a browser window of `width` × `height` (device independent px) at a page zoom of `zoom` on a
 * display at `display` scale, the way Chromium reports it: the page gets the window divided by the zoom in CSS px
 * (`innerWidth`, `innerHeight`), the outer size stays the window's own, and `devicePixelRatio` is the display scale
 * times the zoom. Fires `resize`, as a browser does.
 */
export function setWindow(width: number, height: number, zoom = 1, display = 1): void {
  const values = {
    innerWidth: Math.round(width / zoom),
    innerHeight: Math.round(height / zoom),
    outerWidth: width,
    outerHeight: height,
    devicePixelRatio: display * zoom,
  };
  for (const [name, value] of Object.entries(values)) {
    Object.defineProperty(window, name, { configurable: true, value });
  }
  window.dispatchEvent(new Event('resize'));
}
