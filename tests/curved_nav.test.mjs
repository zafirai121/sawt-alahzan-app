// The bottom bar's notch and spring (src/curved_nav.js)
import test from 'node:test';
import assert from 'node:assert/strict';
import { notchedEdge, springEasing, CIRCLE, GAP, RISE, SHOULDER } from '../src/curved_nav.js';

// The bar as the app draws it, 375px wide
const W = 375;
const geo = { cx: W, cy: CIRCLE / 2 - RISE, radius: CIRCLE / 2 + GAP, shoulder: SHOULDER, left: 0, right: 2 * W, y: 2 };

/** The path's segments: [{from, c1, c2, to}] for curves, lines with c1 = c2 = null. */
function segments(d) {
  const tokens = d.match(/[MLC]|-?\d+(\.\d+)?/g);
  const out = [];
  let at = null;
  for (let i = 0; i < tokens.length;) {
    const cmd = tokens[i++];
    const n = cmd === 'C' ? 6 : 2;
    const v = tokens.slice(i, i + n).map(Number);
    i += n;
    if (cmd === 'M') { at = v; continue; }
    if (cmd === 'L') out.push({ from: at, c1: null, c2: null, to: v });
    else out.push({ from: at, c1: v.slice(0, 2), c2: v.slice(2, 4), to: v.slice(4, 6) });
    at = out[out.length - 1].to;
  }
  return out;
}
const bezier = ({ from, c1, c2, to }, t) => [0, 1].map((k) => {
  const u = 1 - t;
  return u * u * u * from[k] + 3 * u * u * t * c1[k] + 3 * u * t * t * c2[k] + t * t * t * to[k];
});
const dir = (a, b) => { const l = Math.hypot(b[0] - a[0], b[1] - a[1]); return [(b[0] - a[0]) / l, (b[1] - a[1]) / l]; };

test('the edge runs the whole bar, flat at its ends', () => {
  const s = segments(notchedEdge(geo));
  assert.deepEqual(s[0].from, [0, 2]);
  assert.deepEqual(s.at(-1).to, [2 * W, 2]);
  assert.equal(s[0].c1, null);
  assert.equal(s.at(-1).c1, null);
});

test('the edge has no corner: each piece leaves the way the last one came in', () => {
  const s = segments(notchedEdge(geo));
  for (let i = 1; i < s.length; i++) {
    const inn = s[i - 1].c2 ? dir(s[i - 1].c2, s[i - 1].to) : dir(s[i - 1].from, s[i - 1].to);
    const out = s[i].c1 ? dir(s[i].from, s[i].c1) : dir(s[i].from, s[i].to);
    assert.ok(Math.abs(inn[0] - out[0]) < 0.02 && Math.abs(inn[1] - out[1]) < 0.02, `corner at ${s[i].from}`);
  }
});

test('the notch keeps the same room all round the circle', () => {
  const s = segments(notchedEdge(geo));
  const c = [geo.cx, geo.y + geo.cy];
  // The notch: the curves whose points are all radius from the circle's centre
  const notch = s.filter((g) => g.c1 && [0, 0.5, 1].every((t) => Math.abs(Math.hypot(...bezier(g, t).map((v, k) => v - c[k])) - geo.radius) < 0.05));
  assert.ok(notch.length >= 2, 'the notch is drawn');
  for (const g of notch) {
    for (let t = 0; t <= 1; t += 0.05) {
      const r = Math.hypot(...bezier(g, t).map((v, k) => v - c[k]));
      assert.ok(Math.abs(r - geo.radius) < 0.05, `off the circle by ${r - geo.radius}`);
    }
  }
  // Its deepest point: the gap under the circle
  const deepest = Math.max(...notch.flatMap((g) => [0, 0.25, 0.5, 0.75, 1].map((t) => bezier(g, t)[1])));
  assert.ok(Math.abs(deepest - (c[1] + CIRCLE / 2) - GAP) < 0.05);
  // Nothing of the edge comes into that room
  for (const g of s.filter((x) => x.c1)) {
    for (let t = 0; t <= 1; t += 0.05) {
      assert.ok(Math.hypot(...bezier(g, t).map((v, k) => v - c[k])) > geo.radius - 0.05);
    }
  }
});

test('the spring starts still, overshoots a little and settles', () => {
  const { duration, easing } = springEasing();
  const points = easing.slice('linear('.length, -1).split(', ').map(Number);
  assert.equal(points[0], 0);
  assert.equal(points.at(-1), 1);
  assert.ok(Math.max(...points) > 1 && Math.max(...points) < 1.1, 'a light bounce');
  assert.ok(duration > 400 && duration < 600);
});
