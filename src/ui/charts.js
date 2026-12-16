// Small line charts. One y-axis each; series are told apart by label and line style, not colour alone.
const W = 340, H = 120, LEFT = 44, RIGHT = 8, TOP = 8, BOTTOM = 18;
const COLOURS = ['#3987e5', '#d95926'];
const DASHES = [[], [6, 4]];

const CHARTS = [
  { title: 'Mean committed level: west (solid) and east (dashed)', series: (law) => [(s) => s.laws[law].west, (s) => s.laws[law].east], max: (levels) => levels - 1 },
  { title: 'Distinct committed values', series: (law) => [(s) => s.laws[law].distinct] },
  { title: 'Spatial domains', series: (law) => [(s) => s.laws[law].domains] },
  { title: 'Belief entropy (bits)', series: (law) => [(s) => s.laws[law].entropy], max: (levels) => Math.log2(levels) },
  { title: 'Total rift length (units)', series: () => [(s) => s.riftLength] },
  { title: 'Flip rate (share of values per vote)', series: () => [(s) => s.flipRate] },
  { title: 'Number of groups', series: () => [(s) => s.groups] },
  { title: 'Largest group (agents)', series: () => [(s) => s.largestGroup] },
  { title: 'Availability (share able to commit)', series: () => [(s) => s.availability], max: 1 },
];

const format = (v) => (v >= 100 ? Math.round(v).toString() : Number(v.toFixed(v < 1 ? 3 : 1)).toString());

export function createCharts(container) {
  return CHARTS.map((spec) => {
    const figure = document.createElement('figure');
    const caption = document.createElement('figcaption');
    const canvas = document.createElement('canvas');
    canvas.width = W * 2;
    canvas.height = H * 2;
    figure.append(caption, canvas);
    container.append(figure);
    const chart = { spec, caption, canvas, hover: null };
    canvas.onpointermove = (e) => { const box = canvas.getBoundingClientRect(); chart.hover = (e.clientX - box.left) / box.width * W; };
    canvas.onpointerleave = () => { chart.hover = null; };
    return chart;
  });
}

export function drawCharts(charts, samples, law, levels) {
  for (const { spec, caption, canvas, hover } of charts) {
    const ctx = canvas.getContext('2d');
    ctx.setTransform(2, 0, 0, 2, 0, 0);
    ctx.clearRect(0, 0, W, H);
    const series = spec.series(law).map((get) => samples.map(get));
    const fixed = typeof spec.max === 'function' ? spec.max(levels) : spec.max;
    const max = fixed ?? Math.max(1e-6, ...series.flat()) * 1.1;
    const first = samples[0]?.tick ?? 0, last = samples.at(-1)?.tick ?? 1;
    const px = (tick) => LEFT + ((tick - first) / Math.max(1, last - first)) * (W - LEFT - RIGHT);
    const py = (v) => TOP + (1 - v / max) * (H - TOP - BOTTOM);

    ctx.strokeStyle = '#333';
    ctx.fillStyle = '#aaa';
    ctx.lineWidth = 1;
    ctx.font = '11px system-ui, sans-serif';
    ctx.textAlign = 'right';
    for (const v of [0, max / 2, max]) {
      ctx.beginPath(); ctx.moveTo(LEFT, py(v)); ctx.lineTo(W - RIGHT, py(v)); ctx.stroke();
      ctx.fillText(format(v), LEFT - 6, py(v) + 4);
    }
    ctx.textAlign = 'left';
    ctx.fillText(`tick ${first}`, LEFT, H - 4);
    ctx.textAlign = 'right';
    ctx.fillText(`${last}`, W - RIGHT, H - 4);

    ctx.lineWidth = 2;
    series.forEach((values, n) => {
      ctx.strokeStyle = COLOURS[n];
      ctx.setLineDash(DASHES[n]);
      ctx.beginPath();
      values.forEach((v, i) => ctx.lineTo(px(samples[i].tick), py(v)));
      ctx.stroke();
    });
    ctx.setLineDash([]);

    let at = samples.length - 1;
    if (hover !== null && samples.length) {
      at = samples.reduce((best, s, i) => (Math.abs(px(s.tick) - hover) < Math.abs(px(samples[best].tick) - hover) ? i : best), 0);
      ctx.strokeStyle = '#888';
      ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(px(samples[at].tick), TOP); ctx.lineTo(px(samples[at].tick), H - BOTTOM); ctx.stroke();
    }
    const reading = at >= 0 ? series.map((v) => format(v[at])).join(' / ') : '–';
    caption.textContent = `${spec.title}: ${reading}${hover !== null && at >= 0 ? ` at tick ${samples[at].tick}` : ''}`;
  }
}
