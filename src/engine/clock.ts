export class Clock {
  private anchorWall = 0;
  private anchorSong = 0;
  private running = false;
  private _tempo = 1;
  private _gate = Infinity;
  jumps = 0;

  get tempo() {
    return this._tempo;
  }

  get gate() {
    return this._gate;
  }

  get isRunning() {
    return this.running;
  }

  songAt(wall: number): number {
    return this.running ? this.anchorSong + ((wall - this.anchorWall) / 1000) * this._tempo : this.anchorSong;
  }

  now(wall = performance.now()): number {
    return Math.min(this.songAt(wall), Math.max(this._gate, this.anchorSong));
  }

  wallAt(song: number): number {
    return this.anchorWall + ((song - this.anchorSong) / this._tempo) * 1000;
  }

  isWaiting(wall = performance.now()) {
    return this.running && this.songAt(wall) > this._gate;
  }

  start(song: number, wall: number) {
    this.anchorSong = song;
    this.anchorWall = wall;
    this.running = true;
  }

  stop(wall: number) {
    this.anchorSong = this.now(wall);
    this.anchorWall = wall;
    this.running = false;
  }

  resume(wall: number) {
    if (this.running) return;
    this.anchorWall = wall;
    this.running = true;
  }

  setTempo(tempo: number, wall: number) {
    this.anchorSong = this.now(wall);
    this.anchorWall = wall;
    this._tempo = tempo;
  }

  setGate(gate: number, wall: number) {
    if (gate === this._gate) return;
    this.anchorSong = this.now(wall);
    this.anchorWall = wall;
    this._gate = gate;
  }

  jumpTo(song: number, wall: number) {
    this.anchorSong = song;
    this.anchorWall = wall;
    this.jumps++;
  }
}
