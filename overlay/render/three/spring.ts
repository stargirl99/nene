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
    const safeDt = Math.min(0.05, Math.max(0, dt));
    const acc = (target - this.value) * this.k - this.vel * this.d;
    this.vel += acc * safeDt;
    this.value += this.vel * safeDt;
    return this.value;
  }

  public reset(val = 0): void {
    this.value = val;
    this.vel = 0;
  }
}

