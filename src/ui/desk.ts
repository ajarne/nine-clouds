import { qrSvg } from './qr.ts';
import type { Sighting } from './read-qr.ts';
import ReadWorker from './read.worker.ts?worker&inline';

/** The picture is looked at this often, in seconds. */
const EVERY = 0.12;
/** A code that stays in front of the camera counts once. */
const SAME_FOR = 6;
/** Longest side of the square that is searched, in pixels of the camera. */
const SIDE = 900;

export interface Slip {
  title: string;
  text: string;
  /** False: nothing has been handed in yet, only a word of advice. */
  done: boolean;
}

/**
 * Where the queue takes part. A code leads to the sky of the day on everybody's own phone, and next to
 * it a camera takes the flights back. The picture stays in this window and is never kept.
 */
export class Desk {
  private readonly root: HTMLElement;
  private readonly video: HTMLVideoElement;
  private readonly onCode: (text: string) => Slip | null;
  private worker: Worker | null = null;
  private stream: MediaStream | null = null;
  private device = '';
  private link = '';
  private wait = 0;
  private busy = 0;
  private slipFor = 0;
  private last = { text: '', at: -99 };
  private seen = 0;
  private time = 0;
  /** Off while somebody flies in this window. */
  looking = true;
  /** How much of the height of the window the strip takes, 0 to 1. */
  share = 0;
  /** For the crew: which camera runs, or why none does. */
  status = '';
  onStatus: () => void = () => {};

  constructor(root: HTMLElement, onCode: (text: string) => Slip | null) {
    this.root = root;
    this.onCode = onCode;
    root.classList.add('desk', 'off');
    root.innerHTML = `
      <div class="d-code"></div>
      <p class="d-ask"><b>Waiting? Fly along.</b>Scan this: the same sky, on your phone.</p>
      <div class="d-lens"><video muted playsinline></video><i></i></div>
      <p class="d-show"><b>Flown? Show it here.</b>Hold your code up to the camera. We fly it again, and you are on the board.<small>The picture stays here. Nobody is recorded.</small></p>
      <p class="d-slip off" role="status"><b></b><span></span></p>`;
    this.video = root.querySelector('video')!;
    addEventListener('resize', () => this.measure());
  }

  private measure(): void {
    this.share = this.stream ? this.root.offsetHeight / innerHeight : 0;
  }

  get on(): boolean {
    return !!this.stream;
  }

  /** What the code on the left leads to. */
  invite(link: string): void {
    if (link === this.link) return;
    this.link = link;
    this.root.querySelector('.d-code')!.innerHTML = link ? qrSvg(link) : '';
  }

  /** `device` is 'on' for any camera, the id of one, or empty for none. Asking again for the same one costs nothing. */
  use(device: string): void {
    if (device !== this.device) void this.start(device);
  }

  private async start(device: string): Promise<void> {
    this.device = device;
    this.stop();
    if (!device) {
      this.say('');
      return;
    }
    if (!navigator.mediaDevices?.getUserMedia || !('OffscreenCanvas' in window)) {
      this.say('This browser cannot use a camera here. Chrome and Edge can.');
      return;
    }
    this.say('Waiting for the camera. The browser may ask for permission.');
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: { width: { ideal: 1280 }, height: { ideal: 720 }, ...(device === 'on' ? {} : { deviceId: { exact: device } }) },
      });
      if (this.device !== device) {
        for (const t of stream.getTracks()) t.stop();
        return;
      }
      const track = stream.getVideoTracks()[0]!;
      /* Pulled out of the socket: try again until it is back. */
      track.addEventListener('ended', () => {
        this.stop();
        this.say('The camera is gone. Plug it in again.');
        this.retry(device);
      });
      this.stream = stream;
      this.video.srcObject = stream;
      await this.video.play().catch(() => {});
      this.worker = new ReadWorker();
      this.worker.onmessage = (e: MessageEvent<Sighting | null>) => this.hear(e.data);
      this.worker.onerror = () => (this.busy = 0);
      this.busy = 0;
      this.root.classList.remove('off');
      document.body.classList.add('has-desk');
      this.measure();
      this.say(track.label ? `Camera: ${track.label}` : 'The camera is on');
    } catch (e) {
      const why = (e as DOMException).name;
      if (why === 'NotAllowedError') this.say('The browser has blocked the camera. Allow it next to the address, then switch it on again.');
      else {
        this.say(why === 'NotFoundError' ? 'No camera found. Plug one in.' : 'The camera does not start. Does another program use it?');
        this.retry(device);
      }
    }
  }

  private retry(device: string): void {
    setTimeout(() => {
      if (this.device !== device || this.stream) return;
      void this.start(device);
    }, 4000);
  }

  private stop(): void {
    for (const t of this.stream?.getTracks() ?? []) t.stop();
    this.stream = null;
    this.video.srcObject = null;
    this.worker?.terminate();
    this.worker = null;
    this.root.classList.add('off');
    document.body.classList.remove('has-desk');
    this.measure();
  }

  private say(status: string): void {
    this.status = status;
    this.onStatus();
  }

  /** The next camera in the row, or an empty text if there is only one. */
  async other(): Promise<string> {
    const now = this.stream?.getVideoTracks()[0]?.getSettings().deviceId;
    const all = ((await navigator.mediaDevices?.enumerateDevices()) ?? []).filter((d) => d.kind === 'videoinput' && d.deviceId);
    return all.length < 2 ? '' : all[(all.findIndex((d) => d.deviceId === now) + 1) % all.length]!.deviceId;
  }

  /** Runs with the clock of the game. */
  tick(dt: number): void {
    this.time += dt;
    if (this.slipFor > 0 && (this.slipFor -= dt) <= 0) this.root.querySelector('.d-slip')!.classList.add('off');
    this.wait -= dt;
    if (this.busy > 0) this.busy -= dt;
    if (this.wait > 0 || this.busy > 0 || !this.looking || !this.worker || this.video.readyState < 2) return;
    this.wait = EVERY;
    this.busy = 2;
    void this.look();
  }

  /** Only what the visitor sees on the screen is searched: the square in the middle. */
  private async look(): Promise<void> {
    const { videoWidth: w, videoHeight: h } = this.video;
    const side = Math.min(w, h);
    if (!side) return void (this.busy = 0);
    try {
      const picture = await createImageBitmap(this.video, (w - side) / 2, (h - side) / 2, side, side, side > SIDE ? { resizeWidth: SIDE, resizeHeight: SIDE } : {});
      if (this.worker) this.worker.postMessage(picture, [picture]);
      else picture.close();
    } catch {
      this.busy = 0;
    }
  }

  private hear(s: Sighting | null): void {
    this.busy = 0;
    const lens = this.root.querySelector('.d-lens')!;
    lens.classList.toggle('seen', !!s);
    if (!s) {
      this.seen = 0;
      return;
    }
    if (s.text === null) {
      /* Seen again and again but not read: say what helps. */
      if (++this.seen > 7 && this.slipFor <= 0) this.show({ title: s.scale < 3 ? 'A little closer' : 'Hold it still', text: 'Turn the brightness up if it does not work.', done: false }, 2.5);
      return;
    }
    this.seen = 0;
    if (s.text === this.last.text && this.time - this.last.at < SAME_FOR) {
      this.last.at = this.time;
      return;
    }
    this.last = { text: s.text, at: this.time };
    const slip = this.onCode(s.text);
    if (slip) this.show(slip, slip.done ? 9 : 5);
  }

  private show(slip: Slip, seconds: number): void {
    const e = this.root.querySelector('.d-slip')!;
    e.querySelector('b')!.textContent = slip.title;
    e.querySelector('span')!.textContent = slip.text;
    e.classList.toggle('done', slip.done);
    e.classList.remove('off');
    this.slipFor = seconds;
  }
}
