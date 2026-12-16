// The bottom bar, as the phone app's: dark glass under a faint gold line, the
// five tabs' icons only, the open one in a gold circle rising over the bar into
// a notch that curves round it. On another tab the circle springs over to it,
// the notch with it.
//
// The bar is drawn twice as wide as itself with the notch in its middle, and
// slid sideways under the circle: both move by a CSS transform, so they slide
// smoothly even while the new tab's page is being drawn.

/** The bar's height, how far the circle rises over it, the circle, the room round it, the shoulders' radius. */
export const BAR = 56;
export const RISE = 15;
export const CIRCLE = 50;
export const GAP = 5;
export const SHOULDER = 10;

/**
 * A circle's arc from where the path is, as cubic Béziers of at most a quarter
 * turn each (the usual fit, off the circle by under 0.03% of it). Angles in
 * degrees, clockwise on the screen from the right.
 */
function arc(cx, cy, r, startDeg, sweepDeg) {
  const n = Math.max(1, Math.ceil(Math.abs(sweepDeg) / 90));
  const step = (sweepDeg / n) * Math.PI / 180;
  const k = (4 / 3) * Math.tan(step / 4);
  let a = startDeg * Math.PI / 180;
  let out = '';
  for (let i = 0; i < n; i++) {
    const b = a + step;
    const [c0, s0, c1, s1] = [Math.cos(a), Math.sin(a), Math.cos(b), Math.sin(b)];
    out += ` C${f(cx + r * (c0 - k * s0))} ${f(cy + r * (s0 + k * c0))} ${f(cx + r * (c1 + k * s1))} ${f(cy + r * (s1 - k * c1))} ${f(cx + r * c1)} ${f(cy + r * s1)}`;
    a = b;
  }
  return out;
}
const f = (x) => +x.toFixed(2);

/**
 * The bar's top edge as an SVG path, at `y` from `left` to `right`: flat, a
 * shoulder (radius `shoulder`) bending down into the notch, the notch's arc
 * (`radius` round the circle's centre `cx`, `y + cy`), a shoulder back up,
 * flat. The pieces meet tangent to each other, so the edge has no corner, and
 * the notch stays `radius` from the circle's centre all round.
 */
export function notchedEdge({ cx, cy, radius, shoulder, left, right, y = 0 }) {
  // Each shoulder's centre is `shoulder` under the edge and radius + shoulder from the notch's
  const dx = Math.sqrt((radius + shoulder) ** 2 - (cy - shoulder) ** 2);
  const tilt = Math.atan2(cy - shoulder, dx) * 180 / Math.PI;
  return `M${f(Math.min(left, cx - dx))} ${f(y)} L${f(cx - dx)} ${f(y)}`
    + arc(cx - dx, y + shoulder, shoulder, -90, 90 + tilt)
    + arc(cx, y + cy, radius, 180 + tilt, -(180 + 2 * tilt))
    + arc(cx + dx, y + shoulder, shoulder, 180 - tilt, 90 + tilt)
    + ` L${f(Math.max(right, cx + dx))} ${f(y)}`;
}

/**
 * A spring (Android's: `damping` 0.68, `stiffness` 400, as the phone app's
 * bar) as a CSS easing, and how long it takes to settle within 0.1%.
 */
export function springEasing(damping = 0.68, stiffness = 400, samples = 48) {
  const w = Math.sqrt(stiffness);
  const wd = w * Math.sqrt(1 - damping * damping);
  const at = (t) => 1 - Math.exp(-damping * w * t) * (Math.cos(wd * t) + (damping * w / wd) * Math.sin(wd * t));
  const time = Math.log(1000) / (damping * w);
  const points = Array.from({ length: samples + 1 }, (_, i) => (i === samples ? 1 : +at((time * i) / samples).toFixed(4)));
  return { duration: Math.round(time * 1000), easing: `linear(${points.join(', ')})` };
}

/**
 * Makes `nav` (a .curved-nav: its .cn-bar svg, its .nav-item links, its
 * .cn-circle) curve round its open tab; `draw(el, i)` draws the i-th tab's
 * icon in the circle. Gives `select(i)`: the i-th tab is open now.
 */
export function curvedNav(nav, draw) {
  const items = [...nav.querySelectorAll('.nav-item')];
  const svg = nav.querySelector('.cn-bar svg');
  const [fill, edge] = svg.querySelectorAll('path');
  const circle = nav.querySelector('.cn-circle');
  const spring = springEasing();
  const smooth = typeof CSS !== 'undefined' && CSS.supports('transition-timing-function', spring.easing);
  nav.style.setProperty('--cn-time', `${spring.duration}ms`);
  if (smooth) nav.style.setProperty('--cn-ease', spring.easing);
  let open = Math.max(0, items.findIndex((a) => a.classList.contains('active')));
  let width = 0;

  // The bar for this width: twice as wide, the notch in the middle (2px down: room for the line)
  const shape = () => {
    width = nav.clientWidth;
    if (!width) return false;
    const top = 2;
    const line = notchedEdge({ cx: width, cy: CIRCLE / 2 - RISE, radius: CIRCLE / 2 + GAP, shoulder: SHOULDER, left: 0, right: 2 * width, y: top });
    svg.setAttribute('width', 2 * width);
    edge.setAttribute('d', line);
    fill.setAttribute('d', `${line} L${2 * width} 400 L0 400 Z`);
    return true;
  };
  const place = (animate) => {
    const item = items[open];
    const x = item.offsetLeft + item.offsetWidth / 2;
    nav.classList.toggle('cn-still', !animate);
    svg.style.transform = `translateX(${x - width}px)`;
    circle.style.transform = `translateX(${x - CIRCLE / 2}px)`;
    items.forEach((a, i) => (i === open ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current')));
  };
  // Drawn again when the bar's width changes (the phone turned, the bar shown again)
  new ResizeObserver(() => { if (shape()) place(false); }).observe(nav);
  if (shape()) place(false);
  draw(circle.querySelector('.ic'), open);
  // The circle is its tab: tapped, the tab's first page again
  circle.addEventListener('click', () => items[open].click());

  return {
    select(i) {
      if (i < 0 || i >= items.length) return;
      const moved = i !== open;
      open = i;
      const ic = circle.querySelector('.ic');
      draw(ic, i);
      // Hidden (the "اقرأ" part): placed when it shows again
      if (!width && !shape()) return;
      place(true);
      if (moved && smooth && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
        ic.animate([{ opacity: 0, transform: 'scale(0.6)' }, { opacity: 1, transform: 'scale(1)' }], { duration: 220, easing: 'ease-out' });
      }
    },
  };
}
