/**
 * jsdom does not decode images nor draw on canvases: these stubs stand in for the browser's photo APIs while a
 * test runs (`stubPhotoApis` in `beforeEach`, `restore` in `afterEach`).
 */
export interface PhotoApis {
  /** The size the next decoded images have. */
  size: { width: number; height: number };
  /** Decoding fails (a file which is not an image). */
  failDecode: boolean;
  readonly created: string[];
  readonly revoked: string[];
  readonly drawn: unknown[][];
  restore(): void;
}

export function stubPhotoApis(): PhotoApis {
  const apis: PhotoApis = {
    size: { width: 800, height: 600 },
    failDecode: false,
    created: [],
    revoked: [],
    drawn: [],
    restore: () => {
      vi.restoreAllMocks();
      URL.createObjectURL = createObjectURL;
      URL.revokeObjectURL = revokeObjectURL;
      delete (HTMLImageElement.prototype as Partial<HTMLImageElement>).decode;
    },
  };
  const { createObjectURL, revokeObjectURL } = URL;
  URL.createObjectURL = () => {
    const url = `blob:photo-${apis.created.length + 1}`;
    apis.created.push(url);
    return url;
  };
  URL.revokeObjectURL = (url: string) => apis.revoked.push(url);
  HTMLImageElement.prototype.decode = () =>
    apis.failDecode ? Promise.reject(new Error('not an image')) : Promise.resolve();
  vi.spyOn(HTMLImageElement.prototype, 'naturalWidth', 'get').mockImplementation(() => apis.size.width);
  vi.spyOn(HTMLImageElement.prototype, 'naturalHeight', 'get').mockImplementation(() => apis.size.height);
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(
    () => ({ drawImage: (...args: unknown[]) => apis.drawn.push(args) }) as unknown as CanvasRenderingContext2D,
  );
  vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockImplementation(
    (type?: string, quality?: unknown) => `data:${type};q=${String(quality)}`,
  );
  return apis;
}
