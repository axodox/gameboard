/**
 * Runs before every test file. jsdom has no layout, so it has no `ResizeObserver` either: a list watched for its
 * size gets one which never reports (sizes are 0 anyway). Tests which need the reports stub their own.
 */
class NoResizeObserver implements ResizeObserver {
  observe(): void {}
  unobserve(): void {}
  disconnect(): void {}
}

globalThis.ResizeObserver ??= NoResizeObserver;
