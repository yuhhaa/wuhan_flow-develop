export class PlaybackClock {
  time = 1320;
  start = 0;
  end = 3600;
  speed = 10;
  playing = false;
  loop = true;
  private previous: number | null = null;
  private raf = 0;
  private mounted = false;
  private listeners = new Set<(time: number) => void>();
  subscribe(fn: (time: number) => void) {
    this.listeners.add(fn);
    return () => {
      this.listeners.delete(fn);
    };
  }
  emit() {
    this.listeners.forEach((fn) => fn(this.time));
  }
  tick(now: number) {
    if (!this.playing || !Number.isFinite(now) || (this.previous !== null && now < this.previous)) return;
    if (this.previous !== null) {
      this.time += ((now - this.previous) / 1000) * this.speed;
      if (this.time >= this.end) {
        if (this.loop)
          this.time =
            this.start + ((this.time - this.start) % (this.end - this.start));
        else {
          this.time = this.end - 0.001;
          this.playing = false;
        }
      }
    }
    this.previous = now;
    this.emit();
  }
  get pendingFrame() {
    return this.raf !== 0;
  }
  play() {
    if (this.playing) return;
    this.previous = null;
    this.playing = true;
    this.scheduleFrame();
    this.emit();
  }
  pause() {
    if (this.raf) cancelAnimationFrame(this.raf);
    this.raf = 0;
    this.playing = false;
    this.previous = null;
    this.emit();
  }
  seek(time: number) {
    if (!Number.isFinite(time)) return;
    this.time = Math.max(this.start, Math.min(this.end - 0.001, time));
    this.previous = null;
    this.emit();
  }
  range(start: number, end: number) {
    this.start = start;
    this.end = end;
    this.seek(this.time);
  }
  startAnimation() {
    this.mounted = true;
    this.scheduleFrame();
  }
  private scheduleFrame() {
    if (!this.mounted || !this.playing || this.raf) return;
    this.raf = requestAnimationFrame(now=>{
      this.raf=0;
      this.tick(now);
      this.scheduleFrame();
    });
  }
  stopAnimation() {
    this.mounted=false;
    this.pause();
  }
}
export const clock = new PlaybackClock();
