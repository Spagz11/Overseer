/** DOM overlay: top bar, inspect panel, loading screen. Kept separate from the Pixi scene. */

export interface InspectInfo {
  title: string;
  rows: [string, string][];
}

export class Hud {
  private inspectEl: HTMLDivElement;
  private seedEl: HTMLSpanElement;

  constructor(root: HTMLElement, opts: { onNewLand(): void; onRecentre(): void }) {
    root.innerHTML = `
      <div class="hud-top">
        <div class="brand">OVERSEER</div>
        <div class="hud-top-right">
          <button class="btn" data-act="centre" aria-label="Return to settlement">⌖</button>
          <button class="btn" data-act="newland">New land</button>
          <a class="btn" href="./3d.html">3D</a>
        </div>
      </div>
      <div class="inspect hidden"></div>
      <div class="build-tag">v0.1 · Survey <span class="seed"></span></div>
    `;
    this.inspectEl = root.querySelector('.inspect')!;
    this.seedEl = root.querySelector('.seed')!;
    root.querySelector('[data-act="newland"]')!.addEventListener('click', opts.onNewLand);
    root.querySelector('[data-act="centre"]')!.addEventListener('click', opts.onRecentre);
    this.inspectEl.addEventListener('click', () => this.hideInspect());
  }

  setSeed(seed: number) {
    this.seedEl.textContent = `· land #${seed.toString(36).toUpperCase()}`;
  }

  showInspect(info: InspectInfo) {
    this.inspectEl.innerHTML =
      `<div class="inspect-title">${info.title}</div>` +
      info.rows.map(([k, v]) => `<div class="inspect-row"><span>${k}</span><span>${v}</span></div>`).join('');
    this.inspectEl.classList.remove('hidden');
  }

  hideInspect() {
    this.inspectEl.classList.add('hidden');
  }
}

export const loading = {
  show(text: string) {
    const el = document.getElementById('loading')!;
    el.classList.remove('done');
    document.getElementById('loading-text')!.textContent = text;
    this.progress(0);
  },
  progress(p: number) {
    (document.getElementById('loading-fill') as HTMLDivElement).style.width = `${Math.round(p * 100)}%`;
  },
  hide() {
    document.getElementById('loading')!.classList.add('done');
  },
};
