import { writeFileSync } from 'node:fs';
import type { BrowserContext } from 'playwright-core';

/**
 * Films a phone the way a webcam at a booth would see it: somebody lifts it, holds it not quite still and
 * not quite straight, and takes it down again. Without a picture nobody is there.
 * The result is a file of JPEG pictures that Chrome can use as a camera.
 */
export async function holdUp(ctx: BrowserContext, screen: Buffer | null, file: string, frames = screen ? 36 : 2): Promise<Buffer[]> {
  const page = await ctx.newPage();
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.setContent(`<style>
    body { margin: 0; overflow: hidden; perspective: 1100px; background: radial-gradient(circle at 72% 18%, #9a8b80, #45414d 58%, #26252f); }
    #hand { position: absolute; left: 50%; top: 50%; }
    #phone { width: 310px; margin: -330px 0 0 -155px; border: 11px solid #0b0b10; border-radius: 36px; overflow: hidden; background: #000; box-shadow: 0 0 0 2px #4a4a55, 0 40px 60px #0008; }
    #phone img { display: block; width: 100%; }
  </style><div id="hand">${screen ? `<div id="phone"><img src="data:image/jpeg;base64,${screen.toString('base64')}"></div>` : ''}</div>`);
  await page.waitForFunction('[...document.images].every(i => i.complete)');
  const out: Buffer[] = [];
  for (let i = 0; i < frames; i++) {
    const t = i / frames;
    const away = t < 0.16 ? 1 - t / 0.16 : t > 0.88 ? (t - 0.88) / 0.12 : 0;
    const [x, y] = [Math.sin(i * 0.33) * 14, away * away * 900 + 62 + Math.sin(i * 0.5) * 8];
    const [a, b, c] = [8 + Math.sin(i * 0.25) * 3, -13 + Math.sin(i * 0.42) * 4, 4 + Math.sin(i * 0.2) * 2];
    await page.evaluate(`document.getElementById('hand').style.transform = 'translate(${x}px, ${y}px) rotateX(${a}deg) rotateY(${b}deg) rotateZ(${c}deg)'`);
    out.push(await page.screenshot({ type: 'jpeg', quality: 84 }));
  }
  await page.close();
  writeFileSync(file, Buffer.concat(out));
  return out;
}
