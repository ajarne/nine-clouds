/** Keep the same comparison on the booth's two screens. The first number is always the player's. */
export class Race {
  private readonly name: HTMLElement;
  private readonly delta: HTMLElement;
  private readonly root: HTMLElement;
  private previous: number | null = null;

  constructor(root: HTMLElement) {
    this.root = root;
    this.name = document.createElement('span');
    this.delta = document.createElement('strong');
    root.append(this.name, this.delta);
    this.reset('');
  }

  reset(name: string): void {
    this.root.hidden = !name;
    this.name.textContent = name ? `vs ${name}` : '';
    this.previous = null;
    this.show(0);
  }

  show(gap: number): void {
    if (this.previous === gap) return;
    this.previous = gap;
    this.delta.textContent = gap === 0 ? 'Level' : `${Math.abs(gap).toLocaleString('en-US')} ${gap > 0 ? 'ahead' : 'behind'}`;
    this.root.classList.toggle('ahead', gap > 0);
  }
}
