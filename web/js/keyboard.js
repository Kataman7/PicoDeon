import {
  ACT,
  MATRIX_COLS,
  MATRIX_KEYS,
  MATRIX_ROWS,
  clampMidi,
  formatKeyLabel,
  isBlackMidi
} from './notes.js';

const STAGGER_STEP = 0.025;

export function createKeyboardView(containerEl, options = {}) {
  const mode = options.mode || 'play'; // 'play' | 'remap'
  const keyEls = new Array(MATRIX_KEYS);
  const activePointers = new Map(); // pointerId -> keyIdx
  const activeCounts = new Uint8Array(MATRIX_KEYS);

  let currentLayer = null;
  let dirtySet = new Set();
  let selectedIdx = -1;
  let solfege = false;
  let semitoneShift = 0;
  let includeOctave = mode === 'remap';
  let showControls = true;
  let dragSourceIdx = -1;

  let cbs = {
    onKeyDown: null,
    onKeyUp: null,
    onSelect: null,
    onSwap: null
  };

  function setCallbacks(next) {
    cbs = { ...cbs, ...next };
  }

  function updateKeyAppearance(idx) {
    const el = keyEls[idx];
    if (!el || !currentLayer) return;

    const entry = currentLayer[idx];
    const row = Math.floor(idx / MATRIX_COLS);
    const col = idx % MATRIX_COLS;
    const isLeftControl = col === 0 && (row === 0 || row === 2 || row === 4);

    el.classList.remove('black', 'fn-key', 'ctrl-key', 'empty-key', 'danger-key', 'slot-key', 'cc-key', 'passive-key', 'ctrl-hidden');

    if (!entry || entry.type === ACT.NONE) {
      el.classList.add('empty-key');
    } else if (entry.type === ACT.NOTE) {
      const m = clampMidi(entry.param1 + semitoneShift);
      if (isBlackMidi(m)) el.classList.add('black');
    } else if (entry.type === ACT.FN) {
      el.classList.add('fn-key', 'ctrl-key');
    } else if (entry.type === ACT.BOOTLOADER) {
      el.classList.add('danger-key', 'ctrl-key');
    } else if (entry.type === ACT.SLOT_SET || entry.type === ACT.SLOT_NEXT) {
      el.classList.add('slot-key', 'ctrl-key');
    } else if (entry.type === ACT.MIDI_CC) {
      el.classList.add('cc-key', 'ctrl-key');
    } else {
      el.classList.add('ctrl-key');
    }

    if (mode === 'play') {
      const isPassive = !entry || entry.type === ACT.FN || entry.type === ACT.BOOTLOADER || entry.type === ACT.NONE;
      if (isPassive) el.classList.add('passive-key');
      if (isLeftControl && !showControls && entry?.type !== ACT.NOTE) {
        el.classList.add('ctrl-hidden');
      }
    }

    el.textContent = formatKeyLabel(entry, { solfege, semitoneShift, includeOctave });
    el.classList.toggle('selected', mode === 'remap' && idx === selectedIdx);
    el.classList.toggle('dirty', mode === 'remap' && dirtySet.has(idx));
  }

  function createKeyElement(idx, row, col) {
    const el = document.createElement('div');
    el.className = 'key';
    el.dataset.keyIdx = String(idx);
    el.style.animationDelay = `${(col + row) * STAGGER_STEP}s`;

    if (mode === 'remap') {
      el.draggable = true;
      el.addEventListener('click', (e) => {
        e.stopPropagation();
        cbs.onSelect?.(idx);
      });
      el.addEventListener('dragstart', (e) => {
        dragSourceIdx = idx;
        el.classList.add('dragging');
        e.dataTransfer?.setData('text/plain', String(idx));
        if (e.dataTransfer) e.dataTransfer.effectAllowed = 'move';
      });
      el.addEventListener('dragend', () => {
        el.classList.remove('dragging');
        dragSourceIdx = -1;
        containerEl.querySelectorAll('.key.drop-target').forEach((k) => k.classList.remove('drop-target'));
      });
      el.addEventListener('dragover', (e) => {
        if (dragSourceIdx >= 0 && dragSourceIdx !== idx) {
          e.preventDefault();
          el.classList.add('drop-target');
        }
      });
      el.addEventListener('dragleave', () => {
        el.classList.remove('drop-target');
      });
      el.addEventListener('drop', (e) => {
        e.preventDefault();
        el.classList.remove('drop-target');
        const from = dragSourceIdx >= 0 ? dragSourceIdx : parseInt(e.dataTransfer?.getData('text/plain') || '-1', 10);
        if (from >= 0 && from !== idx) {
          cbs.onSwap?.(from, idx);
        }
      });
    }

    keyEls[idx] = el;
    return el;
  }

  function build(layerEntries, opts = {}) {
    currentLayer = layerEntries;
    if (opts.solfege !== undefined) solfege = opts.solfege;
    if (opts.semitoneShift !== undefined) semitoneShift = opts.semitoneShift;
    if (opts.showControls !== undefined) showControls = opts.showControls;
    if (opts.includeOctave !== undefined) includeOctave = opts.includeOctave;

    containerEl.innerHTML = '';
    activePointers.clear();
    activeCounts.fill(0);

    const ctrlCol = document.createElement('div');
    ctrlCol.className = 'keyboard-ctrl-col';
    for (const r of [0, 2, 4]) {
      ctrlCol.appendChild(createKeyElement(r * MATRIX_COLS, r, 0));
    }
    containerEl.appendChild(ctrlCol);

    const musicGrid = document.createElement('div');
    musicGrid.className = 'keyboard-music-grid';
    for (let r = 0; r < MATRIX_ROWS; r++) {
      const rowEl = document.createElement('div');
      rowEl.className = `keyboard-row r${r + 1}`;
      const startCol = (r === 0 || r === 2 || r === 4) ? 1 : 0;
      for (let c = startCol; c < MATRIX_COLS; c++) {
        rowEl.appendChild(createKeyElement(r * MATRIX_COLS + c, r, c));
      }
      musicGrid.appendChild(rowEl);
    }
    containerEl.appendChild(musicGrid);

    refreshAll();
    updateControlVisibility();
  }

  function updateControlVisibility() {
    containerEl.classList.toggle('hide-left-controls', mode === 'play');
  }

  function refreshAll() {
    for (let i = 0; i < MATRIX_KEYS; i++) {
      updateKeyAppearance(i);
    }
  }

  function setLayer(layerEntries) {
    currentLayer = layerEntries;
    refreshAll();
  }

  function setNotation({ solfege: nextSolfege, semitoneShift: nextShift, includeOctave: nextOct } = {}) {
    if (nextSolfege !== undefined) solfege = nextSolfege;
    if (nextShift !== undefined) semitoneShift = nextShift;
    if (nextOct !== undefined) includeOctave = nextOct;
    refreshAll();
  }

  function setShowControls(show) {
    showControls = Boolean(show);
    updateControlVisibility();
    refreshAll();
  }

  function setSelected(idx) {
    const prev = selectedIdx;
    selectedIdx = idx;
    if (prev >= 0 && prev < MATRIX_KEYS) updateKeyAppearance(prev);
    if (idx >= 0 && idx < MATRIX_KEYS) updateKeyAppearance(idx);
  }

  function setDirtySet(set) {
    dirtySet = set || new Set();
    refreshAll();
  }

  function highlightKeyOn(idx) {
    if (idx < 0 || idx >= MATRIX_KEYS) return;
    activeCounts[idx]++;
    keyEls[idx]?.classList.add('active');
  }

  function highlightKeyOff(idx) {
    if (idx < 0 || idx >= MATRIX_KEYS) return;
    if (activeCounts[idx] > 0) activeCounts[idx]--;
    if (activeCounts[idx] === 0) {
      keyEls[idx]?.classList.remove('active');
    }
  }

  function findIndicesForMidi(midi) {
    const matches = [];
    if (!currentLayer) return matches;
    for (let i = 0; i < MATRIX_KEYS; i++) {
      const e = currentLayer[i];
      if (e && e.type === ACT.NOTE && clampMidi(e.param1 + semitoneShift) === midi) {
        matches.push(i);
      }
    }
    return matches;
  }

  function highlightMidiOn(midi) {
    for (const idx of findIndicesForMidi(midi)) {
      highlightKeyOn(idx);
    }
  }

  function highlightMidiOff(midi) {
    for (const idx of findIndicesForMidi(midi)) {
      highlightKeyOff(idx);
    }
  }

  function clearAllHighlights() {
    activePointers.clear();
    activeCounts.fill(0);
    for (let i = 0; i < MATRIX_KEYS; i++) {
      keyEls[i]?.classList.remove('active');
    }
  }

  if (mode === 'play') {
    const stage = containerEl.parentElement || containerEl;

    const keyIdxAtPoint = (x, y) => {
      const el = document.elementFromPoint(x, y);
      const key = el?.closest('.key');
      if (!key || !containerEl.contains(key) || key.dataset.keyIdx === undefined || key.classList.contains('passive-key')) return null;
      return parseInt(key.dataset.keyIdx, 10);
    };

    const endPointer = (e) => {
      if (!activePointers.has(e.pointerId)) return;
      const prevIdx = activePointers.get(e.pointerId);
      if (prevIdx !== null) cbs.onKeyUp?.(prevIdx, `ptr:${e.pointerId}`);
      activePointers.delete(e.pointerId);
    };

    const releaseAllPointers = () => {
      for (const [pointerId, prevIdx] of activePointers.entries()) {
        if (prevIdx !== null) cbs.onKeyUp?.(prevIdx, `ptr:${pointerId}`);
      }
      activePointers.clear();
    };

    stage.addEventListener('pointerdown', (e) => {
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      e.preventDefault();
      const idx = keyIdxAtPoint(e.clientX, e.clientY);
      activePointers.set(e.pointerId, idx);
      if (idx !== null) cbs.onKeyDown?.(idx, `ptr:${e.pointerId}`);
    });

    containerEl.addEventListener('contextmenu', (e) => e.preventDefault());

    document.addEventListener('pointermove', (e) => {
      if (!activePointers.has(e.pointerId)) return;
      if (e.pointerType === 'mouse' && (e.buttons & 1) === 0) {
        endPointer(e);
        return;
      }
      e.preventDefault();
      const prevIdx = activePointers.get(e.pointerId);
      const nextIdx = keyIdxAtPoint(e.clientX, e.clientY);
      if (nextIdx !== prevIdx) {
        if (prevIdx !== null) cbs.onKeyUp?.(prevIdx, `ptr:${e.pointerId}`);
        if (nextIdx !== null) cbs.onKeyDown?.(nextIdx, `ptr:${e.pointerId}`);
        activePointers.set(e.pointerId, nextIdx);
      }
    });

    document.addEventListener('pointerup', endPointer);
    document.addEventListener('pointercancel', endPointer);
    window.addEventListener('blur', releaseAllPointers);
  }

  return {
    build,
    setCallbacks,
    setLayer,
    setNotation,
    setShowControls,
    setSelected,
    setDirtySet,
    highlightKeyOn,
    highlightKeyOff,
    highlightMidiOn,
    highlightMidiOff,
    clearAllHighlights
  };
}
