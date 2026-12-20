/*
 * The First Light: a procedural sunrise, painted live on one canvas.
 *
 * One loop = night -> dawn -> sunrise -> day -> sunset -> night (CYCLE seconds), and the
 * last frame equals the first, so it repeats without a seam.
 *
 *   1. Settings        4. Palette & sun path     7. Draw (one function per layer)
 *   2. Helpers         5. Scene build (resize)   8. Main loop, replay, quality
 *   3. Cloud sprites   6. Layers' static geometry
 */
(() => {
'use strict';

/* ===== 1. Settings ===== */
const REDUCED  = matchMedia('(prefers-reduced-motion: reduce)').matches;
const CYCLE    = REDUCED ? 105 : 84;   // seconds per full loop
const HORIZON  = 0.64;                 // horizon line, as a fraction of screen height
const PX_BUDGET = 2.2e6;               // canvas pixel cap, keeps mid-range Android phones smooth
const TAU = Math.PI * 2;
const params = new URLSearchParams(location.search);   // ?p=0.3 start phase, &pause freeze (testing)

/* ===== 2. Helpers ===== */
const clamp  = (v, a = 0, b = 1) => v < a ? a : v > b ? b : v;
const lerp   = (a, b, t) => a + (b - a) * t;
const smooth = t => t * t * (3 - 2 * t);
const step   = (a, b, v) => smooth(clamp((v - a) / (b - a)));
const hex    = s => [1, 3, 5].map(i => parseInt(s.slice(i, i + 2), 16));
const mix    = (a, b, t) => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
const css    = (c, a = 1) => `rgba(${c[0] | 0},${c[1] | 0},${c[2] | 0},${a})`;

function rng(seed) {                    // small seeded random: same landscape on every visit
  return () => { seed |= 0; seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
}
function noise1(seed) {                 // smooth 1D value noise
  const r = rng(seed), tab = Float32Array.from({ length: 256 }, r);
  return x => { const i = Math.floor(x); return lerp(tab[i & 255], tab[(i + 1) & 255], smooth(x - i)); };
}
const fbm = (n, x, oct) => { let s = 0, a = .5, f = 1, m = 0;
  for (let i = 0; i < oct; i++) { s += a * n(x * f); m += a; a /= 2; f *= 2; } return s / m; };
const ridged = (n, x, oct) => { let s = 0, a = .5, f = 1, m = 0;       // sharp crests = peaks
  for (let i = 0; i < oct; i++) { s += a * (1 - Math.abs(2 * n(x * f) - 1)); m += a; a /= 2; f *= 2; } return s / m; };

/* ===== 3. Cloud sprites: drawn once, white with a grey belly; tinted live by the sky ===== */
const SPR_W = 320, SPR_H = 140;
function makeCloud(seed, streaky) {
  const c = document.createElement('canvas'); c.width = SPR_W; c.height = SPR_H;
  const g = c.getContext('2d'), r = rng(seed), base = SPR_H * .74;
  for (let k = 0; k < 30; k++) {
    const u = r(), hump = Math.pow(Math.sin(Math.PI * u), .85), x = SPR_W * (.12 + .76 * u);
    const rad = SPR_H * (.1 + .14 * r()) * (.6 + .7 * hump) * (streaky ? 1.5 : 1);
    const y = base - rad * (.15 + r() * .9) * (streaky ? .4 : 1) - hump * SPR_H * .28 * r() * (streaky ? .3 : 1);
    g.save(); g.translate(x, y); g.scale(1, streaky ? .38 : 1);
    const gr = g.createRadialGradient(-rad * .2, -rad * .3, rad * .1, 0, 0, rad);
    gr.addColorStop(0, 'rgba(255,255,255,.6)'); gr.addColorStop(.55, 'rgba(236,238,248,.34)');
    gr.addColorStop(1, 'rgba(220,224,240,0)');
    g.fillStyle = gr; g.beginPath(); g.arc(0, 0, rad, 0, TAU); g.fill(); g.restore();
  }
  g.globalCompositeOperation = 'destination-in';                       // flatten the base
  let f = g.createLinearGradient(0, base - SPR_H * .12, 0, base + SPR_H * .16);
  f.addColorStop(0, '#000'); f.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = f; g.fillRect(0, 0, SPR_W, SPR_H);
  g.globalCompositeOperation = 'source-atop';                          // shaded underside
  f = g.createLinearGradient(0, base - SPR_H * .55, 0, base + SPR_H * .05);
  f.addColorStop(0, 'rgba(120,128,165,0)'); f.addColorStop(1, 'rgba(100,108,148,.6)');
  g.fillStyle = f; g.fillRect(0, 0, SPR_W, SPR_H);
  return c;
}
const sprites = [1, 2, 3, 4, 5, 6].map(i => makeCloud(i * 97, i > 3));

/* ===== 4. Palette & sun path (p = progress through the loop, 0..1) ===== */
// Each key: sky top / middle / horizon, haze, cloud tint (high / low), light level L, star brightness.
const key = (p, top, mid, hor, haze, cTop, cHor, L, stars) =>
  ({ p, top: hex(top), mid: hex(mid), hor: hex(hor), haze: hex(haze), cTop: hex(cTop), cHor: hex(cHor), L, stars });
const NIGHT = ['#040714', '#080e2b', '#141c4a', '#1a2456', '#121a3e', '#2a3470'];
const KEYS = [
  key(0.00, ...NIGHT, 0, 1),
  key(0.07, '#050918', '#0a1236', '#1a2456', '#202c64', '#14204a', '#33407f', .02, 1),
  key(0.13, '#0a1238', '#1e2663', '#5a3d86', '#5a4a94', '#3a3c80', '#8a5fa0', .16, .85),   // first violet
  key(0.19, '#17236a', '#5a4592', '#d4668a', '#c98ab0', '#8068b4', '#ff9a9a', .38, .35),   // dawn pink
  key(0.24, '#2f4592', '#b2639c', '#ff9150', '#ffa889', '#b890c8', '#ffb26a', .62, .03),   // sunrise
  key(0.31, '#4a78c4', '#f0a98e', '#ffcf7e', '#ffd4a8', '#ffe0c8', '#ffd79a', .85, 0),     // golden hour
  key(0.44, '#5898e2', '#a8cdf2', '#fde6b8', '#e6e3d2', '#ffffff', '#fff0d8', 1, 0),
  key(0.58, '#4a90e0', '#8fc3f2', '#f4ebd4', '#d2e2ee', '#ffffff', '#fbf3e4', 1, 0),       // midday
  key(0.70, '#5584c8', '#e8b68e', '#ffc47a', '#fcd0a0', '#ffe2c6', '#ffcf94', .86, 0),
  key(0.79, '#34418a', '#b8588c', '#ff7a4c', '#f59a8a', '#c490c0', '#ff9c66', .6, 0),      // sunset
  key(0.86, '#1a2466', '#54357e', '#c0577e', '#a8689c', '#7a60aa', '#e07f94', .3, .3),
  key(0.92, '#0c1240', '#231f5a', '#5a3a80', '#4c3e86', '#3c3a7c', '#8458a0', .12, .8),
  key(0.97, ...NIGHT, 0, 1),
  key(1.00, ...NIGHT, 0, 1),                                                               // = key 0: seamless
];
function palette(p) {
  let i = 0; while (KEYS[i + 1].p <= p) i++;
  const a = KEYS[i], b = KEYS[i + 1];
  let t = clamp((p - a.p) / (b.p - a.p)); t = .5 * t + .5 * smooth(t);     // gentle ease between keys
  const o = { L: lerp(a.L, b.L, t), stars: lerp(a.stars, b.stars, t) };
  for (const k of ['top', 'mid', 'hor', 'haze', 'cTop', 'cHor']) o[k] = mix(a[k], b[k], t);
  return o;
}
// Sun height above the horizon (fraction of screen height). Slow at the horizon, easing to a stop at noon.
const hermite = u => .5 * (u * u * u - 2 * u * u + u) + (3 * u * u - 2 * u * u * u);
function sunAlt(p) {
  if (p < .11 || p > .90) return -.18;
  return lerp(-.18, .5, hermite(p < .52 ? (p - .11) / .41 : (.90 - p) / .38));
}

/* ===== 5. Scene state, rebuilt on resize ===== */
const cv = document.getElementById('scene');
const ctx = cv.getContext('2d', { alpha: false });
const cloudCv = document.createElement('canvas'), cctx = cloudCv.getContext('2d');
const CS = .5;                                     // clouds render at half resolution: soft anyway
let W, H, HY, S, quality = 1, sunR, pad;
let layers, stars, clouds, birds, banks, rows, ripples;

function build() {
  const box = cv.getBoundingClientRect();
  W = box.width; H = box.height; HY = H * HORIZON; pad = W * .12;
  S = Math.min(devicePixelRatio || 1, 2, Math.sqrt(PX_BUDGET / (W * H))) * quality;
  cv.width = Math.round(W * S); cv.height = Math.round(H * S);
  cloudCv.width = Math.ceil(W * CS); cloudCv.height = Math.ceil(HY * CS);
  sunR = clamp(Math.min(W, H) * .075, 24, 90);

  // Three mountain layers, far -> near. Each has a low saddle near x=.5 where the sun comes up.
  const nA = noise1(11), nB = noise1(23), nC = noise1(37), tooth = clamp(W / 60, 7, 26);
  const ridge = (depth, stepPx, fn) => {
    const n = Math.ceil((W + 2 * pad) / stepPx), h = new Float32Array(n + 1);
    for (let i = 0; i <= n; i++) h[i] = Math.max(0, fn((i * stepPx - pad) / W));
    return { depth, step: stepPx, n, h, max: Math.max(...h) + 2 };
  };
  layers = [
    ridge(.25, 6, x => H * .215 * (.22 + .78 * step(.10, .42, Math.abs(x - .51))) * (.35 + .75 * ridged(nA, x * 3.1 + 2.3, 4))),
    ridge(.5, 6, x => H * .085 * (.35 + .65 * step(.08, .45, Math.abs(x - .55))) * (.4 + .8 * fbm(nB, x * 4.2 + 7, 3))),
    ridge(.8, 3, x => H * .03 * (.5 + .5 * step(.1, .5, Math.abs(x - .5))) *
      (.45 + .9 * fbm(nC, x * 9, 2) + .5 * Math.abs((x * W / tooth) % 1 - .5) * 2)),
  ];

  const r = rng(5);
  stars = Array.from({ length: W * H < 4e5 ? 90 : 150 }, () => ({
    x: r() * W, y: r() * HY * .85, r: r() < .12 ? 2 : 1.2, b: .4 + .6 * r(), f: .8 + 2.2 * r(), ph: r() * TAU }));

  const bands = [ { n: 3, y: [.80, .92], w: .5, v: 2.5, a: .6, d: .2 },        // low, far
                  { n: 3, y: [.42, .62], w: .72, v: 5, a: .8, d: .35 },
                  { n: 3, y: [.12, .30], w: .98, v: 8.5, a: .92, d: .5 } ];     // high, near
  clouds = [];
  for (const b of bands) for (let i = 0; i < b.n; i++) {
    const w = Math.min(W, H * 1.1) * b.w * (.8 + .4 * r());
    clouds.push({ s: (r() * sprites.length) | 0, w, y: HY * lerp(b.y[0], b.y[1], r()) - w * .324,
      x: r() * (W + 2 * w), v: b.v * (REDUCED ? .4 : 1), a: b.a, d: b.d });
  }

  // Birds: two V-shaped flocks cross once per loop (morning, evening) plus three lone drifters.
  const flock = (p0, p1, dir, y) => Array.from({ length: 7 }, (_, i) => ({ flock: 1, p0, p1, dir, y,
    dx: -Math.ceil(i / 2) * dir * .028 * Math.min(W, 700), dy: (i % 2 ? 1 : -1) * Math.ceil(i / 2) * .012 * Math.min(W, 700),
    ph: r() * TAU, s: .9 + .3 * r() }));
  birds = [...flock(.20, .40, 1, .36), ...flock(.72, .88, -1, .30),
    ...[0, 1, 2].map(i => ({ x: r() * W, v: 14 + 6 * i, y: .14 + .08 * i, ph: r() * TAU, s: .8 + .3 * r() }))];

  // Foreground banks with pines: static Path2Ds, so they cost almost nothing per frame.
  const bank = (side, reach, y0, y1, trees, tall) => {
    const path = new Path2D(), edge = u => H * lerp(y0, y1, Math.pow(u, 1.5)) + (r() - .5) * H * .006;
    const xs = u => side < 0 ? lerp(-pad, W * reach, u) : lerp(W + pad, W * (1 - reach), u);
    const pts = Array.from({ length: 15 }, (_, i) => [xs(i / 14), edge(i / 14)]);
    path.moveTo(pts[0][0], H + 4); pts.forEach(q => path.lineTo(q[0], q[1])); path.lineTo(pts[14][0] + side * -W * .04, H + 4); path.closePath();
    for (let i = 0; i < trees; i++) {
      const u = r() * .85, x = xs(u), base = edge(u) + 6, h = H * (.05 + tall * (1 - u) * (.4 + .6 * r()));
      for (let k = 0; k < 3; k++) {
        const hw = h * (.12 + .06 * k);
        path.moveTo(x, base - h * (1 - k * .27)); path.lineTo(x + hw, base - h * (.58 - k * .27)); path.lineTo(x - hw, base - h * (.58 - k * .27)); path.closePath();
      }
    }
    return path;
  };
  banks = [bank(-1, .34, .70, .88, 11, .2), bank(1, .28, .80, .93, 6, .1)];

  // Lake: glitter rows under the sun, and a few ripple streaks.
  rows = Array.from({ length: 96 }, (_, i) => ({ d: (i + r()) / 96, a: r() * TAU, b: r() * TAU }));
  ripples = Array.from({ length: 18 }, () => ({ d: .05 + .95 * r(), x: r() * W, len: 30 + 90 * r(), v: 2 + 5 * r(), a: .04 + .08 * r() }));
}

/* ===== 6. Draw ===== */
const sunX = p => W * lerp(.42, .60, clamp((p - .11) / .79));

function draw(p, t) {
  const P = palette(p), alt = sunAlt(p), sx = sunX(p), sy = HY - alt * H, R = sunR;
  const glow = Math.exp(-((alt / .3) ** 2));                       // 1 when the sun is on the horizon
  const vis = step(-.24, -.02, alt);                               // glow fades in as the sun nears
  const sway = REDUCED ? 0 : Math.sin(t * .05) * W * .02;          // slow camera drift -> parallax
  const zoom = REDUCED ? 1 : 1 + .035 * (1 - Math.cos(TAU * p)) / 2;   // gentle push-in, back to 1 at the loop point
  const lowSun = step(-.05, .2, alt), highSun = step(.2, .5, alt);
  const gc = mix(mix([255, 120, 60], [255, 200, 130], lowSun), [255, 235, 200], highSun);   // light colour
  const sc = mix(mix([255, 96, 40], [255, 190, 110], lowSun), [255, 248, 225], highSun);    // disc colour

  ctx.setTransform(S * zoom, 0, 0, S * zoom, S * W / 2 * (1 - zoom), S * HY * (1 - zoom));

  // Sky
  let g = ctx.createLinearGradient(0, 0, 0, HY);
  g.addColorStop(0, css(P.top)); g.addColorStop(.5, css(P.mid)); g.addColorStop(1, css(P.hor));
  ctx.fillStyle = g; ctx.fillRect(0, 0, W, HY + 2);

  // Stars (twinkling, dimmer near the horizon) and moon
  if (P.stars > .02) {
    ctx.fillStyle = '#eef2ff';
    for (const s of stars) {
      ctx.globalAlpha = P.stars * s.b * (.55 + .45 * Math.sin(t * s.f + s.ph)) * clamp(1 - s.y / (HY * .9));
      ctx.fillRect(s.x + sway * .05, s.y, s.r, s.r);
    }
    ctx.globalAlpha = 1;
  }
  const ma = clamp(1.4 - P.L * 2.4);
  if (ma > .01) {
    const mx = W * .76 + sway * .05, my = H * .27, mr = Math.max(13, Math.min(W, H) * .04);
    g = ctx.createRadialGradient(mx, my, mr * .5, mx, my, mr * 6);
    g.addColorStop(0, css([190, 205, 255], .22 * ma)); g.addColorStop(1, css([190, 205, 255], 0));
    ctx.fillStyle = g; ctx.fillRect(mx - mr * 6, my - mr * 6, mr * 12, mr * 12);
    ctx.globalAlpha = ma; ctx.fillStyle = '#f2eddc'; ctx.beginPath(); ctx.arc(mx, my, mr, 0, TAU); ctx.fill(); ctx.globalAlpha = 1;
  }

  // Sun: wide flattened horizon glow, halo, then the disc (additive light so it blooms)
  ctx.globalCompositeOperation = 'lighter';
  ctx.save(); ctx.translate(sx, HY); ctx.scale(1, .55);
  g = ctx.createRadialGradient(0, 0, 0, 0, 0, W * .9);
  g.addColorStop(0, css(gc, .5 * glow * vis)); g.addColorStop(.4, css(gc, .18 * glow * vis)); g.addColorStop(1, css(gc, 0));
  ctx.fillStyle = g; ctx.fillRect(-W, -W, 2 * W, 2 * W); ctx.restore();
  g = ctx.createRadialGradient(sx, sy, R * .6, sx, sy, R * 9);
  g.addColorStop(0, css(gc, .55 * vis)); g.addColorStop(.25, css(gc, .22 * vis)); g.addColorStop(1, css(gc, 0));
  ctx.fillStyle = g; ctx.fillRect(sx - R * 9, sy - R * 9, R * 18, R * 18);
  ctx.globalCompositeOperation = 'source-over';
  const rr = R * (1 + .18 * glow);                                  // a rising sun looks larger
  g = ctx.createRadialGradient(sx, sy, 0, sx, sy, rr * 1.05);
  g.addColorStop(0, css([255, 252, 240])); g.addColorStop(.8, css(sc)); g.addColorStop(1, css(sc, 0));
  ctx.fillStyle = g; ctx.beginPath(); ctx.arc(sx, sy, rr * 1.05, 0, TAU); ctx.fill();

  drawClouds(t, P, sx, sy, glow * vis, gc, sway);

  // Mountains: far -> near. Colours are backlit-dark at dawn, hazy blue by day.
  const dark = mix(mix([5, 7, 18], [34, 58, 88], smooth(P.L)), [20, 12, 42], .7 * glow * vis);
  const cols = [mix(dark, P.haze, .55), mix(dark, P.haze, .3), mix(dark, P.haze, .05)];
  const rim = .45 * glow * vis, drawn = [];
  layers.forEach((L, i) => {
    const off = sway * L.depth, path = new Path2D();
    path.moveTo(-pad + off, HY + 1);
    for (let k = 0; k <= L.n; k++) path.lineTo(-pad + k * L.step + off, HY - L.h[k]);
    path.lineTo(-pad + L.n * L.step + off, HY + 1); path.closePath();
    g = ctx.createLinearGradient(0, HY - L.max, 0, HY);
    g.addColorStop(0, css(cols[i])); g.addColorStop(1, css(mix(cols[i], P.haze, .55)));
    ctx.fillStyle = g; ctx.fill(path);
    if (i < 2 && rim > .02) { ctx.strokeStyle = css(gc, rim * (i ? .6 : 1)); ctx.lineWidth = 1.2; ctx.stroke(path); }
    drawn.push({ path, g });
    if (i === 0) {                                                  // mist between far and mid ridges
      const m = ctx.createLinearGradient(0, HY - H * .12, 0, HY);
      m.addColorStop(0, css(P.haze, 0)); m.addColorStop(1, css(P.haze, .55));
      ctx.fillStyle = m; ctx.fillRect(0, HY - H * .12, W, H * .12 + 1);
    }
  });

  drawLake(P, sx, step(-.05, .04, alt) * (1 - .25 * highSun), gc, t, drawn);

  const fg = mix(cols[2], [3, 4, 12], .6);                          // foreground banks: darkest layer
  ctx.fillStyle = css(fg);
  banks.forEach((b, i) => { ctx.save(); ctx.translate(sway * (1.3 + i * .3), 0); ctx.fill(b); ctx.restore(); });

  drawBirds(p, t, P);
}

function drawClouds(t, P, sx, sy, glowK, gc, sway) {
  const c = cctx;
  c.setTransform(1, 0, 0, 1, 0, 0); c.globalCompositeOperation = 'source-over'; c.clearRect(0, 0, cloudCv.width, cloudCv.height);
  c.setTransform(CS, 0, 0, CS, 0, 0);
  for (const k of clouds) {                                         // drift right, wrap around, parallax by depth
    const x = ((k.x + t * k.v) % (W + 2 * k.w)) - k.w + sway * k.d;
    c.globalAlpha = k.a; c.drawImage(sprites[k.s], x, k.y, k.w, k.w * SPR_H / SPR_W);
  }
  c.globalAlpha = 1; c.globalCompositeOperation = 'source-atop';    // colour only where clouds exist
  let g = c.createLinearGradient(0, 0, 0, HY);
  g.addColorStop(0, css(P.cTop, .72)); g.addColorStop(1, css(P.cHor, .8)); c.fillStyle = g; c.fillRect(0, 0, W, HY);
  g = c.createRadialGradient(sx, Math.min(sy, HY), 0, sx, Math.min(sy, HY), W * .8);   // sun-lit edges
  g.addColorStop(0, css(gc, .8 * glowK)); g.addColorStop(1, css(gc, 0)); c.fillStyle = g; c.fillRect(0, 0, W, HY);
  ctx.globalAlpha = .5 + .5 * smooth(P.L);
  ctx.drawImage(cloudCv, 0, 0, W, HY);
  ctx.globalAlpha = 1;
}

function drawLake(P, sx, vis, gc, t, drawn) {
  const top = mix(P.hor, P.haze, .2), bot = mix(P.top, [0, 0, 10], .4), span = H - HY;
  let g = ctx.createLinearGradient(0, HY, 0, H);
  g.addColorStop(0, css(top)); g.addColorStop(1, css(bot));
  ctx.fillStyle = g; ctx.fillRect(0, HY, W, span + 2);

  ctx.save(); ctx.translate(0, 2 * HY); ctx.scale(1, -1);          // reflected clouds
  ctx.globalAlpha = .25; ctx.drawImage(cloudCv, 0, 0, W, HY); ctx.restore();
  ctx.save(); ctx.translate(0, 2 * (HY + 1)); ctx.scale(1, -1);     // reflected mountains
  ctx.globalAlpha = .6; for (const d of drawn) { ctx.fillStyle = d.g; ctx.fill(d.path); } ctx.restore();
  ctx.globalAlpha = 1;
  g = ctx.createLinearGradient(0, HY, 0, H);                        // water swallows the reflection with depth
  [[0, .15], [.3, .5], [.65, .92], [1, 1]].forEach(([s, a]) => g.addColorStop(s, css(mix(top, bot, s), a)));
  ctx.fillStyle = g; ctx.fillRect(0, HY, W, span + 2);

  ctx.globalCompositeOperation = 'lighter';
  if (vis > .02) {
    ctx.save(); ctx.translate(sx, HY); ctx.scale(1, span / (sunR * 4));   // soft column of light
    g = ctx.createRadialGradient(0, 0, 0, 0, 0, sunR * 4);
    g.addColorStop(0, css(gc, .4 * vis)); g.addColorStop(1, css(gc, 0));
    ctx.fillStyle = g; ctx.fillRect(-sunR * 4, 0, sunR * 8, sunR * 4); ctx.restore();
    ctx.fillStyle = css(gc);                                        // glitter: broken streaks that shimmer
    for (const r of rows) {
      const y = HY + r.d * span, n1 = Math.sin(y * .55 + t * 2.1 + r.a) * .5 + .5, n2 = Math.sin(y * 1.7 - t * 1.3 + r.b);
      const hw = sunR * (.9 + 3.2 * r.d), cx = sx + n2 * hw * .25, w = hw * (.3 + .7 * n1);
      const hh = 1 + r.d * 1.3; ctx.globalAlpha = vis * (.12 + .5 * n1 * n1) * (1 - r.d * .5);
      ctx.fillRect(cx - w * (.5 + .5 * n1), y, w * .8, hh); ctx.fillRect(cx + w * .25 * n2, y, w * .45, hh);
    }
  }
  ctx.fillStyle = css(mix(P.hor, [255, 255, 255], .5));             // faint ripples
  for (const q of ripples) {
    ctx.globalAlpha = q.a * (.25 + .75 * P.L) * (1 - q.d * .4);
    ctx.fillRect(((q.x + t * q.v) % (W + q.len)) - q.len, HY + q.d * span, q.len * (.4 + q.d), 1);
  }
  ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';
}

function drawBirds(p, t, P) {
  const vis = step(.1, .35, P.L); if (vis < .02) return;
  const m = Math.min(W, 700) * .016;
  ctx.strokeStyle = css(mix([18, 12, 38], [40, 52, 78], step(.5, 1, P.L)), .85 * vis);
  ctx.lineWidth = Math.max(1, m * .22); ctx.lineCap = ctx.lineJoin = 'round'; ctx.beginPath();
  for (const b of birds) {
    let x, y;
    if (b.flock) {
      const u = (p - b.p0) / (b.p1 - b.p0); if (u < 0 || u > 1) continue;
      x = W * lerp(-.1, 1.1, b.dir > 0 ? u : 1 - u) + b.dx; y = H * b.y + Math.sin(u * TAU * 1.5 + b.ph) * H * .01 + b.dy;
    } else { x = ((b.x + t * b.v) % (W + 80)) - 40; y = H * b.y + Math.sin(t * .4 + b.ph) * H * .015; }
    const s = m * b.s, up = Math.sin(t * 4.6 + b.ph);               // wings: flap with a gull-like curve
    ctx.moveTo(x - s, y - s * .15 - up * s * .55); ctx.quadraticCurveTo(x - s * .45, y - s * .5 - up * s * .45, x, y);
    ctx.quadraticCurveTo(x + s * .45, y - s * .5 - up * s * .45, x + s, y - s * .15 - up * s * .55);
  }
  ctx.stroke();
}

/* ===== 7. Main loop, replay, adaptive quality ===== */
const title = document.getElementById('title'), btn = document.getElementById('replay');
let cycleT = (parseFloat(params.get('p')) || 0) * CYCLE, simT = 0, last = 0, fade = 1, fadeDir = -1;
let frames = 0, acc = 0, warm = true;
const paused = params.has('pause');

function introTitle() { title.classList.remove('is-intro'); void title.offsetWidth; title.classList.add('is-intro'); }

function replay() {                      // fade to black, restart at night, fade back in
  btn.classList.remove('spin'); void btn.offsetWidth; btn.classList.add('spin');
  fadeDir = 1;
}

function frame(now) {
  requestAnimationFrame(frame);
  if (now - last < 12) return;           // cap ~60fps even on 90/120Hz screens
  const dt = Math.min((now - last) / 1000, .1); last = now;   // clamp so a background tab never makes a jump
  if (!paused) { cycleT += dt; simT += dt; }

  if (fadeDir) {                         // 1 = fading out for replay, -1 = fading in
    fade = clamp(fade + fadeDir * dt / (fadeDir > 0 ? .7 : 1.6));
    if (fade >= 1 && fadeDir > 0) { cycleT = 0; fadeDir = -1; introTitle(); }
    else if (fade <= 0) fadeDir = 0;
  }
  draw((cycleT / CYCLE) % 1, simT);
  if (fade > 0) { ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.fillStyle = css([4, 7, 20], fade); ctx.fillRect(0, 0, cv.width, cv.height); }

  // If frames are slow (older phone), quietly lower the canvas resolution.
  acc += dt * 1000; if (++frames === 60) {
    if (!warm && acc / 60 > 24 && quality > .6) { quality *= .85; build(); }
    warm = false; frames = acc = 0;
  }
}

let resizeTimer;
addEventListener('resize', () => { clearTimeout(resizeTimer); resizeTimer = setTimeout(build, 120); });
btn.addEventListener('click', replay);
addEventListener('keydown', e => { if (e.key === 'r' || e.key === 'R') replay(); });
if (params.has('debug')) window.__firstLight = { get quality() { return quality; }, draw, get size() { return [W, H, S]; } };

build(); introTitle(); requestAnimationFrame(frame);
})();
