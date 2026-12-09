import { INSTRUMENTS } from './notes.js';
import { WorkletSynthesizer } from '../vendor/spessasynth/spessasynth_lib.min.js';

const PROCESSOR_URL = './vendor/spessasynth/spessasynth_processor.min.js';
const DEFAULT_SOUNDFONT_URL = './soundfonts/GeneralUserGS.sf3';
const DEFAULT_SOUNDFONT_NAME = 'GeneralUser GS';

const GM_KEYS = Object.keys(INSTRUMENTS);
const GM_PROGRAM_BY_KEY = new Map(GM_KEYS.map((k, idx) => [k, idx]));

let audioCtx = null;
let synth = null;
let initPromise = null;
let isReady = false;
let onStatus = null;
let onPresetsChanged = null;

let currentTarget = { key: 'accordion', bankMSB: 0, bankLSB: 0, program: 21, label: 'Accordion' };
let currentSoundfontName = DEFAULT_SOUNDFONT_NAME;
let customSoundfontLoaded = false;
let reverbAmount = 35; // 0..100
let releaseSeconds = 0.5; // 0.05..1.0

const activeVoices = new Map(); // voiceKey -> midi
const midiRefCount = new Uint8Array(128);

export function init(statusCallback, presetsCallback = null) {
  onStatus = statusCallback;
  onPresetsChanged = presetsCallback;
}

function resumeContext() {
  if (audioCtx && audioCtx.state === 'suspended') {
    audioCtx.resume().catch(() => {});
  }
}

async function fetchSoundFontWithProgress(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`HTTP ${res.status} fetching SoundFont`);

  const total = parseInt(res.headers.get('content-length') || '0', 10);
  if (!res.body || !total) {
    onStatus?.('Loading SoundFont…');
    return res.arrayBuffer();
  }

  const reader = res.body.getReader();
  const chunks = [];
  let loaded = 0;

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    loaded += value.byteLength;
    const pct = Math.min(99, Math.round((loaded / total) * 100));
    const mbLoaded = (loaded / (1024 * 1024)).toFixed(1);
    const mbTotal = (total / (1024 * 1024)).toFixed(1);
    onStatus?.(`Loading SoundFont… ${pct}% (${mbLoaded}/${mbTotal} MB)`);
  }

  const merged = new Uint8Array(loaded);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return merged.buffer;
}

function applySynthControls() {
  if (!synth || !isReady) return;
  const revCC = Math.round(Math.max(0, Math.min(100, reverbAmount)) * 1.27);
  synth.controllerChange(0, 91, revCC); // Reverb Send
  synth.controllerChange(0, 93, 24);    // Subtle Chorus Send
  // Release Time CC 72: 64 = SoundFont default, <64 shorter, >64 longer
  const relCC = Math.round(32 + Math.max(0.05, Math.min(1, releaseSeconds)) * 64);
  synth.controllerChange(0, 72, Math.max(0, Math.min(127, relCC)));
}

function applyProgramSelection() {
  if (!synth || !isReady) return;
  synth.controllerChange(0, 0, currentTarget.bankMSB & 0x7F);
  synth.controllerChange(0, 32, currentTarget.bankLSB & 0x7F);
  synth.programChange(0, currentTarget.program & 0x7F);
}

async function initSynthInternal() {
  const Ctx = window.AudioContext || window.webkitAudioContext;
  audioCtx = new Ctx({ latencyHint: 'interactive' });
  resumeContext();

  onStatus?.('Starting synth engine…');
  await audioCtx.audioWorklet.addModule(PROCESSOR_URL);

  synth = new WorkletSynthesizer(audioCtx);
  synth.connect(audioCtx.destination);
  synth.eventHandler.addEvent('presetListChange', 'picodeon-ui', () => {
    onPresetsChanged?.(getAvailablePresets());
  });

  const sfBuffer = await fetchSoundFontWithProgress(DEFAULT_SOUNDFONT_URL);
  onStatus?.('Decoding SoundFont…');
  await synth.soundBankManager.addSoundBank(sfBuffer, 'main');
  await synth.isReady;

  isReady = true;
  applyProgramSelection();
  applySynthControls();
  onPresetsChanged?.(getAvailablePresets());
  onStatus?.(`${currentTarget.label} ready`);
}

function ensureSynth() {
  if (isReady) {
    resumeContext();
    return Promise.resolve();
  }
  if (!initPromise) {
    initPromise = initSynthInternal().catch((err) => {
      initPromise = null;
      isReady = false;
      onStatus?.(`Audio init failed: ${err.message}`, true);
      throw err;
    });
  } else {
    resumeContext();
  }
  return initPromise;
}

export function setFadeOutTime(seconds) {
  releaseSeconds = Math.max(0.05, Math.min(1, Number(seconds) || 0.5));
  if (synth && isReady) {
    const relCC = Math.round(32 + releaseSeconds * 64);
    synth.controllerChange(0, 72, Math.max(0, Math.min(127, relCC)));
  }
}

export function setReverb(percent) {
  reverbAmount = Math.max(0, Math.min(100, Number(percent) || 0));
  if (synth && isReady) {
    synth.controllerChange(0, 91, Math.round(reverbAmount * 1.27));
  }
}

export function sendCC(cc, value) {
  if (!synth || !isReady) return;
  synth.controllerChange(0, cc & 0x7F, value & 0x7F);
}

export function hasCustomSoundFont() {
  return customSoundfontLoaded;
}

export function getAvailablePresets() {
  if (synth && isReady && Array.isArray(synth.presetList) && synth.presetList.length > 0 && customSoundfontLoaded) {
    return synth.presetList
      .filter((p) => !p.isGMGSDrum)
      .map((p) => ({
        key: `sf:${p.bankMSB}:${p.bankLSB}:${p.program}`,
        label: `${p.name} (${p.bankMSB}:${p.program})`,
        bankMSB: p.bankMSB,
        bankLSB: p.bankLSB,
        program: p.program
      }))
      .sort((a, b) => a.bankMSB - b.bankMSB || a.program - b.program);
  }

  return GM_KEYS.map((key, idx) => ({
    key,
    label: INSTRUMENTS[key],
    bankMSB: 0,
    bankLSB: 0,
    program: idx
  }));
}

export async function loadInstrument(targetOrKey) {
  if (typeof targetOrKey === 'string') {
    const program = GM_PROGRAM_BY_KEY.get(targetOrKey) ?? 21;
    const label = INSTRUMENTS[targetOrKey] || targetOrKey;
    currentTarget = { key: targetOrKey, bankMSB: 0, bankLSB: 0, program, label };
  } else if (targetOrKey && typeof targetOrKey === 'object') {
    currentTarget = {
      key: targetOrKey.key,
      bankMSB: targetOrKey.bankMSB ?? 0,
      bankLSB: targetOrKey.bankLSB ?? 0,
      program: targetOrKey.program ?? 0,
      label: targetOrKey.label || `Program ${targetOrKey.program ?? 0}`
    };
  }

  if (!isReady) {
    await ensureSynth();
    return;
  }

  allNotesOff();
  applyProgramSelection();
  onStatus?.(`${currentTarget.label} ready`);
}

export async function loadCustomSoundFont(file) {
  await ensureSynth();
  onStatus?.(`Loading ${file.name}…`);
  const buf = await file.arrayBuffer();
  await synth.soundBankManager.addSoundBank(buf, 'custom');
  synth.soundBankManager.priorityOrder = ['custom', 'main'];
  await synth.isReady;

  customSoundfontLoaded = true;
  currentSoundfontName = file.name.replace(/\.(sf2|sf3|dls)$/i, '');

  const presets = getAvailablePresets();
  if (presets.length > 0) {
    await loadInstrument(presets[0]);
  }
  onPresetsChanged?.(presets);
  return { soundfontName: currentSoundfontName, presets, selected: currentTarget };
}

export function play(midi, voiceKey = `midi:${midi}`, velocity = 105) {
  const m = Math.max(0, Math.min(127, Math.round(midi)));
  if (!isReady) {
    ensureSynth().catch(() => {});
    return;
  }
  resumeContext();

  if (activeVoices.has(voiceKey)) {
    stop(voiceKey);
  }

  activeVoices.set(voiceKey, m);
  if (midiRefCount[m] === 0) {
    synth.noteOn(0, m, Math.max(1, Math.min(127, Math.round(velocity))));
  }
  if (midiRefCount[m] < 255) {
    midiRefCount[m]++;
  }
}

export function stop(voiceKey) {
  const m = activeVoices.get(voiceKey);
  if (m === undefined) return;
  activeVoices.delete(voiceKey);

  if (midiRefCount[m] > 0) {
    midiRefCount[m]--;
    if (midiRefCount[m] === 0 && synth && isReady) {
      synth.noteOff(0, m);
    }
  }
}

export function allNotesOff() {
  activeVoices.clear();
  midiRefCount.fill(0);
  if (synth && isReady) {
    synth.stopAll(false);
  }
}

export function previewNote(midi, durationMs = 260) {
  const key = `preview:${midi}`;
  play(midi, key, 100);
  setTimeout(() => stop(key), durationMs);
}

export function previewChord(notes, durationMs = 360) {
  if (!Array.isArray(notes) || notes.length === 0) return;
  const unique = [...new Set(notes.map((n) => Math.max(0, Math.min(127, Math.round(n)))))];
  const tag = performance.now();
  unique.forEach((m, idx) => {
    const key = `preview-chord:${tag}:${idx}:${m}`;
    play(m, key, 96);
    setTimeout(() => stop(key), durationMs);
  });
}
