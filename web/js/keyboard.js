import {
  ACT,
  MATRIX_COLS,
  MATRIX_KEYS,
  MATRIX_ROWS,
  clampMidi,
  formatChordParts,
  formatChordTooltip,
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
  let customChords = null;
  let dirtySet = new Set();
  let selectedIdx = -1;
  let solfege = false;
  let semitoneShift = 0;
  let includeOctave = mode === 'remap';
  let showControls = true;
  let dragState = null;

  function cleanupDrag() {
    if (!dragState) return;
    dragState.sourceEl?.classList.remove('dragging');
    containerEl.querySelectorAll('.key.drop-target').forEach((k) => k.classList.remove('drop-target'));
    dragState.ghostEl?.remove();
    document.body.classList.remove('key-dragging');
    dragState = null;
  }

  function findDropTargetIdx(x, y, excludeIdx) {
    const hit = document.elementFromPoint(x, y)?.closest('.key');
    if (hit && containerEl.contains(hit) && hit.dataset.keyIdx !== undefined) {
      const idx = parseInt(hit.dataset.keyIdx, 10);
      if (idx !== excludeIdx) return idx;
      return -1;
    }

    let bestIdx = -1;
    let bestDist = Infinity;
    for (let i = 0; i < MATRIX_KEYS; i++) {
      if (i === excludeIdx) continue;
      const k = keyEls[i];
      if (!k) continue;
      const rect = k.getBoundingClientRect();
      if (rect.width === 0) continue;
      const cx = rect.left + rect.width / 2;
      const cy = rect.top + rect.height / 2;
      const dist = Math.hypot(x - cx, y - cy);
      if (dist <= (rect.width / 2) * 1.18 && dist < bestDist) {
        bestDist = dist;
        bestIdx = i;
      }
    }
    return bestIdx;
  }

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

    el.classList.remove(
      'black',
      'fn-key',
      'ctrl-key',
      'empty-key',
      'danger-key',
      'slot-key',
      'cc-key',
      'chord-key',
      'passive-key',
      'ctrl-hidden'
    );

    let chordParts = null;
    if (!entry || entry.type === ACT.NONE) {
      el.classList.add('empty-key');
      el.removeAttribute('title');
    } else if (entry.type === ACT.NOTE) {
      const m = clampMidi(entry.param1 + semitoneShift);
      if (isBlackMidi(m)) el.classList.add('black');
      el.removeAttribute('title');
    } else if (entry.type === ACT.CHORD) {
      el.classList.add('chord-key');
      chordParts = formatChordParts(entry, customChords, { solfege, semitoneShift });
      if (chordParts.rootMidi !== null && isBlackMidi(chordParts.rootMidi)) {
        el.classList.add('black');
      }
      el.title = formatChordTooltip(entry, customChords, { solfege, semitoneShift });
    } else {
      el.removeAttribute('title');
      if (entry.type === ACT.FN) {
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
    }

    if (mode === 'play') {
      const isPassive = !entry || entry.type === ACT.FN || entry.type === ACT.BOOTLOADER || entry.type === ACT.NONE;
      if (isPassive) el.classList.add('passive-key');
      if (isLeftControl && !showControls && entry?.type !== ACT.NOTE && entry?.type !== ACT.CHORD) {
        el.classList.add('ctrl-hidden');
      }
    }

    if (chordParts) {
      el.textContent = '';
      const rootSpan = document.createElement('span');
      rootSpan.className = 'chord-root';
      rootSpan.textContent = chordParts.root;
      const qualSpan = document.createElement('span');
      qualSpan.className = 'chord-quality';
      qualSpan.textContent = chordParts.quality;
      el.append(rootSpan, qualSpan);
    } else {
      el.textContent = formatKeyLabel(entry, { solfege, semitoneShift, includeOctave, customChords });
    }
    el.classList.toggle('selected', mode === 'remap' && idx === selectedIdx);
    el.classList.toggle('dirty', mode === 'remap' && dirtySet.has(idx));
  }

  function createKeyElement(idx, row, col) {
    const el = document.createElement('div');
    el.className = 'key';
    el.dataset.keyIdx = String(idx);
    el.style.animationDelay = `${(col + row) * STAGGER_STEP}s`;

    if (mode === 'remap') {
      el.addEventListener('click', (e) => {
        e.stopPropagation();
        if (e.detail === 0) cbs.onSelect?.(idx);
      });
      el.addEventListener('pointerdown', (e) => {
        if (e.pointerType === 'mouse' && e.button !== 0) return;
        e.stopPropagation();
        e.preventDefault();
        cleanupDrag();
        dragState = {
          pointerId: e.pointerId,
          fromIdx: idx,
          startX: e.clientX,
          startY: e.clientY,
          started: false,
          sourceEl: el,
          ghostEl: null,
          width: 0,
          height: 0,
          hoverIdx: -1
        };
      });
    }

    keyEls[idx] = el;
    return el;
  }

  function build(layerEntries, opts = {}) {
    currentLayer = layerEntries;
    if (opts.customChords !== undefined) customChords = opts.customChords;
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

  function setLayer(layerEntries, nextCustomChords) {
    currentLayer = layerEntries;
    if (nextCustomChords !== undefined) customChords = nextCustomChords;
    refreshAll();
  }

  function setCustomChords(nextCustomChords) {
    customChords = nextCustomChords;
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
  } else if (mode === 'remap') {
    document.addEventListener('pointermove', (e) => {
      if (!dragState || e.pointerId !== dragState.pointerId) return;
      if (e.pointerType === 'mouse' && (e.buttons & 1) === 0) {
        cleanupDrag();
        return;
      }

      if (!dragState.started) {
        if (Math.hypot(e.clientX - dragState.startX, e.clientY - dragState.startY) < 6) return;
        const rect = dragState.sourceEl.getBoundingClientRect();
        const cs = getComputedStyle(dragState.sourceEl);
        const ghost = dragState.sourceEl.cloneNode(true);
        ghost.classList.remove('dragging', 'selected', 'dirty', 'drop-target');
        ghost.classList.add('key-drag-ghost');
        ghost.style.width = `${rect.width}px`;
        ghost.style.height = `${rect.height}px`;
        ghost.style.fontSize = cs.fontSize;
        ghost.style.borderRadius = cs.borderRadius;
        ghost.style.animationDelay = '';
        document.body.appendChild(ghost);

        dragState.started = true;
        dragState.ghostEl = ghost;
        dragState.width = rect.width;
        dragState.height = rect.height;
        dragState.sourceEl.classList.add('dragging');
        document.body.classList.add('key-dragging');
      }

      e.preventDefault();
      dragState.ghostEl.style.transform =
        `translate3d(${e.clientX - dragState.width / 2}px, ${e.clientY - dragState.height / 2}px, 0) scale(1.06)`;

      const nextHover = findDropTargetIdx(e.clientX, e.clientY, dragState.fromIdx);
      if (nextHover !== dragState.hoverIdx) {
        if (dragState.hoverIdx >= 0) {
          keyEls[dragState.hoverIdx]?.classList.remove('drop-target');
        }
        if (nextHover >= 0) {
          keyEls[nextHover]?.classList.add('drop-target');
        }
        dragState.hoverIdx = nextHover;
      }
    });

    const finishRemapPointer = (e) => {
      if (!dragState || (e.type !== 'blur' && e.pointerId !== dragState.pointerId)) return;
      const { fromIdx, started, hoverIdx } = dragState;
      cleanupDrag();

      if (e.type === 'pointerup') {
        if (!started) {
          cbs.onSelect?.(fromIdx);
        } else {
          const swallowClick = (clickEvt) => {
            clickEvt.stopPropagation();
            clickEvt.preventDefault();
          };
          window.addEventListener('click', swallowClick, { capture: true, once: true });
          setTimeout(() => window.removeEventListener('click', swallowClick, { capture: true }), 50);

          if (hoverIdx >= 0 && hoverIdx !== fromIdx) {
            cbs.onSwap?.(fromIdx, hoverIdx);
          }
        }
      }
    };

    document.addEventListener('pointerup', finishRemapPointer);
    document.addEventListener('pointercancel', finishRemapPointer);
    window.addEventListener('blur', finishRemapPointer);
  }

  return {
    build,
    setCallbacks,
    setLayer,
    setCustomChords,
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
