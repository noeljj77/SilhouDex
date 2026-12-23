import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MAX_CACHED, processArtwork } from './processArtwork.ts';

const WIDTH = 40;
const HEIGHT = 30;
/** The visible part of the made-up picture. */
const BOX = { x: 10, y: 5, width: 20, height: 10 };

let loads: string[];
let broken: Set<string>;
let blobs: number;

/** jsdom cannot load or draw pictures, so both are stood in for. */
class FakeImage {
  naturalWidth = WIDTH;
  naturalHeight = HEIGHT;
  crossOrigin = '';
  onload = () => {};
  onerror = () => {};
  set src(url: string) {
    loads.push(url);
    queueMicrotask(() => (broken.has(url) ? this.onerror() : this.onload()));
  }
}

function fakeContext(this: HTMLCanvasElement) {
  const full = this.width === WIDTH && this.height === HEIGHT;
  return {
    drawImage: vi.fn(),
    fillRect: vi.fn(),
    getImageData(_x: number, _y: number, width: number, height: number) {
      const data = new Uint8ClampedArray(width * height * 4);
      for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
          const inside =
            x >= BOX.x && x < BOX.x + BOX.width && y >= BOX.y && y < BOX.y + BOX.height;
          data[(y * width + x) * 4 + 3] = !full || inside ? 255 : 0;
        }
      }
      return { data, width, height };
    },
  };
}

beforeEach(() => {
  loads = [];
  broken = new Set();
  blobs = 0;
  vi.stubGlobal('Image', FakeImage);
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(fakeContext as never);
  vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation((done) => done(new Blob()));
  URL.createObjectURL = vi.fn(() => `blob:${++blobs}`);
  URL.revokeObjectURL = vi.fn();
});
afterEach(() => vi.unstubAllGlobals());

describe('processArtwork', () => {
  it('crops both copies to the visible shape', async () => {
    const art = await processArtwork('crop.png');
    expect(art).toMatchObject({ width: 20, height: 10, alphaWidth: 20, alphaHeight: 10 });
    expect([art.silhouette.width, art.silhouette.height]).toEqual([20, 10]);
    expect(art.alpha).toHaveLength(200);
    expect(art.colorUrl).toMatch(/^blob:/);
  });

  it('loads the same picture only once', async () => {
    const [a, b] = await Promise.all([processArtwork('same.png'), processArtwork('same.png')]);
    expect(a).toBe(b);
    expect(loads).toEqual(['same.png']);
  });

  it('fails when the picture cannot be loaded, and can be tried again', async () => {
    broken.add('retry.png');
    await expect(processArtwork('retry.png')).rejects.toThrow('Could not load');
    broken.clear();
    await expect(processArtwork('retry.png')).resolves.toBeTruthy();
  });

  it('lets go of the pictures used longest ago', async () => {
    const first = await processArtwork('p0.png');
    const second = await processArtwork('p1.png');
    for (let i = 2; i < MAX_CACHED; i++) await processArtwork(`p${i}.png`);
    await processArtwork('p0.png'); // used again, so the second is now the oldest
    vi.mocked(URL.revokeObjectURL).mockClear();
    await processArtwork('one-more.png');
    await Promise.resolve();
    expect(URL.revokeObjectURL).toHaveBeenCalledExactlyOnceWith(second.colorUrl);
    expect(await processArtwork('p0.png')).toBe(first);
  });
});
