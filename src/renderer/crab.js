// Pixel crab mascot — drawn from character grids, no image assets.
// Palette letters: B body, D dark body, C claw, W eye white, K pupil,
// costume letters: R red, H white(hat trim/pom), U blue, Y yellow, P pink, G green, O orange, X black
(function () {
  // Body colors match Claude's crab (Anthropic orange); costumes keep their own hues.
  const PALETTE = {
    B: '#d97757', D: '#b85f43', C: '#e08b6d', W: '#fbfaf8', K: '#2b2723',
    R: '#d63a3a', H: '#fbfaf8', U: '#4f83b8', Y: '#f4bf4f', P: '#ff7bb0',
    G: '#3f9e4d', O: '#e0a72e', X: '#2b2723',
  };

  // 16 x 10 body frames — squat round body, big two-prong pincers, à la Clawd
  const FRAME_IDLE_A = [
    '.CCC........CCC.',
    '.C.CC......CC.C.',
    '.CCC........CCC.',
    '..CC..BBBB..CC..',
    '...BBBBBBBBBB...',
    '..BBWKBBBBWKBB..',
    '..BBBBBBBBBBBB..',
    '..DBBBBBBBBBBD..',
    '...B.B.BB.B.B...',
    '..B.B......B.B..',
  ];
  const FRAME_IDLE_B = [
    '.CCC........CCC.',
    '.CC.C......C.CC.',
    '.CCC........CCC.',
    '..CC..BBBB..CC..',
    '...BBBBBBBBBB...',
    '..BBWKBBBBWKBB..',
    '..BBBBBBBBBBBB..',
    '..DBBBBBBBBBBD..',
    '...B.B.BB.B.B...',
    '...B.B....B.B...',
  ];
  const FRAME_BLINK = FRAME_IDLE_A.map((r) => r.replace(/WK/g, 'BB'));
  const FRAME_WORK_A = [
    '..CCC......CCC..',
    '..C.CC....CC.C..',
    '..CCC......CCC..',
    '...CC.BBBB.CC...',
    '...BBBBBBBBBB...',
    '..BBWKBBBBWKBB..',
    '..BBBBBBBBBBBB..',
    '..DBBBBBBBBBBD..',
    '...B.B.BB.B.B...',
    '..B.B......B.B..',
  ];
  const FRAME_WORK_B = [
    '.CCC........CCC.',
    '.C.CC......CC.C.',
    '.CCC........CCC.',
    '..CC..BBBB..CC..',
    '...BBBBBBBBBB...',
    '..BBWKBBBBWKBB..',
    '..BBBBBBBBBBBB..',
    '..DBBBBBBBBBBD..',
    '...B.B.BB.B.B...',
    '...B.B....B.B...',
  ];

  // Costume overlays: 16 wide x 4 tall, drawn ABOVE the body (body shifts down 4 rows)
  const COSTUMES = {
    santa:   ['......RRRR..H...', '.....RRRRRR.....', '....RRRRRRRR....', '...HHHHHHHHHH...'],
    pumpkin: ['.......G........', '.....OOOOOO.....', '....OOOOOOOO....', '....OXOOOOXO....'],
    hearts:  ['..P..........P..', '.PPP...PP...PPP.', '..P...PPPP...P..', '.......PP.......'],
    flag:    ['....RRHHUURR....', '....RRHHUURR....', '....HHHHHHHH....', '................'],
    party:   ['.......YY.......', '......YUYU......', '.....UYUYUY.....', '....YUYUYUYU....'],
  };

  function costumeForDate(d) {
    const m = d.getMonth(), day = d.getDate();
    if (m === 11) return 'santa';                       // December
    if (m === 9) return 'pumpkin';                      // October
    if (m === 1 && day >= 12 && day <= 15) return 'hearts'; // ~Valentine's
    if (m === 6 && day <= 7) return 'flag';             // ~July 4th
    if (m === 0 && day <= 2) return 'party';            // New Year
    return null;
  }

  class PixelCrab {
    constructor(canvas, { scale = 7, costume = 'auto', mono = false } = {}) {
      this.canvas = canvas;
      this.ctx = canvas.getContext('2d');
      this.scale = scale;
      this.mono = mono;
      this.state = 'idle';
      this.palette = { ...PALETTE };
      this.costume = costume === 'auto' ? costumeForDate(new Date()) : costume;
      this.frameFlip = false;
      this.blinkUntil = 0;
      this.reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      this._last = 0;
      this._loop = this._loop.bind(this);
      this.draw(0); // paint immediately — rAF may be throttled while occluded
      requestAnimationFrame(this._loop);
    }

    setState(state) { this.state = state; }
    setActive(active) { this.mono = !active; }
    setCostume(costume) {
      this.costume = costume === 'auto' ? costumeForDate(new Date()) : (costume === 'none' ? null : costume);
      this.draw(this._last);
    }
    resetAccent() {
      this.palette = { ...PALETTE };
      this.draw(this._last);
    }
    setAccent(hex) {
      const shade = (h, f) => {
        const n = parseInt(h.slice(1), 16);
        const ch = (v) => Math.max(0, Math.min(255, Math.round(v * f)));
        return '#' + [ch(n >> 16), ch((n >> 8) & 255), ch(n & 255)]
          .map((v) => v.toString(16).padStart(2, '0')).join('');
      };
      this.palette.B = hex;
      this.palette.D = shade(hex, 0.72);
      this.palette.C = shade(hex, 1.22);
      this.draw(this._last);
    }

    _loop(t) {
      const interval = this.state === 'working' ? 160 : 620;
      if (t - this._last >= interval) {
        this.frameFlip = !this.frameFlip;
        this._last = t;
        if (this.state === 'idle' && Math.random() < 0.12) this.blinkUntil = t + 180;
        this.draw(t);
      }
      if (!this.reducedMotion) requestAnimationFrame(this._loop);
      else this.draw(t); // draw once, no loop
    }

    draw(t = 0) {
      const { ctx, scale } = this;
      let frame;
      if (this.state === 'working') frame = this.frameFlip ? FRAME_WORK_A : FRAME_WORK_B;
      else if (t < this.blinkUntil) frame = FRAME_BLINK;
      else frame = this.frameFlip ? FRAME_IDLE_A : FRAME_IDLE_B;

      const overlay = this.costume ? COSTUMES[this.costume] : null;
      const topRows = overlay ? overlay.length : 0;
      const bounce = this.state === 'working' && this.frameFlip ? 1 : 0;

      ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
      const drawGrid = (grid, yOff) => {
        for (let y = 0; y < grid.length; y++) {
          for (let x = 0; x < grid[y].length; x++) {
            const c = grid[y][x];
            if (c === '.') continue;
            let color = this.palette[c] || this.palette.B;
            if (this.mono) color = '#c1b8a8';
            ctx.fillStyle = color;
            ctx.fillRect(x * scale, (y + yOff + bounce) * scale, scale, scale);
          }
        }
      };
      if (overlay) drawGrid(overlay, 0);
      drawGrid(frame, topRows > 0 ? topRows - 1 : 1); // hat overlaps head by 1 row
    }
  }

  window.PixelCrab = PixelCrab;
})();
