/**
 * Centralized, togglable observational Debug Class for runtime observability and AI diagnostics.
 * Strictly observational: records read-only telemetry events and snapshots. Never mutates gameplay state.
 */

export class GameDebugSystem {
  constructor(options = {}) {
    this.enabled = !!options.enabled;
    this.maxEntriesPerCategory = options.maxEntriesPerCategory || 100;
    this.categories = {
      COMBAT: [],
      AI: [],
      SPAWN: [],
      LOADOUT: [],
      EDITOR: [],
      PACK: [],
    };
  }

  setEnabled(val) {
    this.enabled = !!val;
  }

  log(category, eventName, payload = {}) {
    if (!this.enabled) return;
    const cat = this.categories[category] || (this.categories[category] = []);
    const entry = {
      timestamp: Date.now(),
      category,
      eventName,
      payload: JSON.parse(JSON.stringify(payload || {})),
    };
    cat.push(entry);
    if (cat.length > this.maxEntriesPerCategory) {
      cat.shift();
    }
  }

  getSnapshot(category) {
    if (category) {
      return JSON.parse(JSON.stringify(this.categories[category] || []));
    }
    const snapshot = {};
    const keys = Object.keys(this.categories);
    for (let i = 0; i < keys.length; i++) {
      snapshot[keys[i]] = JSON.parse(JSON.stringify(this.categories[keys[i]]));
    }
    return snapshot;
  }

  clear(category) {
    if (category && this.categories[category]) {
      this.categories[category] = [];
    } else {
      const keys = Object.keys(this.categories);
      for (let i = 0; i < keys.length; i++) {
        this.categories[keys[i]] = [];
      }
    }
  }
}

export const gameDebug = new GameDebugSystem({ enabled: true, maxEntriesPerCategory: 150 });
