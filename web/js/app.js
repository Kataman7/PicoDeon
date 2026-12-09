import {
  ACT,
  INSTRUMENTS,
  NUM_SLOTS,
  clampMidi,
  cloneCustomChords,
  cloneSlot,
  createDefaultSlots,
  createEmptyCustomChords,
  getSlotName,
  resolveChordNotes
} from './notes.js';
import {
  CMD,
  DEFAULT_SETTINGS,
  parseChordsResponse,
  parseInfoResponse,
  parseLayerResponse,
  parseSettingsResponse
} from './protocol.js';
import * as audio from './audio.js';
import * as midi from './midi.js';
import * as storage from './storage.js';
import { createKeyboardView } from './keyboard.js';
import { createRemapStudio } from './remap.js';
import { createDeviceUpdater } from './updater.js';

const DEFAULT_INSTRUMENT = 'accordion';
const SEMITONES_PER_OCTAVE = 12;

const PREF = {
  SIZE: 'picodeon-key-scale',
  GAP: 'picodeon-gap-scale',
  RELEASE: 'picodeon-release-time',
  REVERB: 'picodeon-reverb',
  SOLFEGE: 'picodeon-solfege',
  SQUARE: 'picodeon-square',
  TRANSPOSE: 'picodeon-transpose',
  INSTRUMENT: 'picodeon-instrument',
  HAPTIC: 'picodeon-haptic'
};

const state = {
  view: 'play', // 'play' | 'remap' | 'device'
  instrumentKey: storage.getString(PREF.INSTRUMENT, DEFAULT_INSTRUMENT),
  solfege: storage.getBoolean(PREF.SOLFEGE, false),
  haptic: storage.getBoolean(PREF.HAPTIC, true),
  browserTransposeOct: Math.max(-2, Math.min(2, storage.getNumber(PREF.TRANSPOSE, 0))),
  deviceOctave: 0,
  deviceTranspose: 0,
  activeSlot: 0,
  activeLayer: 0,
  slots: createDefaultSlots(),
  flashSlots: createDefaultSlots(),
  customChords: createEmptyCustomChords(),
  flashCustomChords: createEmptyCustomChords(),
  deviceSettings: { ...DEFAULT_SETTINGS },
  deviceInfo: null,
  protocolVersion: 2,
  nativeConnected: false,
  handshakeSeq: 0
};

const $ = (id) => document.getElementById(id);

const els = {
  landingScreen: $('landingScreen'),
  clickPrompt: $('clickPrompt'),
  mainApp: $('mainApp'),
  navTabs: document.querySelectorAll('[data-view-tab]'),
  headerConnBadge: $('headerConnBadge'),
  headerConnText: $('headerConnText'),
  btnFullscreen: $('btnFullscreen'),
  playView: $('playView'),
  remapView: $('remapView'),
  deviceView: $('deviceView'),
  updateDot: $('navUpdateDot'),
  playControlsBar: $('playControlsBar'),
  playSlotSelect: $('playSlotSelect'),
  currentInstrumentLabel: $('currentInstrumentLabel'),
  btnInstrument: $('btnInstrument'),
  btnMobileInstrument: $('btnMobileInstrument'),
  btnMobileOctDown: $('btnMobileOctDown'),
  btnMobileOctUp: $('btnMobileOctUp'),
  mobileOctVal: $('mobileOctVal'),
  btnMobileSettings: $('btnMobileSettings'),
  btnClosePlaySettings: $('btnClosePlaySettings'),
  btnMobileZen: $('btnMobileZen'),
  btnExitZen: $('btnExitZen'),
  hapticToggleWrap: $('hapticToggleWrap'),
  hapticToggle: $('hapticToggle'),
  instrumentModal: $('instrumentModal'),
  instrumentSearch: $('instrumentSearch'),
  btnCloseModal: $('btnCloseModal'),
  instrumentGrid: $('instrumentGrid'),
  btnLoadSoundfont: $('btnLoadSoundfont'),
  soundfontFileInput: $('soundfontFileInput'),
  soundfontNameLabel: $('soundfontNameLabel'),
  selMidiInput: $('midiInput'),
  playKeyboard: $('keyboard'),
  sizeSlider: $('sizeSlider'),
  sizeInput: $('sizeInput'),
  sizeReset: $('sizeReset'),
  gapSlider: $('gapSlider'),
  gapInput: $('gapInput'),
  gapReset: $('gapReset'),
  releaseSlider: $('releaseSlider'),
  releaseInput: $('releaseInput'),
  releaseReset: $('releaseReset'),
  transposeSlider: $('transposeSlider'),
  transposeInput: $('transposeInput'),
  transposeReset: $('transposeReset'),
  solfegeToggle: $('solfegeToggle'),
  squareToggle: $('squareToggle'),
  reverbSlider: $('reverbSlider'),
  reverbInput: $('reverbInput'),
  reverbReset: $('reverbReset')
};

const playKeyboard = createKeyboardView(els.playKeyboard, { mode: 'play' });
let remapStudio = null;
let deviceUpdater = null;

// Track active keys pressed on the screen keyboard (keyIdx -> { note, voiceKey })
const activeVirtualKeys = new Map();
// Track active keys reported via PicoDeon matrix telemetry (keyIdx -> { midiNote, voiceKey })
const activeHardwareKeys = new Map();

function setStatus(msg, isError = false) {
  if (isError && msg) {
    console.warn('[PicoDeon]', msg);
  }
}

function syncInstrumentLabels(label) {
  if (els.currentInstrumentLabel) els.currentInstrumentLabel.textContent = label;
  if (els.btnMobileInstrument) els.btnMobileInstrument.textContent = label;
}

function updateHeaderConnection(connected, info) {
  if (!els.headerConnBadge || !els.headerConnText) return;
  els.headerConnBadge.classList.toggle('connected', Boolean(connected));
  els.headerConnText.textContent = connected
    ? (info?.version ? `Connected · v${info.version}` : 'Connected')
    : 'Offline';
}

function effectiveSemitoneShift() {
  return (state.browserTransposeOct * SEMITONES_PER_OCTAVE) +
         (state.deviceOctave * SEMITONES_PER_OCTAVE) +
         state.deviceTranspose;
}

function currentPlayLayerEntries() {
  const slot = state.slots[state.activeSlot] || state.slots[0];
  return slot.layers[0];
}

function updatePlayKeyboardView() {
  playKeyboard.setLayer(currentPlayLayerEntries(), state.customChords);
  playKeyboard.setNotation({
    solfege: state.solfege,
    semitoneShift: effectiveSemitoneShift(),
    includeOctave: false
  });
}

function syncRemapData() {
  remapStudio?.setData({
    slots: state.slots,
    flashSlots: state.flashSlots,
    customChords: state.customChords,
    flashCustomChords: state.flashCustomChords,
    activeSlot: state.activeSlot,
    connected: state.nativeConnected,
    protocolVersion: state.protocolVersion
  });
}

function renderPlaySlotSelector() {
  els.playSlotSelect.innerHTML = '';
  for (let s = 0; s < state.slots.length; s++) {
    const opt = document.createElement('option');
    opt.value = String(s);
    opt.textContent = `${s + 1}. ${state.slots[s]?.name || `Layout ${s + 1}`}`;
    els.playSlotSelect.appendChild(opt);
  }
  els.playSlotSelect.value = String(state.activeSlot);
}

function switchView(nextView) {
  state.view = nextView;
  els.playControlsBar?.classList.remove('mobile-open');
  document.body.classList.remove('play-zen');
  els.navTabs.forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.viewTab === nextView);
  });
  els.playView.classList.toggle('hidden-view', nextView !== 'play');
  els.remapView.classList.toggle('hidden-view', nextView !== 'remap');
  els.deviceView.classList.toggle('hidden-view', nextView !== 'device');

  activeHardwareKeys.clear();
  activeVirtualKeys.clear();
  audio.allNotesOff();
  playKeyboard.clearAllHighlights();

  if (nextView === 'play') {
    updatePlayKeyboardView();
    renderPlaySlotSelector();
  } else if (nextView === 'remap') {
    remapStudio?.replayPianoEntrance();
  }
}

function handleVirtualKeyDown(keyIdx, pointerKey) {
  const entry = currentPlayLayerEntries()[keyIdx];
  if (!entry) return;

  if (state.haptic && 'vibrate' in navigator && entry.type !== ACT.NONE && entry.type !== ACT.FN) {
    navigator.vibrate(8);
  }

  if (entry.type === ACT.OCTAVE_DOWN) {
    state.deviceOctave = Math.max(-3, state.deviceOctave - 1);
    updatePlayKeyboardView();
    playKeyboard.highlightKeyOn(keyIdx);
    return;
  }
  if (entry.type === ACT.OCTAVE_UP) {
    state.deviceOctave = Math.min(3, state.deviceOctave + 1);
    updatePlayKeyboardView();
    playKeyboard.highlightKeyOn(keyIdx);
    return;
  }
  if (entry.type === ACT.TRANSPOSE_DOWN) {
    state.deviceTranspose = Math.max(-12, state.deviceTranspose - 1);
    updatePlayKeyboardView();
    playKeyboard.highlightKeyOn(keyIdx);
    return;
  }
  if (entry.type === ACT.TRANSPOSE_UP) {
    state.deviceTranspose = Math.min(12, state.deviceTranspose + 1);
    updatePlayKeyboardView();
    playKeyboard.highlightKeyOn(keyIdx);
    return;
  }
  if (entry.type === ACT.TRANSPOSE_RESET) {
    state.deviceTranspose = 0;
    updatePlayKeyboardView();
    playKeyboard.highlightKeyOn(keyIdx);
    return;
  }
  if (entry.type === ACT.SLOT_SET) {
    setActiveSlotFromUI(entry.param1);
    return;
  }
  if (entry.type === ACT.SLOT_NEXT) {
    setActiveSlotFromUI((state.activeSlot + 1) % state.slots.length);
    return;
  }
  if (entry.type === ACT.MIDI_CC) {
    audio.sendCC(entry.param1, entry.param2);
    playKeyboard.highlightKeyOn(keyIdx);
    return;
  }
  if (entry.type === ACT.NOTE || entry.type === ACT.CHORD) {
    const notes = entry.type === ACT.CHORD
      ? resolveChordNotes(entry, state.customChords, effectiveSemitoneShift())
      : [clampMidi(entry.param1 + effectiveSemitoneShift())];
    const mapKey = `${keyIdx}:${pointerKey}`;
    const voiceKeys = notes.map((m, i) => {
      const vk = `v:${keyIdx}:${pointerKey}:${i}`;
      audio.play(m, vk);
      return vk;
    });
    activeVirtualKeys.set(mapKey, voiceKeys);
    playKeyboard.highlightKeyOn(keyIdx);
  }
}

function handleVirtualKeyUp(keyIdx, pointerKey) {
  const entry = currentPlayLayerEntries()[keyIdx];
  if (entry?.type === ACT.MIDI_CC) {
    audio.sendCC(entry.param1, 0);
  }
  const mapKey = `${keyIdx}:${pointerKey}`;
  const voiceKeys = activeVirtualKeys.get(mapKey);
  if (voiceKeys) {
    activeVirtualKeys.delete(mapKey);
    for (const vk of voiceKeys) audio.stop(vk);
  }
  playKeyboard.highlightKeyOff(keyIdx);
}

function handleMidiNote(midiNote, isOn) {
  // When native PicoDeon telemetry is active, matrix events already drive exact key highlights
  // AND handle audio for duplicate notes cleanly! Still play audio if telemetry isn't active.
  if (state.nativeConnected) {
    // Only use standard MIDI note events for audio if matrix telemetry hasn't handled this note
    return;
  }

  const shifted = clampMidi(midiNote + (state.browserTransposeOct * SEMITONES_PER_OCTAVE));
  const voiceKey = `midi:${midiNote}`;
  if (isOn) {
    audio.play(shifted, voiceKey);
    playKeyboard.highlightMidiOn(midiNote);
  } else {
    audio.stop(voiceKey);
    playKeyboard.highlightMidiOff(midiNote);
  }
}

function handleMatrixTelemetry(evt) {
  const { keyIdx, pressed, layer, midiNote } = evt;
  if (state.view === 'remap') {
    remapStudio.handlePhysicalMatrix(evt);
  } else if (pressed) {
    playKeyboard.highlightKeyOn(keyIdx);
  } else {
    playKeyboard.highlightKeyOff(keyIdx);
  }

  if (pressed) {
    if (activeHardwareKeys.has(keyIdx)) {
      for (const vk of activeHardwareKeys.get(keyIdx)) audio.stop(vk);
      activeHardwareKeys.delete(keyIdx);
    }
    const slot = state.slots[state.activeSlot] || state.slots[0];
    const entry = slot?.layers[layer ?? state.activeLayer]?.[keyIdx];
    if (entry?.type === ACT.CHORD) {
      const notes = resolveChordNotes(entry, state.customChords, effectiveSemitoneShift());
      const voiceKeys = notes.map((m, i) => {
        const vk = `hw:${keyIdx}:${i}`;
        audio.play(m, vk);
        return vk;
      });
      if (voiceKeys.length) activeHardwareKeys.set(keyIdx, voiceKeys);
    } else if (midiNote > 0) {
      const shifted = clampMidi(midiNote + state.browserTransposeOct * SEMITONES_PER_OCTAVE);
      const vk = `hw:${keyIdx}`;
      activeHardwareKeys.set(keyIdx, [vk]);
      audio.play(shifted, vk);
    }
  } else if (activeHardwareKeys.has(keyIdx)) {
    const voiceKeys = activeHardwareKeys.get(keyIdx);
    activeHardwareKeys.delete(keyIdx);
    for (const vk of voiceKeys) audio.stop(vk);
  }
}

function handleStateTelemetry(evt) {
  const slotChanged = evt.activeSlot !== state.activeSlot;
  state.activeSlot = evt.activeSlot;
  state.deviceOctave = evt.octave;
  state.deviceTranspose = evt.transpose;
  state.activeLayer = evt.activeLayer;

  if (slotChanged) renderPlaySlotSelector();
  updatePlayKeyboardView();
  remapStudio.handleHardwareState(evt);
}

async function performNativeHandshake() {
  const seq = ++state.handshakeSeq;
  state.nativeConnected = false;

  if (!midi.hasBidirectionalPort()) {
    return;
  }

  try {
    let infoRaw = null;
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        infoRaw = await midi.sendCommand(CMD.GET_INFO, new Uint8Array(0), 1000);
        break;
      } catch (err) {
        if (seq !== state.handshakeSeq || attempt === 2) throw err;
        await new Promise((r) => setTimeout(r, 350));
      }
    }
    if (seq !== state.handshakeSeq) return;
    const info = parseInfoResponse(infoRaw);
    if (!info) throw new Error('Invalid GET_INFO response');

    const slotCount = Math.max(1, info.numSlots || NUM_SLOTS);
    const settingsRaw = await midi.sendCommand(CMD.GET_SETTINGS, new Uint8Array(0), 1200);
    const settings = parseSettingsResponse(settingsRaw) || { ...DEFAULT_SETTINGS };

    const loadedSlots = [];
    for (let s = 0; s < slotCount; s++) {
      const l0 = parseLayerResponse(await midi.sendCommand(CMD.GET_LAYER, new Uint8Array([s, 0]), 1500));
      const l1 = parseLayerResponse(await midi.sendCommand(CMD.GET_LAYER, new Uint8Array([s, 1]), 1500));
      if (!l0 || !l1) {
        throw new Error(`Invalid GET_LAYER response for slot ${s}`);
      }
      loadedSlots.push({
        name: getSlotName(s, slotCount),
        layers: [l0.entries, l1.entries]
      });
    }

    let loadedChords = createEmptyCustomChords();
    if ((info.protocolVersion ?? 1) >= 2) {
      const chordsRaw = await midi.sendCommand(CMD.GET_CHORDS, new Uint8Array(0), 1200);
      loadedChords = parseChordsResponse(chordsRaw) || createEmptyCustomChords();
    }

    await midi.sendStatusCommand(CMD.SET_TELEMETRY, new Uint8Array([1]));
    if (seq !== state.handshakeSeq) return;

    state.nativeConnected = true;
    state.deviceInfo = info;
    state.protocolVersion = info.protocolVersion ?? 1;
    state.deviceSettings = settings;
    state.activeSlot = Math.max(0, Math.min(slotCount - 1, info.activeSlot));
    state.deviceOctave = info.octave;
    state.deviceTranspose = info.transpose;
    state.activeLayer = info.activeLayer;
    state.slots = loadedSlots.map(cloneSlot);
    state.flashSlots = loadedSlots.map(cloneSlot);
    state.customChords = cloneCustomChords(loadedChords);
    state.flashCustomChords = cloneCustomChords(loadedChords);

    updateHeaderConnection(true, info);
    renderPlaySlotSelector();
    updatePlayKeyboardView();
    syncRemapData();
    deviceUpdater.setDeviceState({ info, settings });
  } catch (err) {
    console.warn('[PicoDeon] Native handshake failed:', err);
    if (seq !== state.handshakeSeq) return;
    state.nativeConnected = false;
    state.deviceInfo = null;
    updateHeaderConnection(false, null);
    syncRemapData();
    deviceUpdater.setDeviceState({ info: null, settings: state.deviceSettings });
  }
}

function renderMidiOptions(inputs, selectedId = '') {
  const picoCount = inputs.filter((i) => midi.isPicoDeonName(i.name)).length;
  els.selMidiInput.classList.toggle('hidden', picoCount < 2);
  els.selMidiInput.innerHTML = '<option value="">— MIDI Input —</option>';
  for (const input of inputs) {
    const opt = document.createElement('option');
    opt.value = input.id;
    opt.textContent = input.name;
    els.selMidiInput.appendChild(opt);
  }
  if (selectedId && inputs.some((i) => i.id === selectedId)) {
    els.selMidiInput.value = selectedId;
  }
}

function populateMidiSelect(inputs) {
  const prev = els.selMidiInput.value;
  const targetId = (prev && inputs.some((i) => i.id === prev)) ? prev : midi.autoPickInputId();
  renderMidiOptions(inputs, targetId);
  if (targetId) {
    const needsConnect =
      !midi.getCurrentInput() ||
      midi.getCurrentInput().id !== targetId ||
      (!state.nativeConnected && midi.hasBidirectionalPort());
    if (needsConnect) {
      connectSelectedMidi(targetId);
    }
  }
}

function connectSelectedMidi(id) {
  const res = midi.connectInput(id);
  if (!res) {
    state.nativeConnected = false;
    state.deviceInfo = null;
    updateHeaderConnection(false, null);
    return;
  }
  performNativeHandshake();
}

async function reconnectAfterReboot() {
  const ready = await midi.reconnectPicoDeon();
  if (!ready) return null;
  renderMidiOptions(midi.getInputs(), midi.getCurrentInput()?.id || '');
  await performNativeHandshake();
  return state.deviceInfo;
}

async function setActiveSlotFromUI(slotIdx) {
  if (slotIdx < 0 || slotIdx >= state.slots.length) return;
  activeHardwareKeys.clear();
  activeVirtualKeys.clear();
  audio.allNotesOff();
  playKeyboard.clearAllHighlights();
  state.activeSlot = slotIdx;
  renderPlaySlotSelector();
  updatePlayKeyboardView();
  if (state.nativeConnected && midi.hasBidirectionalPort()) {
    try {
      await midi.sendStatusCommand(CMD.SET_ACTIVE_SLOT, new Uint8Array([slotIdx]));
    } catch (err) {
      setStatus(err.message, true);
    }
  }
  syncRemapData();
}

// Instrument modal
function populateInstrumentGrid(filter = '') {
  const q = filter.toLowerCase();
  const presets = audio.getAvailablePresets();
  els.instrumentGrid.innerHTML = '';
  for (const preset of presets) {
    if (!preset.label.toLowerCase().includes(q) && !preset.key.toLowerCase().includes(q)) continue;
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `instrument-tile${preset.key === state.instrumentKey ? ' active' : ''}`;
    btn.textContent = preset.label;
    btn.addEventListener('click', () => {
      state.instrumentKey = preset.key;
      if (!audio.hasCustomSoundFont()) {
        storage.setString(PREF.INSTRUMENT, preset.key);
      }
      syncInstrumentLabels(preset.label);
      audio.allNotesOff();
      audio.loadInstrument(preset);
      closeInstrumentModal();
    });
    els.instrumentGrid.appendChild(btn);
  }
}

function openInstrumentModal() {
  els.mainApp.classList.add('hidden-view');
  els.instrumentModal.classList.remove('hidden-view');
  els.instrumentSearch.value = '';
  populateInstrumentGrid();
  els.instrumentSearch.focus();
}

function closeInstrumentModal() {
  els.instrumentModal.classList.add('hidden-view');
  els.mainApp.classList.remove('hidden-view');
}

// Preferences wiring
function wireSlider({ slider, input, reset, apply, parse, defVal }) {
  slider.addEventListener('input', () => apply(parse(slider.value)));
  input.addEventListener('change', () => apply(parse(input.value)));
  input.addEventListener('keydown', (e) => { if (e.key === 'Enter') e.target.blur(); });
  reset.addEventListener('click', () => apply(defVal));
}

function applySize(val) {
  const clamped = Math.round(Math.max(50, Math.min(150, val || 100)) / 10) * 10;
  document.documentElement.style.setProperty('--key-scale', String(clamped / 100));
  els.sizeSlider.value = String(clamped);
  els.sizeInput.value = String(clamped);
  storage.setNumber(PREF.SIZE, clamped);
}

function applyGap(val) {
  const clamped = Math.round(Math.max(0, Math.min(200, Number.isNaN(val) ? 100 : val)) / 10) * 10;
  document.documentElement.style.setProperty('--gap-scale', String(clamped / 100));
  els.gapSlider.value = String(clamped);
  els.gapInput.value = String(clamped);
  storage.setNumber(PREF.GAP, clamped);
}

function applyRelease(val) {
  const clamped = Math.max(0.05, Math.min(1, Number.isNaN(val) ? 0.5 : val));
  els.releaseSlider.value = String(clamped);
  els.releaseInput.value = String(clamped);
  storage.setNumber(PREF.RELEASE, clamped);
  audio.setFadeOutTime(clamped);
}

function applyBrowserTranspose(val) {
  const clamped = Math.max(-2, Math.min(2, Number.isNaN(val) ? 0 : Math.round(val)));
  state.browserTransposeOct = clamped;
  els.transposeSlider.value = String(clamped);
  els.transposeInput.value = String(clamped);
  if (els.mobileOctVal) {
    els.mobileOctVal.textContent = clamped > 0 ? `+${clamped}` : String(clamped);
  }
  storage.setNumber(PREF.TRANSPOSE, clamped);
  updatePlayKeyboardView();
}

function applyHaptic(enabled) {
  state.haptic = Boolean(enabled);
  if (els.hapticToggle) els.hapticToggle.checked = state.haptic;
  storage.setBoolean(PREF.HAPTIC, state.haptic);
}

function applySolfege(enabled) {
  state.solfege = Boolean(enabled);
  els.solfegeToggle.checked = state.solfege;
  storage.setBoolean(PREF.SOLFEGE, state.solfege);
  updatePlayKeyboardView();
  remapStudio?.setSolfege(state.solfege);
}

function applySquare(enabled) {
  els.squareToggle.checked = Boolean(enabled);
  storage.setBoolean(PREF.SQUARE, Boolean(enabled));
  document.body.classList.toggle('square-keys', Boolean(enabled));
}

function applyReverb(val) {
  const clamped = Math.round(Math.max(0, Math.min(100, Number.isNaN(val) ? 35 : val)) / 5) * 5;
  els.reverbSlider.value = String(clamped);
  els.reverbInput.value = String(clamped);
  storage.setNumber(PREF.REVERB, clamped);
  audio.setReverb(clamped);
}

let typewriterTimer = null;

function stopLandingTypewriter() {
  if (typewriterTimer) {
    clearTimeout(typewriterTimer);
    typewriterTimer = null;
  }
}

function startLandingTypewriter() {
  const target = els.clickPrompt;
  if (!target) return;
  const text = target.dataset.text || 'Click anywhere to play';
  target.textContent = '';

  const cursor = document.createElement('span');
  cursor.className = 'type-cursor';
  target.appendChild(cursor);

  let idx = 0;
  const step = () => {
    if (idx >= text.length) {
      typewriterTimer = null;
      return;
    }
    const ch = text[idx++];
    const span = document.createElement('span');
    span.className = 'typed-char';
    span.textContent = ch;
    target.insertBefore(span, cursor);
    const delay = ch === ' ' ? 90 : 52;
    typewriterTimer = setTimeout(step, delay);
  };

  typewriterTimer = setTimeout(step, 500);
}

async function bootApp() {
  stopLandingTypewriter();
  els.landingScreen.classList.add('hidden');
  document.body.classList.add('playing');

  playKeyboard.build(currentPlayLayerEntries(), {
    customChords: state.customChords,
    solfege: state.solfege,
    semitoneShift: effectiveSemitoneShift(),
    includeOctave: false
  });
  renderPlaySlotSelector();

  syncRemapData();

  audio.init(setStatus, () => {
    if (!els.instrumentModal.classList.contains('hidden-view')) {
      populateInstrumentGrid(els.instrumentSearch.value);
    }
  });
  const label = INSTRUMENTS[state.instrumentKey] || INSTRUMENTS[DEFAULT_INSTRUMENT];
  syncInstrumentLabels(label);
  audio.loadInstrument(state.instrumentKey).catch(() => {});

  const midiRes = await midi.init();
  if (!midiRes.supported) {
    setStatus('Web MIDI not supported', true);
  } else if (midiRes.denied) {
    setStatus('MIDI access denied', true);
  }

  deviceUpdater.checkOnlineManifest();
}

function init() {
  playKeyboard.setCallbacks({
    onKeyDown: handleVirtualKeyDown,
    onKeyUp: handleVirtualKeyUp
  });

  remapStudio = createRemapStudio({
    rootEl: els.remapView,
    midiClient: midi,
    audioEngine: audio,
    onSlotsChanged: (updatedSlots, nextActive, nextCustomChords) => {
      state.slots = updatedSlots.map(cloneSlot);
      if (nextCustomChords) state.customChords = cloneCustomChords(nextCustomChords);
      state.activeSlot = nextActive;
      renderPlaySlotSelector();
      updatePlayKeyboardView();
    },
    onCustomChordsChanged: (nextCustomChords) => {
      state.customChords = cloneCustomChords(nextCustomChords);
      updatePlayKeyboardView();
    },
    onActiveSlotChanged: (nextActive) => {
      state.activeSlot = nextActive;
      renderPlaySlotSelector();
      updatePlayKeyboardView();
    },
    onStatus: setStatus
  });

  deviceUpdater = createDeviceUpdater({
    rootEl: els.deviceView,
    midiClient: midi,
    onSettingsSaved: (nextSettings) => {
      state.deviceSettings = nextSettings;
      state.deviceOctave = nextSettings.defaultOctave;
      state.deviceTranspose = nextSettings.defaultTranspose;
      updatePlayKeyboardView();
    },
    onFactoryReset: () => performNativeHandshake(),
    onReconnectRequest: reconnectAfterReboot,
    onUpdateAvailable: (hasUpdate) => {
      els.updateDot.classList.toggle('visible', hasUpdate);
    },
    onStatus: setStatus
  });

  midi.setCallbacks({
    onNote: handleMidiNote,
    onCC: (cc, val) => audio.sendCC(cc, val),
    onMatrix: handleMatrixTelemetry,
    onState: handleStateTelemetry,
    onDevicesChanged: populateMidiSelect,
    onConnectionLost: () => {
      state.nativeConnected = false;
      state.deviceInfo = null;
      updateHeaderConnection(false, null);
      activeHardwareKeys.clear();
      audio.allNotesOff();
      playKeyboard.clearAllHighlights();
      syncRemapData();
      deviceUpdater.setDeviceState({ info: null, settings: state.deviceSettings });
    }
  });

  els.navTabs.forEach((btn) => {
    btn.addEventListener('click', () => switchView(btn.dataset.viewTab));
  });

  els.playSlotSelect.addEventListener('change', () => {
    setActiveSlotFromUI(parseInt(els.playSlotSelect.value, 10) || 0);
  });

  els.selMidiInput.addEventListener('change', () => {
    connectSelectedMidi(els.selMidiInput.value);
  });

  els.btnInstrument.addEventListener('click', openInstrumentModal);
  els.btnCloseModal.addEventListener('click', closeInstrumentModal);
  els.instrumentSearch.addEventListener('input', (e) => populateInstrumentGrid(e.target.value));
  els.btnLoadSoundfont.addEventListener('click', () => els.soundfontFileInput.click());
  els.soundfontFileInput.addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    els.soundfontFileInput.value = '';
    if (!file) return;
    try {
      const res = await audio.loadCustomSoundFont(file);
      els.soundfontNameLabel.textContent = res.soundfontName;
      if (res.selected) {
        state.instrumentKey = res.selected.key;
        syncInstrumentLabels(res.selected.label);
      }
      populateInstrumentGrid(els.instrumentSearch.value);
    } catch (err) {
      setStatus(`SoundFont failed: ${err.message}`, true);
    }
  });

  wireSlider({ slider: els.sizeSlider, input: els.sizeInput, reset: els.sizeReset, apply: applySize, parse: (v) => parseInt(v, 10), defVal: 100 });
  wireSlider({ slider: els.gapSlider, input: els.gapInput, reset: els.gapReset, apply: applyGap, parse: (v) => parseInt(v, 10), defVal: 100 });
  wireSlider({ slider: els.releaseSlider, input: els.releaseInput, reset: els.releaseReset, apply: applyRelease, parse: parseFloat, defVal: 0.5 });
  wireSlider({ slider: els.reverbSlider, input: els.reverbInput, reset: els.reverbReset, apply: applyReverb, parse: (v) => parseInt(v, 10), defVal: 35 });
  wireSlider({ slider: els.transposeSlider, input: els.transposeInput, reset: els.transposeReset, apply: applyBrowserTranspose, parse: (v) => parseInt(v, 10), defVal: 0 });

  els.solfegeToggle.addEventListener('change', () => applySolfege(els.solfegeToggle.checked));
  els.squareToggle.addEventListener('change', () => applySquare(els.squareToggle.checked));

  if (!('requestMIDIAccess' in navigator)) {
    document.body.classList.add('no-web-midi');
  }

  if (document.fullscreenEnabled && els.btnFullscreen) {
    els.btnFullscreen.classList.remove('hidden');
    els.btnFullscreen.addEventListener('click', () => {
      if (document.fullscreenElement) {
        document.exitFullscreen().catch(() => {});
      } else {
        document.documentElement.requestFullscreen().catch(() => {});
      }
    });
  }

  if ('vibrate' in navigator && els.hapticToggleWrap && els.hapticToggle) {
    els.hapticToggleWrap.classList.remove('hidden');
    els.hapticToggle.addEventListener('change', () => applyHaptic(els.hapticToggle.checked));
  }

  els.btnMobileInstrument?.addEventListener('click', openInstrumentModal);
  els.btnMobileOctDown?.addEventListener('click', () => applyBrowserTranspose(state.browserTransposeOct - 1));
  els.btnMobileOctUp?.addEventListener('click', () => applyBrowserTranspose(state.browserTransposeOct + 1));
  els.btnMobileSettings?.addEventListener('click', () => {
    els.playControlsBar?.classList.toggle('mobile-open');
  });
  els.btnClosePlaySettings?.addEventListener('click', () => {
    els.playControlsBar?.classList.remove('mobile-open');
  });
  document.addEventListener('pointerdown', (e) => {
    if (!els.playControlsBar?.classList.contains('mobile-open')) return;
    if (els.playControlsBar.contains(e.target) || els.btnMobileSettings?.contains(e.target)) return;
    els.playControlsBar.classList.remove('mobile-open');
  });
  els.btnMobileZen?.addEventListener('click', () => {
    els.playControlsBar?.classList.remove('mobile-open');
    document.body.classList.add('play-zen');
  });
  els.btnExitZen?.addEventListener('click', () => {
    document.body.classList.remove('play-zen');
  });

  els.landingScreen.addEventListener('click', bootApp, { once: true });
  startLandingTypewriter();

  // Restore saved preferences
  applySize(storage.getNumber(PREF.SIZE, 100));
  applyGap(storage.getNumber(PREF.GAP, 100));
  applyRelease(storage.getNumber(PREF.RELEASE, 0.5));
  applyReverb(storage.getNumber(PREF.REVERB, 35));
  applyBrowserTranspose(storage.getNumber(PREF.TRANSPOSE, 0));
  applySolfege(storage.getBoolean(PREF.SOLFEGE, false));
  applySquare(storage.getBoolean(PREF.SQUARE, false));
  applyHaptic(storage.getBoolean(PREF.HAPTIC, true));

  setStatus('Click anywhere to start');
}

init();
