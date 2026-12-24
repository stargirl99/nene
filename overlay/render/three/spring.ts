export class Spring {
  private k: number;
  private d: number;
  public value = 0;
  public vel = 0;

  constructor(k = 120, d = 12) {
    this.k = k;
    this.d = d;
  }

  public step(target: number, dt: number): number {
    let remaining = Math.min(0.1, Math.max(0, dt));
    const maxStep = 1 / 60;
    while (remaining > 1e-6) {
      const h = Math.min(maxStep, remaining);
      const acc = (target - this.value) * this.k - this.vel * this.d;
      this.vel += acc * h;
      this.value += this.vel * h;
      remaining -= h;
    }
    return this.value;
  }

  public reset(val = 0): void {
    this.value = val;
    this.vel = 0;
  }
}

