export class PlaybackClock {
  time = 1320;
  start = 0;
  end = 3600;
  speed = 10;
  playing = false;
  loop = true;
  private previous: number | null = null;
  private raf = 0;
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
    if (!this.playing) return;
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
  play() {
    this.previous = null;
    this.playing = true;
    this.emit();
  }
  pause() {
    this.playing = false;
    this.previous = null;
    this.emit();
  }
  seek(time: number) {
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
    if (this.raf) return;
    const frame = (now: number) => {
      this.tick(now);
      this.raf = requestAnimationFrame(frame);
    };
    this.raf = requestAnimationFrame(frame);
  }
  stopAnimation() {
    cancelAnimationFrame(this.raf);
    this.raf = 0;
    this.pause();
  }
}
export const clock = new PlaybackClock();
