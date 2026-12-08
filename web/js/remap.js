import {
  ACT,
  MATRIX_COLS,
  MATRIX_KEYS,
  NUM_SLOTS,
  autoFillRow,
  cloneEntry,
  cloneLayer,
  cloneSlot,
  createDefaultSlot,
  entriesEqual,
  formatKeyLabel,
  isBlackMidi,
  midiToFullName,
  mirrorLayer,
  transposeLayer
} from './notes.js';
import {
  CMD,
  encodeLayerPayload
} from './protocol.js';
import { createKeyboardView } from './keyboard.js';

const PIANO_OCTAVE_MIN = 0;
const PIANO_OCTAVE_MAX_3OCT = 6;
const PIANO_OCTAVE_MAX_2OCT = 7;

export function createRemapStudio({
  rootEl,
  midiClient,
  audioEngine,
  onSlotsChanged,
  onActiveSlotChanged,
  onStatus
}) {
  let slots = [];
  let flashSnapshot = [];
  let activeSlot = 0;
  let activeLayer = 0;
  let selectedIdx = -1;
  let activeDockTab = 'note';
  let pianoBaseOctave = 3;
  let autoAdvance = true;
  let solfege = false;
  let hardwareConnected = false;
  let swapMode = false;
  let pianoAnimateTimer = null;
  let autoSaveTimer = null;
  let pendingFlashSave = false;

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
    if (fullSlot) {
      return {
        slot,
        fullSlot: true,
        layers: [
          cloneLayer(slots[slot].layers[0]),
          cloneLayer(slots[slot].layers[1])
        ],
        label
      };
    }
    return {
      slot,
      layer,
      entries: cloneLayer(slots[slot].layers[layer]),
      label
    };
  }

  function pushUndo(label = 'edit', fullSlot = false) {
    undoStack.push(captureSnapshot(activeSlot, activeLayer, fullSlot, label));
    if (undoStack.length > 50) undoStack.shift();
    redoStack.length = 0;
    updateToolbarState();
  }

  function applyUndoRedo(fromStack, toStack) {
    if (fromStack.length === 0) return;
    const snap = fromStack.pop();
    toStack.push(captureSnapshot(snap.slot, snap.layer, snap.fullSlot, snap.label));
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
    renderAll();
    onSlotsChanged?.(slots, activeSlot);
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

  async function syncKeyToDevice(slot, layer, keyIdx, entry) {
    if (!hardwareConnected || !midiClient.hasBidirectionalPort()) return;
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
    syncKeyToDevice(activeSlot, activeLayer, selectedIdx, clean);
    if (allowAdvance) advanceSelection();
    renderKeyboardState();
    updateToolbarState();
    onSlotsChanged?.(slots, activeSlot);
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
    updateToolbarState();
    onSlotsChanged?.(slots, activeSlot);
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
        const label = formatKeyLabel(entry, { solfege, includeOctave: true }) || 'Empty';
        els.selectedBadge.textContent = `Row ${row} · Col ${col} — ${label}`;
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

  function renderKeyboardState() {
    kbd.setLayer(currentLayerEntries());
    kbd.setNotation({ solfege, includeOctave: true });
    kbd.setSelected(selectedIdx);
    kbd.setDirtySet(computeDirtySet());
    const justOpened = renderGuidedPromptAndDock();
    if (justOpened && activeDockTab === 'note') {
      renderMiniPiano({ animate: true, direction: 1 });
    } else {
      updateMiniPianoHighlight();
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

  function getSelectedNoteMidi() {
    const selectedEntry = (selectedIdx >= 0 && selectedIdx < MATRIX_KEYS)
      ? currentLayerEntries()[selectedIdx]
      : null;
    return selectedEntry?.type === ACT.NOTE ? selectedEntry.param1 : -1;
  }

  function updateMiniPianoHighlight() {
    const currentNoteMidi = getSelectedNoteMidi();
    els.pianoKeys.querySelectorAll('.piano-key[data-midi]').forEach((btn) => {
      btn.classList.toggle('current-note', Number(btn.dataset.midi) === currentNoteMidi);
    });
  }

  function clearPianoEntranceAnimation() {
    if (pianoAnimateTimer) {
      clearTimeout(pianoAnimateTimer);
      pianoAnimateTimer = null;
    }
    els.pianoKeys.classList.remove('piano-animate');
    els.pianoKeys.querySelectorAll('.piano-key').forEach((keyBtn) => {
      keyBtn.style.animationDelay = '';
    });
  }

  function renderMiniPiano({ animate = false, direction = 1 } = {}) {
    if (pianoAnimateTimer) {
      clearTimeout(pianoAnimateTimer);
      pianoAnimateTimer = null;
    }

    const span = getPianoOctaveSpan();
    const maxBase = getPianoMaxBaseOctave();
    if (pianoBaseOctave > maxBase) pianoBaseOctave = maxBase;
    const startMidi = (pianoBaseOctave + 1) * 12;
    const count = span * 12 + 1;
    els.pianoOctLabel.textContent = `C${pianoBaseOctave} – C${pianoBaseOctave + span}`;

    const currentNoteMidi = getSelectedNoteMidi();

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
      const isCurrent = m === currentNoteMidi;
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
        clearPianoEntranceAnimation();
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
          clearPianoEntranceAnimation();
          if (pressReleaseTimer) clearTimeout(pressReleaseTimer);
          btn.classList.add('pressed');
          pressReleaseTimer = setTimeout(() => {
            pressReleaseTimer = null;
            btn.classList.remove('pressed');
          }, 130);
        }
        audioEngine.previewNote(m, 240);
        assignSelectedKey({ type: ACT.NOTE, param1: m, param2: 0 });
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

    els.pianoKeys.classList.remove('piano-animate');
    els.pianoKeys.innerHTML = '';
    if (animate) {
      void els.editorArea.offsetHeight;
      els.pianoKeys.classList.add('piano-animate');
      const totalDurationMs = 160 + Math.max(0, whiteCount - 1) * 24 + 500;
      pianoAnimateTimer = setTimeout(clearPianoEntranceAnimation, totalDurationMs);
    }
    els.pianoKeys.appendChild(whiteRow);
    els.pianoKeys.appendChild(blackRow);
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
    syncLayerToDevice(activeSlot, 0);
    syncLayerToDevice(activeSlot, 1);
    renderAll();
    onSlotsChanged?.(slots, activeSlot);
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
    syncLayerToDevice(activeSlot, 0);
    syncLayerToDevice(activeSlot, 1);
    renderAll();
    onSlotsChanged?.(slots, activeSlot);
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
    syncLayerToDevice(activeSlot, activeLayer);
    renderKeyboardState();
    updateToolbarState();
    onSlotsChanged?.(slots, activeSlot);
    onStatus?.(`Cleared Layout ${activeSlot + 1} (${activeLayer ? 'Fn' : 'Base'})`);
  }

  function renderAll() {
    renderSlotTabs();
    renderLayerButtons();
    renderKeyboardState();
    renderDockTabs();
    renderMiniPiano();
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
        if (justOpened && activeDockTab === 'note') {
          renderMiniPiano({ animate: true, direction: 1 });
        } else {
          updateMiniPianoHighlight();
        }
        const entry = currentLayerEntries()[idx];
        if (entry?.type === ACT.NOTE) {
          audioEngine.previewNote(entry.param1, 200);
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

  function setData({ slots: nextSlots, flashSlots: nextFlash, activeSlot: nextActive, connected }) {
    slots = nextSlots.map(cloneSlot);
    flashSnapshot = (nextFlash || nextSlots).map(cloneSlot);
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
    kbd.build(currentLayerEntries(), { includeOctave: true, solfege });
    renderActionTiles();
    renderAll();
  }

  function setSolfege(enabled) {
    solfege = Boolean(enabled);
    renderKeyboardState();
    renderMiniPiano();
  }

  function handlePhysicalMatrix(evt) {
    if (evt.pressed) kbd.highlightKeyOn(evt.keyIdx);
    else kbd.highlightKeyOff(evt.keyIdx);

    if (evt.pressed) {
      selectedIdx = evt.keyIdx;
      kbd.setSelected(selectedIdx);
      const justOpened = renderGuidedPromptAndDock();
      if (justOpened && activeDockTab === 'note') {
        renderMiniPiano({ animate: true, direction: 1 });
      } else {
        updateMiniPianoHighlight();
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
    if (selectedIdx >= 0 && selectedIdx < MATRIX_KEYS && activeDockTab === 'note') {
      renderMiniPiano({ animate: true, direction: 1 });
    }
  }

  renderActionTiles();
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
