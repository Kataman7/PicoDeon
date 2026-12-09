import {
  ACT,
  CHORD_CUSTOM_BASE,
  CHORD_MAX_NOTES,
  CHORD_MAX_OFFSETS,
  CHORD_PRESET,
  CHORD_PRESET_META,
  MATRIX_COLS,
  MATRIX_KEYS,
  MAX_CUSTOM_CHORDS,
  NUM_SLOTS,
  autoFillRow,
  cloneCustomChords,
  cloneEntry,
  cloneLayer,
  cloneSlot,
  createDefaultSlot,
  createEmptyCustomChords,
  entriesEqual,
  formatKeyLabel,
  isBlackMidi,
  matchBuiltInChord,
  midiToFullName,
  mirrorLayer,
  resolveChordNotes,
  transposeLayer
} from './notes.js';
import {
  CMD,
  encodeChordsPayload,
  encodeLayerPayload
} from './protocol.js';
import { createKeyboardView } from './keyboard.js';

const PIANO_OCTAVE_MIN = 0;
const PIANO_OCTAVE_MAX_3OCT = 6;
const PIANO_OCTAVE_MAX_2OCT = 7;

const CHORD_PRESET_BTNS = [
  { id: CHORD_PRESET.MAJ, label: 'Maj' },
  { id: CHORD_PRESET.MIN, label: 'Min' },
  { id: CHORD_PRESET.DOM7, label: '7' },
  { id: CHORD_PRESET.MAJ7, label: 'M7' },
  { id: CHORD_PRESET.MIN7, label: 'm7' },
  { id: CHORD_PRESET.DIM7, label: 'Dim7' },
  { id: CHORD_PRESET.SUS4, label: 'Sus4' },
  { id: CHORD_PRESET.POWER5, label: '5' },
  { id: CHORD_PRESET.OCTAVE, label: 'Oct' }
];

export function createRemapStudio({
  rootEl,
  midiClient,
  audioEngine,
  onSlotsChanged,
  onCustomChordsChanged,
  onActiveSlotChanged,
  onStatus
}) {
  let slots = [];
  let flashSnapshot = [];
  let customChords = createEmptyCustomChords();
  let flashCustomChords = createEmptyCustomChords();
  let protocolVersion = 2;
  let activeSlot = 0;
  let activeLayer = 0;
  let selectedIdx = -1;
  let activeDockTab = 'note';
  let activeChordMode = 'preset'; // 'preset' | 'custom'
  let activeChordPreset = CHORD_PRESET.MAJ;
  let pianoBaseOctave = 3;
  let chordPianoBaseOctave = 3;
  let autoAdvance = true;
  let solfege = false;
  let hardwareConnected = false;
  let swapMode = false;
  let autoSaveTimer = null;
  let pendingFlashSave = false;
  const pianoAnimTimers = new WeakMap();

  const compactPhoneQuery = window.matchMedia('(max-height: 540px), (max-width: 760px)');

  function getPianoOctaveSpan() {
    return compactPhoneQuery.matches ? 2 : 3;
  }

  function getPianoMaxBaseOctave() {
    return getPianoOctaveSpan() === 2 ? PIANO_OCTAVE_MAX_2OCT : PIANO_OCTAVE_MAX_3OCT;
  }

  const undoStack = [];
  const redoStack = [];

  const els = {
    slotTabs: rootEl.querySelector('#remapSlotTabs'),
    slotSelect: rootEl.querySelector('#remapSlotSelect'),
    layerBtns: rootEl.querySelectorAll('[data-remap-layer]'),
    fnLiveBadge: rootEl.querySelector('#remapFnLiveBadge'),
    btnSwap: rootEl.querySelector('#btnRemapSwap'),
    btnUndo: rootEl.querySelector('#btnRemapUndo'),
    btnRevert: rootEl.querySelector('#btnRemapRevert'),
    btnResetSlot: rootEl.querySelector('#btnRemapResetSlot'),
    keyboardContainer: rootEl.querySelector('#remapKeyboard'),
    dock: rootEl.querySelector('.remap-dock'),
    idleHint: rootEl.querySelector('#remapIdleHint'),
    editorArea: rootEl.querySelector('#remapEditorArea'),
    dockTabs: rootEl.querySelectorAll('[data-dock-tab]'),
    dockPanels: rootEl.querySelectorAll('[data-dock-panel]'),
    selectedBadge: rootEl.querySelector('#remapSelectedBadge'),
    btnCloseDock: rootEl.querySelector('#btnRemapCloseDock'),
    autoAdvanceToggle: rootEl.querySelector('#remapAutoAdvance'),
    pianoKeys: rootEl.querySelector('#remapPianoKeys'),
    pianoOctLabel: rootEl.querySelector('#remapPianoOctLabel'),
    btnPianoOctDown: rootEl.querySelector('#btnPianoOctDown'),
    btnPianoOctUp: rootEl.querySelector('#btnPianoOctUp'),
    chordPresets: rootEl.querySelector('#remapChordPresets'),
    btnChordPreview: rootEl.querySelector('#btnChordPreview'),
    btnChordClear: rootEl.querySelector('#btnChordClear'),
    btnChordOctDown: rootEl.querySelector('#btnChordOctDown'),
    chordOctLabel: rootEl.querySelector('#remapChordOctLabel'),
    btnChordOctUp: rootEl.querySelector('#btnChordOctUp'),
    chordPianoKeys: rootEl.querySelector('#remapChordPianoKeys'),
    actionTiles: rootEl.querySelector('#remapActionTiles'),
    ccNumberSelect: rootEl.querySelector('#remapCcNumber'),
    ccValueInput: rootEl.querySelector('#remapCcValue'),
    btnAssignCc: rootEl.querySelector('#btnRemapAssignCc'),
    fillStepSelect: rootEl.querySelector('#remapFillStep'),
    btnFillRow: rootEl.querySelector('#btnRemapFillRow'),
    btnTransposeDown: rootEl.querySelector('#btnRemapTrDown'),
    btnTransposeUp: rootEl.querySelector('#btnRemapTrUp'),
    btnOctaveDown: rootEl.querySelector('#btnRemapOctDown'),
    btnOctaveUp: rootEl.querySelector('#btnRemapOctUp'),
    btnMirror: rootEl.querySelector('#btnRemapMirror'),
    btnClearSlot: rootEl.querySelector('#btnRemapClearSlot')
  };

  const kbd = createKeyboardView(els.keyboardContainer, { mode: 'remap' });

  function currentLayerEntries() {
    return slots[activeSlot]?.layers[activeLayer] || [];
  }

  function computeDirtySet() {
    const dirty = new Set();
    const live = slots[activeSlot]?.layers[activeLayer];
    const saved = flashSnapshot[activeSlot]?.layers[activeLayer];
    if (!live || !saved) return dirty;
    for (let i = 0; i < MATRIX_KEYS; i++) {
      if (!entriesEqual(live[i], saved[i])) dirty.add(i);
    }
    return dirty;
  }

  function slotDiffersFrom(slotIdx, refSlot) {
    const live = slots[slotIdx];
    if (!live || !refSlot) return false;
    for (let l = 0; l < 2; l++) {
      for (let i = 0; i < MATRIX_KEYS; i++) {
        if (!entriesEqual(live.layers[l][i], refSlot.layers[l][i])) return true;
      }
    }
    return false;
  }

  function slotDiffersFromFactory(slotIdx) {
    return slotDiffersFrom(slotIdx, createDefaultSlot(slotIdx));
  }

  function captureSnapshot(slot, layer, fullSlot, label) {
    const chordsSnap = cloneCustomChords(customChords);
    if (fullSlot) {
      return {
        slot,
        fullSlot: true,
        layers: [
          cloneLayer(slots[slot].layers[0]),
          cloneLayer(slots[slot].layers[1])
        ],
        customChords: chordsSnap,
        label
      };
    }
    return {
      slot,
      layer,
      entries: cloneLayer(slots[slot].layers[layer]),
      customChords: chordsSnap,
      label
    };
  }

  function pushUndo(label = 'edit', fullSlot = false) {
    undoStack.push(captureSnapshot(activeSlot, activeLayer, fullSlot, label));
    if (undoStack.length > 50) undoStack.shift();
    redoStack.length = 0;
    updateToolbarState();
  }

  function customChordsEqual(a, b) {
    for (let i = 0; i < MAX_CUSTOM_CHORDS; i++) {
      for (let j = 0; j < CHORD_MAX_OFFSETS; j++) {
        if ((a?.[i]?.[j] ?? 0) !== (b?.[i]?.[j] ?? 0)) return false;
      }
    }
    return true;
  }

  function isCustomChordReferenced(customIdx, ignorePos = null) {
    const targetParam2 = CHORD_CUSTOM_BASE + customIdx;
    for (let s = 0; s < slots.length; s++) {
      for (let l = 0; l < 2; l++) {
        for (let i = 0; i < MATRIX_KEYS; i++) {
          if (ignorePos && ignorePos.slot === s && ignorePos.layer === l && ignorePos.idx === i) continue;
          const e = slots[s]?.layers[l]?.[i];
          if (e?.type === ACT.CHORD && e.param2 === targetParam2) return true;
        }
      }
    }
    return false;
  }

  function pruneUnusedCustomChords() {
    let changed = false;
    for (let i = 0; i < MAX_CUSTOM_CHORDS; i++) {
      const hasVal = customChords[i].some((v) => v !== 0);
      if (hasVal && !isCustomChordReferenced(i)) {
        customChords[i].fill(0);
        changed = true;
      }
    }
    return changed;
  }

  function allocateCustomChord(offsets, ignorePos = null) {
    const norm = Array.from({ length: CHORD_MAX_OFFSETS }, (_, j) => offsets[j] ?? 0);
    for (let i = 0; i < MAX_CUSTOM_CHORDS; i++) {
      if (customChords[i].every((v, j) => v === norm[j])) {
        return CHORD_CUSTOM_BASE + i;
      }
    }
    for (let i = 0; i < MAX_CUSTOM_CHORDS; i++) {
      if (!isCustomChordReferenced(i, ignorePos)) {
        customChords[i] = norm;
        return CHORD_CUSTOM_BASE + i;
      }
    }
    return -1;
  }

  function applyUndoRedo(fromStack, toStack) {
    if (fromStack.length === 0) return;
    const snap = fromStack.pop();
    toStack.push(captureSnapshot(snap.slot, snap.layer, snap.fullSlot, snap.label));
    const prevChords = cloneCustomChords(customChords);
    if (snap.customChords) {
      customChords = cloneCustomChords(snap.customChords);
    }
    if (snap.fullSlot) {
      slots[snap.slot].layers[0] = cloneLayer(snap.layers[0]);
      slots[snap.slot].layers[1] = cloneLayer(snap.layers[1]);
      activeSlot = snap.slot;
      swapMode = false;
      syncLayerToDevice(snap.slot, 0);
      syncLayerToDevice(snap.slot, 1);
    } else {
      slots[snap.slot].layers[snap.layer] = cloneLayer(snap.entries);
      activeSlot = snap.slot;
      activeLayer = snap.layer;
      swapMode = false;
      syncLayerToDevice(snap.slot, snap.layer);
    }
    if (!customChordsEqual(prevChords, customChords)) {
      syncChordsToDevice();
      onCustomChordsChanged?.(customChords);
    }
    renderAll();
    onSlotsChanged?.(slots, activeSlot, customChords);
  }

  async function flushAutoSave() {
    if (autoSaveTimer) {
      clearTimeout(autoSaveTimer);
      autoSaveTimer = null;
    }
    if (!pendingFlashSave || !hardwareConnected || !midiClient.hasBidirectionalPort()) {
      pendingFlashSave = false;
      return;
    }
    pendingFlashSave = false;
    try {
      await midiClient.sendStatusCommand(CMD.SAVE_CONFIG, new Uint8Array(0), 3000);
    } catch (err) {
      onStatus?.(`Auto-save failed: ${err.message}`, true);
    }
  }

  function scheduleAutoSave() {
    if (!hardwareConnected || !midiClient.hasBidirectionalPort()) return;
    pendingFlashSave = true;
    if (autoSaveTimer) clearTimeout(autoSaveTimer);
    autoSaveTimer = setTimeout(() => {
      flushAutoSave();
    }, 800);
  }

  async function syncChordsToDevice() {
    if (!hardwareConnected || !midiClient.hasBidirectionalPort() || protocolVersion < 2) return;
    try {
      await midiClient.sendStatusCommand(CMD.SET_CHORDS, encodeChordsPayload(customChords), 2000);
      scheduleAutoSave();
    } catch (err) {
      onStatus?.(err.message, true);
    }
  }

  async function syncKeyToDevice(slot, layer, keyIdx, entry) {
    if (!hardwareConnected || !midiClient.hasBidirectionalPort()) return;
    if (entry.type === ACT.CHORD && protocolVersion < 2) {
      onStatus?.('Update PicoDeon firmware to v2.4.0 in the Firmware tab to save chords on hardware', true);
      return;
    }
    try {
      await midiClient.sendStatusCommand(
        CMD.SET_KEY,
        new Uint8Array([slot, layer, keyIdx, entry.type, entry.param1, entry.param2])
      );
      scheduleAutoSave();
    } catch (err) {
      onStatus?.(err.message, true);
    }
  }

  async function syncLayerToDevice(slot, layer) {
    if (!hardwareConnected || !midiClient.hasBidirectionalPort()) return;
    if (protocolVersion < 2 && slots[slot].layers[layer].some((e) => e.type === ACT.CHORD)) {
      onStatus?.('Update PicoDeon firmware to v2.4.0 in the Firmware tab to save chords on hardware', true);
      return;
    }
    try {
      await midiClient.sendStatusCommand(
        CMD.SET_LAYER,
        encodeLayerPayload(slot, layer, slots[slot].layers[layer]),
        2500
      );
      scheduleAutoSave();
    } catch (err) {
      onStatus?.(err.message, true);
    }
  }

  function advanceSelection() {
    if (!autoAdvance || selectedIdx < 0) return;
    let next = selectedIdx + 1;
    while (next < MATRIX_KEYS) {
      const r = Math.floor(next / MATRIX_COLS);
      const c = next % MATRIX_COLS;
      if (c === 0 && (r === 0 || r === 2 || r === 4)) {
        next++;
        continue;
      }
      break;
    }
    if (next < MATRIX_KEYS) {
      selectedIdx = next;
    }
  }

  function assignSelectedKey(entry, { allowAdvance = true } = {}) {
    if (selectedIdx < 0 || selectedIdx >= MATRIX_KEYS) return;
    pushUndo('assign');
    const clean = cloneEntry(entry);
    slots[activeSlot].layers[activeLayer][selectedIdx] = clean;
    if (pruneUnusedCustomChords()) {
      syncChordsToDevice();
      onCustomChordsChanged?.(customChords);
    }
    syncKeyToDevice(activeSlot, activeLayer, selectedIdx, clean);
    if (allowAdvance) advanceSelection();
    renderKeyboardState();
    updateToolbarState();
    onSlotsChanged?.(slots, activeSlot, customChords);
  }

  function swapKeys(fromIdx, toIdx) {
    if (fromIdx === toIdx) return;
    pushUndo('swap');
    const layer = slots[activeSlot].layers[activeLayer];
    const tmp = layer[fromIdx];
    layer[fromIdx] = layer[toIdx];
    layer[toIdx] = tmp;
    selectedIdx = toIdx;
    syncKeyToDevice(activeSlot, activeLayer, fromIdx, layer[fromIdx]);
    syncKeyToDevice(activeSlot, activeLayer, toIdx, layer[toIdx]);
    renderKeyboardState();
    syncChordControlsFromSelection();
    updateToolbarState();
    onSlotsChanged?.(slots, activeSlot, customChords);
  }

  function renderSlotTabs() {
    els.slotTabs.innerHTML = '';
    if (els.slotSelect) els.slotSelect.innerHTML = '';
    for (let s = 0; s < slots.length; s++) {
      const slotName = slots[s]?.name || `Layout ${s + 1}`;
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `slot-tab${s === activeSlot ? ' active' : ''}`;
      btn.innerHTML = `<span class="slot-num">${s + 1}</span><span>${escapeHtml(slotName)}</span>`;
      btn.addEventListener('click', () => selectSlot(s));
      els.slotTabs.appendChild(btn);

      if (els.slotSelect) {
        const opt = document.createElement('option');
        opt.value = String(s);
        opt.textContent = `${s + 1}. ${slotName}`;
        els.slotSelect.appendChild(opt);
      }
    }
    if (els.slotSelect && slots.length) {
      els.slotSelect.value = String(activeSlot);
    }
  }

  function renderLayerButtons() {
    els.layerBtns.forEach((btn) => {
      const l = parseInt(btn.dataset.remapLayer, 10);
      btn.classList.toggle('active', l === activeLayer);
    });
  }

  function renderSwapButton() {
    if (!els.btnSwap) return;
    const hasSelection = selectedIdx >= 0 && selectedIdx < MATRIX_KEYS;
    if (!hasSelection) swapMode = false;
    els.btnSwap.disabled = !hasSelection;
    els.btnSwap.classList.toggle('active', swapMode);
  }

  function renderGuidedPromptAndDock() {
    const hasSelection = selectedIdx >= 0 && selectedIdx < MATRIX_KEYS;
    const wasHidden = els.editorArea.classList.contains('hidden');
    els.dock?.classList.toggle('has-selection', hasSelection);
    els.idleHint.classList.toggle('hidden', hasSelection);
    els.editorArea.classList.toggle('hidden', !hasSelection);
    renderSwapButton();
    if (els.selectedBadge) {
      if (!hasSelection) {
        els.selectedBadge.textContent = '';
      } else if (swapMode) {
        els.selectedBadge.textContent = 'Swap: tap target key';
      } else {
        const row = Math.floor(selectedIdx / MATRIX_COLS) + 1;
        const col = (selectedIdx % MATRIX_COLS) + 1;
        const entry = currentLayerEntries()[selectedIdx];
        const label = formatKeyLabel(entry, { solfege, includeOctave: true, customChords }) || 'Empty';
        if (entry?.type === ACT.CHORD) {
          const notes = resolveChordNotes(entry, customChords).map((m) => midiToFullName(m, solfege)).join(' ');
          els.selectedBadge.textContent = compactPhoneQuery.matches
            ? `Row ${row} · Col ${col} — ${label}`
            : `Row ${row} · Col ${col} — ${label} (${notes})`;
        } else {
          els.selectedBadge.textContent = `Row ${row} · Col ${col} — ${label}`;
        }
      }
    }
    return hasSelection && wasHidden;
  }

  function renderDockTabs() {
    els.dockTabs.forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.dockTab === activeDockTab);
    });
    els.dockPanels.forEach((panel) => {
      panel.classList.toggle('hidden', panel.dataset.dockPanel !== activeDockTab);
    });
  }

  function syncChordControlsFromSelection() {
    const entry = (selectedIdx >= 0 && selectedIdx < MATRIX_KEYS) ? currentLayerEntries()[selectedIdx] : null;
    if (entry?.type === ACT.CHORD) {
      const cid = entry.param2 ?? 0;
      if (cid >= CHORD_CUSTOM_BASE) {
        activeChordMode = 'custom';
      } else if (CHORD_PRESET_META[cid]) {
        activeChordMode = 'preset';
        activeChordPreset = cid;
      }
    }
    renderChordPresetButtons();
  }

  function renderKeyboardState() {
    kbd.setLayer(currentLayerEntries(), customChords);
    kbd.setNotation({ solfege, includeOctave: true });
    kbd.setSelected(selectedIdx);
    kbd.setDirtySet(computeDirtySet());
    const justOpened = renderGuidedPromptAndDock();
    if (justOpened && activeDockTab === 'note') {
      renderMiniPiano({ animate: true, direction: 1 });
    } else if (justOpened && activeDockTab === 'chord') {
      renderChordMiniPiano({ animate: true, direction: 1 });
    } else {
      updateAllPianoHighlights();
    }
  }

  function updateToolbarState() {
    els.btnUndo.disabled = undoStack.length === 0;
    if (els.btnRevert) {
      els.btnRevert.disabled = !slotDiffersFrom(activeSlot, flashSnapshot[activeSlot]);
    }
    if (els.btnResetSlot) {
      els.btnResetSlot.disabled = !slotDiffersFromFactory(activeSlot);
    }
  }

  function getSelectedNoteSet() {
    const entry = (selectedIdx >= 0 && selectedIdx < MATRIX_KEYS)
      ? currentLayerEntries()[selectedIdx]
      : null;
    if (!entry) return new Set();
    if (entry.type === ACT.NOTE) return new Set([entry.param1]);
    if (entry.type === ACT.CHORD) return new Set(resolveChordNotes(entry, customChords));
    return new Set();
  }

  function updatePianoHighlightIn(containerEl, activeSet) {
    if (!containerEl) return;
    containerEl.querySelectorAll('.piano-key[data-midi]').forEach((btn) => {
      btn.classList.toggle('current-note', activeSet.has(Number(btn.dataset.midi)));
    });
  }

  function updateAllPianoHighlights() {
    const entry = (selectedIdx >= 0 && selectedIdx < MATRIX_KEYS)
      ? currentLayerEntries()[selectedIdx]
      : null;
    const noteSet = entry?.type === ACT.NOTE ? new Set([entry.param1]) : new Set();
    updatePianoHighlightIn(els.pianoKeys, noteSet);
    updatePianoHighlightIn(els.chordPianoKeys, getSelectedNoteSet());
  }

  function clearPianoEntranceAnimation(containerEl) {
    if (!containerEl) return;
    const t = pianoAnimTimers.get(containerEl);
    if (t) {
      clearTimeout(t);
      pianoAnimTimers.delete(containerEl);
    }
    containerEl.classList.remove('piano-animate');
    containerEl.querySelectorAll('.piano-key').forEach((keyBtn) => {
      keyBtn.style.animationDelay = '';
    });
  }

  function renderPianoInto(containerEl, labelEl, baseOctave, { activeSet, onKeyClick, animate = false, direction = 1 } = {}) {
    if (!containerEl) return baseOctave;
    clearPianoEntranceAnimation(containerEl);

    const span = getPianoOctaveSpan();
    const maxBase = getPianoMaxBaseOctave();
    const clampedBase = Math.min(baseOctave, maxBase);
    const startMidi = (clampedBase + 1) * 12;
    const count = span * 12 + 1;
    if (labelEl) labelEl.textContent = `C${clampedBase} – C${clampedBase + span}`;

    const whiteRow = document.createElement('div');
    whiteRow.className = 'piano-whites';
    const blackRow = document.createElement('div');
    blackRow.className = 'piano-blacks';

    let whiteCount = 0;
    for (let i = 0; i < count; i++) {
      const m = startMidi + i;
      if (m > 127) break;
      if (!isBlackMidi(m)) whiteCount++;
    }

    let currentWhiteIdx = 0;
    for (let i = 0; i < count; i++) {
      const m = startMidi + i;
      if (m > 127) break;
      const black = isBlackMidi(m);
      const isCurrent = activeSet?.has(m);
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.dataset.midi = String(m);
      btn.className = `piano-key${black ? ' black' : ' white'}${isCurrent ? ' current-note' : ''}`;
      btn.textContent = midiToFullName(m, solfege);
      btn.title = midiToFullName(m, solfege);

      let pressReleaseTimer = null;
      let pressStartedAt = 0;
      const releaseKeyPress = () => {
        if (pressReleaseTimer) {
          clearTimeout(pressReleaseTimer);
          pressReleaseTimer = null;
        }
        const elapsed = performance.now() - pressStartedAt;
        const remaining = Math.max(0, 115 - elapsed);
        if (remaining === 0) {
          btn.classList.remove('pressed');
        } else {
          pressReleaseTimer = setTimeout(() => {
            pressReleaseTimer = null;
            btn.classList.remove('pressed');
          }, remaining);
        }
      };

      btn.addEventListener('pointerdown', () => {
        clearPianoEntranceAnimation(containerEl);
        if (pressReleaseTimer) {
          clearTimeout(pressReleaseTimer);
          pressReleaseTimer = null;
        }
        pressStartedAt = performance.now();
        btn.classList.add('pressed');
      });
      btn.addEventListener('pointerup', releaseKeyPress);
      btn.addEventListener('pointerleave', releaseKeyPress);
      btn.addEventListener('pointercancel', releaseKeyPress);

      btn.addEventListener('click', (e) => {
        if (e.detail === 0) {
          clearPianoEntranceAnimation(containerEl);
          if (pressReleaseTimer) clearTimeout(pressReleaseTimer);
          btn.classList.add('pressed');
          pressReleaseTimer = setTimeout(() => {
            pressReleaseTimer = null;
            btn.classList.remove('pressed');
          }, 130);
        }
        onKeyClick?.(m);
      });

      if (!black) {
        if (animate) {
          const step = direction >= 0 ? currentWhiteIdx : Math.max(0, whiteCount - 1 - currentWhiteIdx);
          btn.style.animationDelay = `${step * 24}ms`;
        }
        whiteRow.appendChild(btn);
        currentWhiteIdx++;
      } else {
        if (animate) {
          const anchorIdx = Math.max(0, currentWhiteIdx - 1);
          const step = direction >= 0 ? anchorIdx : Math.max(0, whiteCount - 1 - anchorIdx);
          btn.style.animationDelay = `${160 + step * 24}ms`;
        }
        const leftPct = ((currentWhiteIdx - 0.32) / whiteCount) * 100;
        const widthPct = (0.64 / whiteCount) * 100;
        btn.style.left = `${leftPct}%`;
        btn.style.width = `${widthPct}%`;
        blackRow.appendChild(btn);
      }
    }

    containerEl.innerHTML = '';
    if (animate) {
      void els.editorArea.offsetHeight;
      containerEl.classList.add('piano-animate');
      const totalDurationMs = 160 + Math.max(0, whiteCount - 1) * 24 + 500;
      pianoAnimTimers.set(containerEl, setTimeout(() => clearPianoEntranceAnimation(containerEl), totalDurationMs));
    }
    containerEl.appendChild(whiteRow);
    containerEl.appendChild(blackRow);
    return clampedBase;
  }

  function renderMiniPiano(opts = {}) {
    const entry = (selectedIdx >= 0 && selectedIdx < MATRIX_KEYS) ? currentLayerEntries()[selectedIdx] : null;
    const activeSet = entry?.type === ACT.NOTE ? new Set([entry.param1]) : new Set();
    pianoBaseOctave = renderPianoInto(els.pianoKeys, els.pianoOctLabel, pianoBaseOctave, {
      ...opts,
      activeSet,
      onKeyClick: (m) => {
        audioEngine.previewNote(m, 240);
        assignSelectedKey({ type: ACT.NOTE, param1: m, param2: 0 });
      }
    });
  }

  function applyCustomChordNotes(sortedNotes) {
    if (selectedIdx < 0 || selectedIdx >= MATRIX_KEYS) return;
    if (sortedNotes.length === 0) {
      assignSelectedKey({ type: ACT.NONE, param1: 0, param2: 0 }, { allowAdvance: false });
      return;
    }
    if (sortedNotes.length === 1) {
      audioEngine.previewNote(sortedNotes[0], 240);
      assignSelectedKey({ type: ACT.NOTE, param1: sortedNotes[0], param2: 0 }, { allowAdvance: false });
      return;
    }

    audioEngine.previewChord(sortedNotes, 360);
    const matched = matchBuiltInChord(sortedNotes);
    if (matched) {
      assignSelectedKey({ type: ACT.CHORD, param1: matched.root, param2: matched.presetId }, { allowAdvance: false });
      return;
    }

    const span = sortedNotes[sortedNotes.length - 1] - sortedNotes[0];
    if (span > 48) {
      onStatus?.('Custom chord span cannot exceed 4 octaves', true);
      return;
    }
    let root = sortedNotes[0];
    if (span > 24) {
      const mid = (sortedNotes[0] + sortedNotes[sortedNotes.length - 1]) / 2;
      root = sortedNotes.reduce((best, n) => (Math.abs(n - mid) < Math.abs(best - mid) ? n : best), sortedNotes[0]);
      if (sortedNotes.some((n) => Math.abs(n - root) > 24)) {
        onStatus?.('Custom chord notes must stay within ±2 octaves of root', true);
        return;
      }
    }
    const offsets = sortedNotes.filter((n) => n !== root).map((n) => n - root).slice(0, CHORD_MAX_OFFSETS);

    pushUndo('chord-custom');
    const customId = allocateCustomChord(offsets, { slot: activeSlot, layer: activeLayer, idx: selectedIdx });
    if (customId < 0) {
      undoStack.pop();
      updateToolbarState();
      onStatus?.(`Custom chord table full (max ${MAX_CUSTOM_CHORDS} unique chords)`, true);
      return;
    }
    const clean = { type: ACT.CHORD, param1: root, param2: customId };
    slots[activeSlot].layers[activeLayer][selectedIdx] = clean;
    pruneUnusedCustomChords();
    syncChordsToDevice();
    syncKeyToDevice(activeSlot, activeLayer, selectedIdx, clean);
    onCustomChordsChanged?.(customChords);
    renderKeyboardState();
    updateToolbarState();
    onSlotsChanged?.(slots, activeSlot, customChords);
  }

  function handleChordPianoClick(midi) {
    if (selectedIdx < 0 || selectedIdx >= MATRIX_KEYS) return;
    if (activeChordMode === 'preset') {
      const entry = { type: ACT.CHORD, param1: midi, param2: activeChordPreset };
      audioEngine.previewChord(resolveChordNotes(entry, customChords), 360);
      assignSelectedKey(entry);
      return;
    }

    const curSet = getSelectedNoteSet();
    if (curSet.has(midi)) {
      curSet.delete(midi);
    } else {
      if (curSet.size >= CHORD_MAX_NOTES) {
        onStatus?.(`Max ${CHORD_MAX_NOTES} notes per chord`, true);
        return;
      }
      curSet.add(midi);
    }
    const sorted = Array.from(curSet).sort((a, b) => a - b);
    applyCustomChordNotes(sorted);
  }

  function renderChordMiniPiano(opts = {}) {
    chordPianoBaseOctave = renderPianoInto(els.chordPianoKeys, els.chordOctLabel, chordPianoBaseOctave, {
      ...opts,
      activeSet: getSelectedNoteSet(),
      onKeyClick: handleChordPianoClick
    });
  }

  function renderChordPresetButtons() {
    if (!els.chordPresets) return;
    els.chordPresets.innerHTML = '';
    for (const p of CHORD_PRESET_BTNS) {
      const btn = document.createElement('button');
      btn.type = 'button';
      const isActive = activeChordMode === 'preset' && (
        activeChordPreset === p.id ||
        (p.id === CHORD_PRESET.MAJ && activeChordPreset === CHORD_PRESET.STRADELLA_MAJ) ||
        (p.id === CHORD_PRESET.MIN && activeChordPreset === CHORD_PRESET.STRADELLA_MIN) ||
        (p.id === CHORD_PRESET.DOM7 && activeChordPreset === CHORD_PRESET.STRADELLA_7) ||
        (p.id === CHORD_PRESET.DIM7 && activeChordPreset === CHORD_PRESET.STRADELLA_DIM7)
      );
      btn.className = `chord-preset-btn${isActive ? ' active' : ''}`;
      btn.textContent = p.label;
      btn.title = `${CHORD_PRESET_META[p.id]?.label || p.label} chord preset`;
      btn.addEventListener('click', () => {
        activeChordMode = 'preset';
        activeChordPreset = p.id;
        renderChordPresetButtons();
        const cur = (selectedIdx >= 0 && selectedIdx < MATRIX_KEYS) ? currentLayerEntries()[selectedIdx] : null;
        if (cur && (cur.type === ACT.NOTE || cur.type === ACT.CHORD)) {
          const updated = { type: ACT.CHORD, param1: cur.param1, param2: p.id };
          audioEngine.previewChord(resolveChordNotes(updated, customChords), 360);
          assignSelectedKey(updated, { allowAdvance: false });
        }
      });
      els.chordPresets.appendChild(btn);
    }

    const customBtn = document.createElement('button');
    customBtn.type = 'button';
    customBtn.className = `chord-preset-btn${activeChordMode === 'custom' ? ' active' : ''}`;
    customBtn.textContent = 'Custom';
    customBtn.title = 'Build a free chord (click up to 6 keys)';
    customBtn.addEventListener('click', () => {
      activeChordMode = 'custom';
      renderChordPresetButtons();
    });
    els.chordPresets.appendChild(customBtn);
  }

  function renderActionTiles() {
    const slotCount = slots.length || NUM_SLOTS;
    const tiles = [
      { label: 'OCT−', title: 'Octave Down', entry: { type: ACT.OCTAVE_DOWN, param1: 0, param2: 0 } },
      { label: 'OCT+', title: 'Octave Up', entry: { type: ACT.OCTAVE_UP, param1: 0, param2: 0 } },
      { label: 'TR−', title: 'Transpose Down', entry: { type: ACT.TRANSPOSE_DOWN, param1: 0, param2: 0 } },
      { label: 'TR+', title: 'Transpose Up', entry: { type: ACT.TRANSPOSE_UP, param1: 0, param2: 0 } },
      { label: 'TR0', title: 'Transpose Reset', entry: { type: ACT.TRANSPOSE_RESET, param1: 0, param2: 0 } },
      { label: 'Fn', title: 'Fn Layer Hold', entry: { type: ACT.FN, param1: 0, param2: 0 }, cls: 'fn-key' },
      ...Array.from({ length: slotCount }, (_, s) => ({
        label: `S${s + 1}`,
        title: `Select Layout ${s + 1}`,
        entry: { type: ACT.SLOT_SET, param1: s, param2: 0 },
        cls: 'slot-key'
      })),
      { label: 'Next', title: 'Next Layout', entry: { type: ACT.SLOT_NEXT, param1: 0, param2: 0 }, cls: 'slot-key' },
      { label: 'BOOT', title: 'Reboot to Bootloader', entry: { type: ACT.BOOTLOADER, param1: 0, param2: 0 }, cls: 'danger-key' },
      { label: 'Empty', title: 'Clear Key (None)', entry: { type: ACT.NONE, param1: 0, param2: 0 }, cls: 'empty-key' }
    ];

    els.actionTiles.innerHTML = '';
    for (const t of tiles) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `round-action-btn${t.cls ? ` ${t.cls}` : ''}`;
      btn.textContent = t.label;
      btn.title = t.title;
      btn.addEventListener('click', () => assignSelectedKey(t.entry, { allowAdvance: false }));
      els.actionTiles.appendChild(btn);
    }
  }

  async function selectSlot(slotIdx) {
    if (slotIdx < 0 || slotIdx >= slots.length) return;
    audioEngine.allNotesOff();
    activeSlot = slotIdx;
    swapMode = false;
    if (hardwareConnected && midiClient.hasBidirectionalPort()) {
      try {
        await midiClient.sendStatusCommand(CMD.SET_ACTIVE_SLOT, new Uint8Array([slotIdx]));
      } catch (err) {
        onStatus?.(err.message, true);
      }
    }
    renderAll();
    onActiveSlotChanged?.(slotIdx);
  }

  function revertActiveSlot() {
    const refSlot = flashSnapshot[activeSlot];
    if (!refSlot || !slotDiffersFrom(activeSlot, refSlot)) return;
    pushUndo('revert', true);
    slots[activeSlot] = cloneSlot(refSlot);
    swapMode = false;
    const prevChords = cloneCustomChords(customChords);
    for (let l = 0; l < 2; l++) {
      for (const e of slots[activeSlot].layers[l]) {
        if (e.type === ACT.CHORD && e.param2 >= CHORD_CUSTOM_BASE) {
          const cIdx = e.param2 - CHORD_CUSTOM_BASE;
          if (cIdx < MAX_CUSTOM_CHORDS && flashCustomChords[cIdx]) {
            customChords[cIdx] = [...flashCustomChords[cIdx]];
          }
        }
      }
    }
    pruneUnusedCustomChords();
    if (!customChordsEqual(prevChords, customChords)) {
      syncChordsToDevice();
      onCustomChordsChanged?.(customChords);
    }
    syncLayerToDevice(activeSlot, 0);
    syncLayerToDevice(activeSlot, 1);
    renderAll();
    onSlotsChanged?.(slots, activeSlot, customChords);
    onStatus?.(`Reverted ${slots[activeSlot]?.name || `Layout ${activeSlot + 1}`} to session start`);
  }

  function resetActiveSlotToDefault() {
    if (!slotDiffersFromFactory(activeSlot)) return;
    const slotName = slots[activeSlot]?.name || `Layout ${activeSlot + 1}`;
    if (!confirm(`Reset "${slotName}" to its factory default?`)) return;
    pushUndo('reset-factory', true);
    const def = createDefaultSlot(activeSlot);
    slots[activeSlot] = {
      name: slots[activeSlot]?.name || def.name,
      layers: def.layers
    };
    swapMode = false;
    if (pruneUnusedCustomChords()) {
      syncChordsToDevice();
      onCustomChordsChanged?.(customChords);
    }
    syncLayerToDevice(activeSlot, 0);
    syncLayerToDevice(activeSlot, 1);
    renderAll();
    onSlotsChanged?.(slots, activeSlot, customChords);
    onStatus?.(`Reset ${slotName} to factory default`);
  }

  function clearActiveMusicalKeys() {
    pushUndo('clear-layer');
    const layer = cloneLayer(currentLayerEntries());
    for (let i = 0; i < MATRIX_KEYS; i++) {
      const r = Math.floor(i / MATRIX_COLS);
      const c = i % MATRIX_COLS;
      if (activeLayer === 0 && c === 0 && (r === 0 || r === 2 || r === 4)) continue;
      if (activeLayer === 1 && c === 0) continue;
      layer[i] = { type: ACT.NONE, param1: 0, param2: 0 };
    }
    slots[activeSlot].layers[activeLayer] = layer;
    if (pruneUnusedCustomChords()) {
      syncChordsToDevice();
      onCustomChordsChanged?.(customChords);
    }
    syncLayerToDevice(activeSlot, activeLayer);
    renderKeyboardState();
    updateToolbarState();
    onSlotsChanged?.(slots, activeSlot, customChords);
    onStatus?.(`Cleared Layout ${activeSlot + 1} (${activeLayer ? 'Fn' : 'Base'})`);
  }

  function renderAll() {
    renderSlotTabs();
    renderLayerButtons();
    renderKeyboardState();
    renderDockTabs();
    renderMiniPiano();
    renderChordPresetButtons();
    renderChordMiniPiano();
    updateToolbarState();
  }

  function wireEvents() {
    const remapStage = rootEl.querySelector('.remap-stage');
    remapStage?.addEventListener('click', (e) => {
      if (e.target.closest('.key')) return;
      if (selectedIdx >= 0 || swapMode) {
        selectedIdx = -1;
        swapMode = false;
        kbd.setSelected(-1);
        renderGuidedPromptAndDock();
      }
    });

    els.slotSelect?.addEventListener('change', () => {
      selectSlot(parseInt(els.slotSelect.value, 10) || 0);
    });

    els.btnSwap?.addEventListener('click', () => {
      if (selectedIdx < 0) return;
      swapMode = !swapMode;
      renderGuidedPromptAndDock();
    });

    els.btnCloseDock?.addEventListener('click', () => {
      selectedIdx = -1;
      swapMode = false;
      kbd.setSelected(-1);
      renderGuidedPromptAndDock();
    });

    compactPhoneQuery.addEventListener('change', () => {
      renderMiniPiano();
      renderChordMiniPiano();
    });

    kbd.setCallbacks({
      onSelect: (idx) => {
        if (swapMode && selectedIdx >= 0) {
          if (idx === selectedIdx) {
            swapMode = false;
            renderGuidedPromptAndDock();
            return;
          }
          swapMode = false;
          swapKeys(selectedIdx, idx);
          return;
        }
        selectedIdx = idx;
        kbd.setSelected(idx);
        const justOpened = renderGuidedPromptAndDock();
        syncChordControlsFromSelection();
        if (justOpened && activeDockTab === 'note') {
          renderMiniPiano({ animate: true, direction: 1 });
        } else if (justOpened && activeDockTab === 'chord') {
          renderChordMiniPiano({ animate: true, direction: 1 });
        } else {
          updateAllPianoHighlights();
        }
        const entry = currentLayerEntries()[idx];
        if (entry?.type === ACT.NOTE) {
          audioEngine.previewNote(entry.param1, 200);
        } else if (entry?.type === ACT.CHORD) {
          audioEngine.previewChord(resolveChordNotes(entry, customChords), 320);
        }
      },
      onSwap: swapKeys
    });

    els.layerBtns.forEach((btn) => {
      btn.addEventListener('click', () => {
        activeLayer = parseInt(btn.dataset.remapLayer, 10) ? 1 : 0;
        swapMode = false;
        renderLayerButtons();
        renderKeyboardState();
      });
    });

    els.dockTabs.forEach((btn) => {
      btn.addEventListener('click', () => {
        const prevTab = activeDockTab;
        activeDockTab = btn.dataset.dockTab;
        renderDockTabs();
        if (prevTab !== 'note' && activeDockTab === 'note') {
          renderMiniPiano({ animate: true, direction: 1 });
        } else if (prevTab !== 'chord' && activeDockTab === 'chord') {
          syncChordControlsFromSelection();
          renderChordMiniPiano({ animate: true, direction: 1 });
        }
      });
    });

    els.autoAdvanceToggle.addEventListener('change', () => {
      autoAdvance = els.autoAdvanceToggle.checked;
    });

    els.btnFillRow.addEventListener('click', () => {
      if (selectedIdx < 0) return;
      const row = Math.floor(selectedIdx / MATRIX_COLS);
      const step = parseInt(els.fillStepSelect.value, 10) || 3;
      const cur = currentLayerEntries()[selectedIdx];
      const startMidi = cur?.type === ACT.NOTE ? cur.param1 : 60;
      pushUndo('fill-row');
      slots[activeSlot].layers[activeLayer] = autoFillRow(currentLayerEntries(), row, startMidi, step);
      syncLayerToDevice(activeSlot, activeLayer);
      renderKeyboardState();
      updateToolbarState();
      onSlotsChanged?.(slots, activeSlot);
      onStatus?.(`Filled Row ${row + 1} (+${step} st from ${midiToFullName(startMidi, solfege)})`);
    });

    const transformActiveLayer = (fn, label) => {
      pushUndo(label);
      slots[activeSlot].layers[activeLayer] = fn(currentLayerEntries());
      syncLayerToDevice(activeSlot, activeLayer);
      renderKeyboardState();
      updateToolbarState();
      onSlotsChanged?.(slots, activeSlot);
    };

    els.btnTransposeDown.addEventListener('click', () => transformActiveLayer((l) => transposeLayer(l, -1), 'tr-1'));
    els.btnTransposeUp.addEventListener('click', () => transformActiveLayer((l) => transposeLayer(l, 1), 'tr+1'));
    els.btnOctaveDown.addEventListener('click', () => transformActiveLayer((l) => transposeLayer(l, -12), 'oct-1'));
    els.btnOctaveUp.addEventListener('click', () => transformActiveLayer((l) => transposeLayer(l, 12), 'oct+1'));
    els.btnMirror.addEventListener('click', () => transformActiveLayer(mirrorLayer, 'mirror'));
    els.btnClearSlot.addEventListener('click', clearActiveMusicalKeys);

    els.btnUndo.addEventListener('click', () => applyUndoRedo(undoStack, redoStack));
    els.btnRevert?.addEventListener('click', revertActiveSlot);
    els.btnResetSlot?.addEventListener('click', resetActiveSlotToDefault);
    window.addEventListener('pagehide', () => { flushAutoSave(); });

    els.btnPianoOctDown.addEventListener('click', () => {
      if (pianoBaseOctave > PIANO_OCTAVE_MIN) {
        pianoBaseOctave--;
        renderMiniPiano({ animate: true, direction: -1 });
      }
    });
    els.btnPianoOctUp.addEventListener('click', () => {
      if (pianoBaseOctave < getPianoMaxBaseOctave()) {
        pianoBaseOctave++;
        renderMiniPiano({ animate: true, direction: 1 });
      }
    });

    els.btnChordOctDown?.addEventListener('click', () => {
      if (chordPianoBaseOctave > PIANO_OCTAVE_MIN) {
        chordPianoBaseOctave--;
        renderChordMiniPiano({ animate: true, direction: -1 });
      }
    });
    els.btnChordOctUp?.addEventListener('click', () => {
      if (chordPianoBaseOctave < getPianoMaxBaseOctave()) {
        chordPianoBaseOctave++;
        renderChordMiniPiano({ animate: true, direction: 1 });
      }
    });
    els.btnChordPreview?.addEventListener('click', () => {
      const notes = Array.from(getSelectedNoteSet()).sort((a, b) => a - b);
      if (notes.length > 0) audioEngine.previewChord(notes, 380);
    });
    els.btnChordClear?.addEventListener('click', () => {
      if (selectedIdx >= 0 && selectedIdx < MATRIX_KEYS) {
        assignSelectedKey({ type: ACT.NONE, param1: 0, param2: 0 }, { allowAdvance: false });
      }
    });

    els.btnAssignCc.addEventListener('click', () => {
      const cc = Math.max(0, Math.min(127, parseInt(els.ccNumberSelect.value, 10) || 64));
      const val = Math.max(0, Math.min(127, parseInt(els.ccValueInput.value, 10) || 127));
      assignSelectedKey({ type: ACT.MIDI_CC, param1: cc, param2: val }, { allowAdvance: false });
    });

    document.addEventListener('keydown', (e) => {
      if (rootEl.classList.contains('hidden-view')) return;
      if (e.target.tagName === 'INPUT' || e.target.tagName === 'SELECT') return;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z' && !e.shiftKey) {
        e.preventDefault();
        applyUndoRedo(undoStack, redoStack);
      } else if ((e.ctrlKey || e.metaKey) && (e.key.toLowerCase() === 'y' || (e.shiftKey && e.key.toLowerCase() === 'z'))) {
        e.preventDefault();
        applyUndoRedo(redoStack, undoStack);
      }
    });
  }

  function setData({
    slots: nextSlots,
    flashSlots: nextFlash,
    customChords: nextCustomChords,
    flashCustomChords: nextFlashChords,
    activeSlot: nextActive,
    connected,
    protocolVersion: nextProtoVer
  }) {
    slots = nextSlots.map(cloneSlot);
    flashSnapshot = (nextFlash || nextSlots).map(cloneSlot);
    if (nextCustomChords) customChords = cloneCustomChords(nextCustomChords);
    if (nextFlashChords || nextCustomChords) {
      flashCustomChords = cloneCustomChords(nextFlashChords || nextCustomChords);
    }
    if (nextProtoVer !== undefined) protocolVersion = nextProtoVer;
    activeSlot = slots.length ? Math.max(0, Math.min(slots.length - 1, nextActive ?? 0)) : 0;
    hardwareConnected = Boolean(connected);
    if (!hardwareConnected) {
      if (autoSaveTimer) {
        clearTimeout(autoSaveTimer);
        autoSaveTimer = null;
      }
      pendingFlashSave = false;
    }
    undoStack.length = 0;
    redoStack.length = 0;
    kbd.build(currentLayerEntries(), { includeOctave: true, solfege, customChords });
    renderActionTiles();
    renderAll();
  }

  function setSolfege(enabled) {
    solfege = Boolean(enabled);
    renderKeyboardState();
    renderMiniPiano();
    renderChordMiniPiano();
  }

  function handlePhysicalMatrix(evt) {
    if (evt.pressed) kbd.highlightKeyOn(evt.keyIdx);
    else kbd.highlightKeyOff(evt.keyIdx);

    if (evt.pressed) {
      selectedIdx = evt.keyIdx;
      kbd.setSelected(selectedIdx);
      const justOpened = renderGuidedPromptAndDock();
      syncChordControlsFromSelection();
      if (justOpened && activeDockTab === 'note') {
        renderMiniPiano({ animate: true, direction: 1 });
      } else if (justOpened && activeDockTab === 'chord') {
        renderChordMiniPiano({ animate: true, direction: 1 });
      } else {
        updateAllPianoHighlights();
      }
    }
  }

  function handleHardwareState(stateEvt) {
    if (stateEvt.activeSlot !== activeSlot) {
      activeSlot = stateEvt.activeSlot;
      renderSlotTabs();
      renderKeyboardState();
    }
    const isFn = stateEvt.activeLayer === 1;
    els.fnLiveBadge.classList.toggle('visible', isFn);
    if (isFn !== (activeLayer === 1)) {
      activeLayer = isFn ? 1 : 0;
      renderLayerButtons();
      renderKeyboardState();
    }
  }

  function replayPianoEntrance() {
    if (selectedIdx >= 0 && selectedIdx < MATRIX_KEYS) {
      if (activeDockTab === 'note') renderMiniPiano({ animate: true, direction: 1 });
      else if (activeDockTab === 'chord') renderChordMiniPiano({ animate: true, direction: 1 });
    }
  }

  renderActionTiles();
  renderChordPresetButtons();
  wireEvents();

  return {
    setData,
    setSolfege,
    replayPianoEntrance,
    handlePhysicalMatrix,
    handleHardwareState
  };
}

function escapeHtml(str) {
  return String(str).replace(/[&<>"']/g, (ch) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;'
  }[ch]));
}
