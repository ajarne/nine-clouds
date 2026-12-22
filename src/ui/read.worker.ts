import { QrReader } from './read-qr.ts';

/** Looks for codes beside the game, so that searching a picture never costs the flight a frame. */
const reader = new QrReader();
let canvas: OffscreenCanvas | null = null;
let ctx: OffscreenCanvasRenderingContext2D | null = null;

self.onmessage = (e: MessageEvent<ImageBitmap>): void => {
  const picture = e.data;
  const { width, height } = picture;
  if (!canvas || !ctx || canvas.width !== width || canvas.height !== height) {
    canvas = new OffscreenCanvas(width, height);
    ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  }
  ctx.drawImage(picture, 0, 0);
  picture.close();
  self.postMessage(reader.read(ctx.getImageData(0, 0, width, height).data, width, height));
};
