// The page's shared state. Every UI module reads and writes this one object, so there are no hidden globals.

// The URL the page was opened with (?seed=..., ?scenario=..., ?u=... and so on). Read once at load.
export const params = new URLSearchParams(location.search);

export const state = {
  // Static facts about the current universe, sent once by the worker in its 'init' message:
  // agent positions, links, the field, the config, the scenario. null while a new universe is loading.
  scene: null,

  // The latest 'frame' message: what changes every tick (beliefs, committed values, balls, rifts...).
  frame: null,

  paused: false,

  // What the map shows. `law` is an index into LAWS; the rest are the "Map layers" checkboxes.
  view: { law: 0, links: false, numbers: false, rifts: true, sight: false, size: false },

  // Big worlds send their expensive parts only when they change, so the last copies are kept here
  // and merged into every frame (see onFrame in messages.js).
  cache: { rifts: null, move: null, samples: [] },
};
