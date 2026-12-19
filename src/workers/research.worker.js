// Runs one experiment off the main thread and reports progress. Nothing here touches a clock or the DOM.
import { runExperiment } from '../sim/experiments.js';
import { fingerprint } from '../sim/csv.js';

onmessage = ({ data }) => {
  const { id, seeds, prefix } = data;
  const { csv, rows, summary } = runExperiment(id, { seeds, prefix }, (done, total) => postMessage({ type: 'progress', done, total }));
  postMessage({ type: 'done', id, csv, runs: rows.length, summary, fingerprint: fingerprint(csv) });
};
