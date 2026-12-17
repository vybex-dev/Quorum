// Research panel: runs an experiment in its own worker, draws the result, offers the CSV and a link that reruns it.
import { experiments } from '../sim/experiments.js';
import { colour } from './render.js';

const $ = (id) => document.getElementById(id);
const PALETTE = ['#56B4E9', '#E69F00', '#009E73', '#CC79A7', '#F0E442', '#D55E00', '#0072B2']; // Okabe-Ito, colour-blind safe
const FONT = '12px system-ui, sans-serif';

const fmt = (v) => (Number.isInteger(v) ? String(v) : Math.abs(v) >= 100 ? v.toFixed(0) : Math.abs(v) >= 10 ? v.toFixed(1) : v.toFixed(2));
const niceMax = (v) => { const p = 10 ** Math.floor(Math.log10(v || 1)); return Math.ceil(v / p * 2) / 2 * p || 1; };

function wrap(ctx, text, width) {
  const lines = [];
  let line = '';
  for (const word of text.split(' ')) {
    if (line && ctx.measureText(`${line} ${word}`).width > width) { lines.push(line); line = word; } else line = line ? `${line} ${word}` : word;
  }
  return [...lines, line];
}

function frame(ctx, W, H, chart, top) {
  ctx.fillStyle = '#111';
  ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = '#fff';
  ctx.font = 'bold 13px system-ui, sans-serif';
  ctx.textAlign = 'left';
  const lines = wrap(ctx, chart.title, W - 40);
  lines.forEach((l, i) => ctx.fillText(l, 20, 20 + i * 16));
  return top + lines.length * 16;
}

function legend(ctx, names, y) {
  ctx.font = FONT;
  let x = 20;
  names.forEach((name, i) => {
    ctx.fillStyle = PALETTE[i % PALETTE.length];
    ctx.fillRect(x, y - 10, 12, 12);
    ctx.fillStyle = '#fff';
    ctx.textAlign = 'left';
    ctx.fillText(name, x + 17, y);
    x += 17 + ctx.measureText(name).width + 18;
  });
}

function axes(ctx, box, max, chart) {
  ctx.font = FONT;
  ctx.textAlign = 'right';
  for (let i = 0; i <= 4; i++) {
    const y = box.y + box.h - (box.h * i) / 4;
    ctx.strokeStyle = '#333';
    ctx.beginPath(); ctx.moveTo(box.x, y); ctx.lineTo(box.x + box.w, y); ctx.stroke();
    ctx.fillStyle = '#ccc';
    ctx.fillText(fmt((max * i) / 4), box.x - 6, y + 4);
  }
  ctx.save();
  ctx.translate(14, box.y + box.h / 2);
  ctx.rotate(-Math.PI / 2);
  ctx.textAlign = 'center';
  ctx.fillText(chart.yLabel || '', 0, 0);
  ctx.restore();
}

function bars(ctx, W, H, chart) {
  const top = frame(ctx, W, H, chart, 24);
  legend(ctx, chart.series.map((s) => s.name), top + 12);
  const box = { x: 64, y: top + 30, w: W - 84, h: H - top - 30 - 50 };
  const max = chart.max ?? niceMax(Math.max(...chart.series.flatMap((s) => s.values), 1e-9));
  axes(ctx, box, max, chart);
  const gw = box.w / chart.groups.length, bw = (gw * 0.82) / chart.series.length;
  chart.groups.forEach((g, gi) => {
    chart.series.forEach((s, si) => {
      const v = s.values[gi], h = (box.h * v) / max, x = box.x + gi * gw + gw * 0.09 + si * bw;
      ctx.fillStyle = PALETTE[si % PALETTE.length];
      ctx.fillRect(x, box.y + box.h - h, bw - 1, h);
      ctx.fillStyle = '#fff'; // the number is on the bar, so colour is never the only cue
      ctx.font = '10px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(fmt(v), x + bw / 2, box.y + box.h - h - 3);
    });
    ctx.font = FONT;
    ctx.fillStyle = '#ccc';
    ctx.textAlign = 'center';
    ctx.fillText(g, box.x + gi * gw + gw / 2, box.y + box.h + 18, gw - 4);
  });
}

function line(ctx, W, H, chart) {
  const top = frame(ctx, W, H, chart, 24);
  legend(ctx, chart.series.map((s) => s.name), top + 12);
  const box = { x: 64, y: top + 30, w: W - 100, h: H - top - 30 - 56 };
  const max = chart.max ?? niceMax(Math.max(...chart.series.flatMap((s) => s.values), 1e-9));
  axes(ctx, box, max, chart);
  const px = (i) => box.x + (chart.xs.length === 1 ? box.w / 2 : (box.w * i) / (chart.xs.length - 1));
  chart.series.forEach((s, si) => {
    ctx.strokeStyle = PALETTE[si % PALETTE.length];
    ctx.lineWidth = 2;
    ctx.setLineDash(si ? [6, 4] : []);
    ctx.beginPath();
    s.values.forEach((v, i) => { const y = box.y + box.h - (box.h * v) / max; if (i) ctx.lineTo(px(i), y); else ctx.moveTo(px(i), y); });
    ctx.stroke();
    ctx.setLineDash([]);
    s.values.forEach((v, i) => {
      const y = box.y + box.h - (box.h * v) / max;
      ctx.fillStyle = PALETTE[si % PALETTE.length];
      ctx.beginPath(); ctx.arc(px(i), y, 4, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#fff'; ctx.font = '10px system-ui, sans-serif'; ctx.textAlign = 'center';
      ctx.fillText(fmt(v), px(i), y - 8);
    });
  });
  ctx.font = FONT; ctx.fillStyle = '#ccc'; ctx.textAlign = 'center';
  chart.xs.forEach((x, i) => ctx.fillText(x, px(i), box.y + box.h + 18));
  ctx.fillText(chart.xLabel || '', box.x + box.w / 2, box.y + box.h + 38);
}

function heatmap(ctx, W, H, chart) {
  const top = frame(ctx, W, H, chart, 30);
  const box = { x: 90, y: top + 8, w: W - 120, h: H - top - 8 - 56 };
  const cw = box.w / chart.xs.length, ch = box.h / chart.ys.length;
  chart.ys.forEach((yl, yi) => {
    chart.xs.forEach((xl, xi) => {
      const v = chart.values[yi][xi];
      ctx.fillStyle = colour(Math.max(0, Math.min(1, v)));
      ctx.fillRect(box.x + xi * cw, box.y + yi * ch, cw - 2, ch - 2);
      ctx.fillStyle = v > 0.6 ? '#000' : '#fff'; // value and phase are written in the cell
      ctx.font = 'bold 13px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(v.toFixed(2), box.x + xi * cw + cw / 2, box.y + yi * ch + ch / 2 - 2);
      ctx.font = '11px system-ui, sans-serif';
      ctx.fillText(chart.words[yi][xi], box.x + xi * cw + cw / 2, box.y + yi * ch + ch / 2 + 14);
    });
    ctx.fillStyle = '#ccc'; ctx.font = FONT; ctx.textAlign = 'right';
    ctx.fillText(yl, box.x - 8, box.y + yi * ch + ch / 2 + 4);
  });
  ctx.fillStyle = '#ccc'; ctx.textAlign = 'center';
  chart.xs.forEach((x, i) => ctx.fillText(x, box.x + i * cw + cw / 2, box.y + box.h + 16));
  ctx.fillText(chart.xLabel, box.x + box.w / 2, box.y + box.h + 36);
  ctx.save(); ctx.translate(14, box.y + box.h / 2); ctx.rotate(-Math.PI / 2); ctx.fillText(chart.yLabel, 0, 0); ctx.restore();
}

export function drawChart(canvas, chart) {
  const ctx = canvas.getContext('2d');
  ({ bars, line, heatmap })[chart.kind](ctx, canvas.width, canvas.height, chart);
}

function fillTable(table, { head, rows }) {
  const make = (tag, cells) => { const tr = document.createElement('tr'); for (const c of cells) { const el = document.createElement(tag); el.textContent = c; tr.append(el); } return tr; };
  const thead = document.createElement('thead'), tbody = document.createElement('tbody');
  thead.append(make('th', head));
  rows.forEach((r) => tbody.append(make('td', r)));
  table.replaceChildren(thead, tbody);
}

export function initResearch(params) {
  experiments.forEach((e) => $('exp').append(new Option(e.title, e.id)));
  let worker = null, csv = '', last = null;
  const find = () => experiments.find((e) => e.id === $('exp').value);
  const settings = () => ({ id: $('exp').value, seeds: Math.max(1, Math.min(50, Math.round(Number($('expSeeds').value) || find().seeds))), prefix: $('expPrefix').value.trim() || 'q' });
  const link = () => { const { id, seeds, prefix } = settings(); return `${location.origin}${location.pathname}?${new URLSearchParams({ experiment: id, seeds, prefix })}`; };
  const pick = () => { $('expQuestion').textContent = find().question; $('expSeeds').value = find().seeds; };
  const stop = () => { worker?.terminate(); worker = null; $('expRun').disabled = false; $('expCancel').hidden = true; $('expProgress').hidden = true; };

  function run() {
    stop();
    const { id, seeds, prefix } = settings();
    $('expRun').disabled = true;
    $('expCancel').hidden = false;
    $('expProgress').hidden = false;
    $('expCsv').disabled = true;
    $('expStatus').textContent = 'Running…';
    $('expLinkText').value = link();
    worker = new Worker(new URL('../research-worker.js', import.meta.url), { type: 'module' });
    worker.onmessage = ({ data }) => {
      if (data.type === 'progress') { $('expProgress').value = data.done / data.total; $('expStatus').textContent = `${data.done} of ${data.total} runs`; return; }
      csv = data.csv; last = { id, seeds, prefix };
      drawChart($('expChart'), data.summary.chart);
      fillTable($('expTable'), data.summary.table);
      $('expHash').textContent = data.fingerprint;
      $('expStatus').textContent = `Done: ${data.runs} runs`;
      $('expCsv').disabled = false;
      stop();
    };
    worker.postMessage({ id, seeds, prefix });
  }

  $('exp').onchange = pick;
  $('expRun').onclick = run;
  $('expCancel').onclick = () => { stop(); $('expStatus').textContent = 'Cancelled'; };
  $('expCsv').onclick = () => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
    a.download = `quorum-${last.id}-${last.prefix}-${last.seeds}.csv`;
    a.click();
    URL.revokeObjectURL(a.href);
  };
  $('expLink').onclick = async () => {
    $('expLinkText').value = link();
    $('expLinkText').select();
    try { await navigator.clipboard.writeText(link()); $('expStatus').textContent = 'Link copied'; } catch { $('expStatus').textContent = 'Copy the link from the box'; }
  };

  pick();
  const wanted = params.get('experiment');
  if (experiments.some((e) => e.id === wanted)) { // a link: set up exactly the run it names, and run it
    $('exp').value = wanted;
    pick();
    if (params.get('seeds')) $('expSeeds').value = params.get('seeds');
    $('expPrefix').value = params.get('prefix') || 'q';
    $('research').open = true;
    run();
  }
}
