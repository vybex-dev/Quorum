// CSV text for experiment rows and for the live metrics. Numbers are written as they are, text is quoted when needed.
const cell = (v) => {
  if (v === undefined || v === null) return '';
  const s = String(v);
  return /[",\n]/.test(s) ? `"${s.replaceAll('"', '""')}"` : s;
};

export function toCsv(rows, columns = rows.length ? Object.keys(rows[0]) : []) {
  return [columns.join(','), ...rows.map((r) => columns.map((c) => cell(r[c])).join(','))].join('\n') + '\n';
}

// One row per metrics sample, with each law's figures in its own columns.
export function samplesToCsv(samples, lawIds) {
  const rows = samples.map((s) => {
    const row = {
      tick: s.tick, step: s.step, flips: s.flips, flip_rate: s.flipRate, rift_length: s.riftLength,
      groups: s.groups, largest_group: s.largestGroup, availability: s.availability,
    };
    s.laws.forEach((l, i) => {
      for (const key of ['distinct', 'entropy', 'domains', 'west', 'east']) row[`${lawIds[i]}_${key}`] = l[key];
    });
    return row;
  });
  return toCsv(rows);
}

// FNV-1a of the text, so two people can check that they produced the same file.
export function fingerprint(text) {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193) >>> 0;
  return h.toString(16).padStart(8, '0');
}
