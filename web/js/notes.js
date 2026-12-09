export const MATRIX_ROWS = 5;
export const MATRIX_COLS = 12;
export const MATRIX_KEYS = MATRIX_ROWS * MATRIX_COLS;
export const NUM_SLOTS = 8;
export const NUM_LAYERS = 2;
export const SLOT_NAMES = [
  'C-System',
  'B-System',
  'Isomorphic',
  'Chromatic',
  'Stradella',
  'Custom 1',
  'Custom 2',
  'Custom 3'
];
const LEGACY_7_SLOT_NAMES = [
  'C-System',
  'B-System',
  'Isomorphic',
  'Chromatic',
  'Custom 1',
  'Custom 2',
  'Custom 3'
];

export function getSlotName(slotIdx, totalSlots = NUM_SLOTS) {
  const names = totalSlots <= 7 ? LEGACY_7_SLOT_NAMES : SLOT_NAMES;
  return names[slotIdx] || `Layout ${slotIdx + 1}`;
}

export const ACT = {
  NONE: 0,
  NOTE: 1,
  OCTAVE_DOWN: 2,
  OCTAVE_UP: 3,
  TRANSPOSE_DOWN: 4,
  TRANSPOSE_UP: 5,
  TRANSPOSE_RESET: 6,
  FN: 7,
  SLOT_SET: 8,
  SLOT_NEXT: 9,
  MIDI_CC: 10,
  BOOTLOADER: 11,
  CHORD: 12
};

export const ACTION_META = {
  [ACT.NONE]: { short: '', label: 'Empty' },
  [ACT.NOTE]: { short: 'Note', label: 'MIDI Note' },
  [ACT.OCTAVE_DOWN]: { short: 'OCT\u2212', label: 'Octave Down' },
  [ACT.OCTAVE_UP]: { short: 'OCT+', label: 'Octave Up' },
  [ACT.TRANSPOSE_DOWN]: { short: 'TR\u2212', label: 'Transpose Down' },
  [ACT.TRANSPOSE_UP]: { short: 'TR+', label: 'Transpose Up' },
  [ACT.TRANSPOSE_RESET]: { short: 'TR0', label: 'Transpose Reset' },
  [ACT.FN]: { short: 'Fn', label: 'Fn Hold' },
  [ACT.SLOT_SET]: { short: 'Layout', label: 'Select Layout' },
  [ACT.SLOT_NEXT]: { short: 'Next', label: 'Next Layout' },
  [ACT.MIDI_CC]: { short: 'CC', label: 'MIDI CC' },
  [ACT.BOOTLOADER]: { short: 'BOOT', label: 'Bootloader' },
  [ACT.CHORD]: { short: 'Chord', label: 'MIDI Chord' }
};

export const CHORD_MAX_NOTES = 6;
export const CHORD_MAX_OFFSETS = CHORD_MAX_NOTES - 1;
export const MAX_CUSTOM_CHORDS = 32;
export const CHORD_CUSTOM_BASE = 128;

export const CHORD_PRESET = {
  MAJ: 0,
  MIN: 1,
  DOM7: 2,
  MAJ7: 3,
  MIN7: 4,
  DIM7: 5,
  SUS2: 6,
  SUS4: 7,
  AUG: 8,
  POWER5: 9,
  OCTAVE: 10,
  DIM: 11,
  STRADELLA_MAJ: 16,
  STRADELLA_MIN: 17,
  STRADELLA_7: 18,
  STRADELLA_DIM7: 19
};

export const CHORD_PRESET_META = {
  [CHORD_PRESET.MAJ]: { short: 'M', label: 'Major', intervals: [0, 4, 7], folded: false },
  [CHORD_PRESET.MIN]: { short: 'm', label: 'Minor', intervals: [0, 3, 7], folded: false },
  [CHORD_PRESET.DOM7]: { short: '7', label: '7th', intervals: [0, 4, 7, 10], folded: false },
  [CHORD_PRESET.MAJ7]: { short: 'M7', label: 'Major 7th', intervals: [0, 4, 7, 11], folded: false },
  [CHORD_PRESET.MIN7]: { short: 'm7', label: 'Minor 7th', intervals: [0, 3, 7, 10], folded: false },
  [CHORD_PRESET.DIM7]: { short: '\u00B07', label: 'Diminished 7th', intervals: [0, 3, 6, 9], folded: false },
  [CHORD_PRESET.SUS2]: { short: 'sus2', label: 'Sus2', intervals: [0, 2, 7], folded: false },
  [CHORD_PRESET.SUS4]: { short: 'sus4', label: 'Sus4', intervals: [0, 5, 7], folded: false },
  [CHORD_PRESET.AUG]: { short: '+', label: 'Augmented', intervals: [0, 4, 8], folded: false },
  [CHORD_PRESET.POWER5]: { short: '5', label: 'Power 5th', intervals: [0, 7], folded: false },
  [CHORD_PRESET.OCTAVE]: { short: '8', label: 'Octave', intervals: [0, 12], folded: false },
  [CHORD_PRESET.DIM]: { short: '\u00B0', label: 'Diminished', intervals: [0, 3, 6], folded: false },
  [CHORD_PRESET.STRADELLA_MAJ]: { short: 'M', label: 'Major (Stradella)', intervals: [0, 4, 7], folded: true },
  [CHORD_PRESET.STRADELLA_MIN]: { short: 'm', label: 'Minor (Stradella)', intervals: [0, 3, 7], folded: true },
  [CHORD_PRESET.STRADELLA_7]: { short: '7', label: '7th (Stradella)', intervals: [0, 4, 10], folded: true },
  [CHORD_PRESET.STRADELLA_DIM7]: { short: '\u00B07', label: 'Dim 7th (Stradella)', intervals: [0, 3, 9], folded: true }
};

export const NOTE_NAMES_EN = ['C', 'D\u266D', 'D', 'E\u266D', 'E', 'F', 'F\u266F', 'G', 'A\u266D', 'A', 'B\u266D', 'B'];
export const NOTE_NAMES_SOLFEGE = ['Do', 'R\u00E9\u266D', 'R\u00E9', 'Mi\u266D', 'Mi', 'Fa', 'Fa\u266F', 'Sol', 'La\u266D', 'La', 'Si\u266D', 'Si'];
export const BLACK_SEMITONES = new Set([1, 3, 6, 8, 10]);

export const INSTRUMENTS = {
  acoustic_grand_piano: 'Acoustic Grand Piano',
  bright_acoustic_piano: 'Bright Acoustic Piano',
  electric_grand_piano: 'Electric Grand Piano',
  honkytonk_piano: 'Honky-tonk Piano',
  electric_piano_1: 'Electric Piano 1',
  electric_piano_2: 'Electric Piano 2',
  harpsichord: 'Harpsichord',
  clavinet: 'Clavinet',
  celesta: 'Celesta',
  glockenspiel: 'Glockenspiel',
  music_box: 'Music Box',
  vibraphone: 'Vibraphone',
  marimba: 'Marimba',
  xylophone: 'Xylophone',
  tubular_bells: 'Tubular Bells',
  dulcimer: 'Dulcimer',
  drawbar_organ: 'Drawbar Organ',
  percussive_organ: 'Percussive Organ',
  rock_organ: 'Rock Organ',
  church_organ: 'Church Organ',
  reed_organ: 'Reed Organ',
  accordion: 'Accordion',
  harmonica: 'Harmonica',
  tango_accordion: 'Tango Accordion',
  acoustic_guitar_nylon: 'Acoustic Guitar (nylon)',
  acoustic_guitar_steel: 'Acoustic Guitar (steel)',
  electric_guitar_jazz: 'Electric Guitar (jazz)',
  electric_guitar_clean: 'Electric Guitar (clean)',
  electric_guitar_muted: 'Electric Guitar (muted)',
  overdriven_guitar: 'Overdriven Guitar',
  distortion_guitar: 'Distortion Guitar',
  guitar_harmonics: 'Guitar harmonics',
  acoustic_bass: 'Acoustic Bass',
  electric_bass_finger: 'Electric Bass (finger)',
  electric_bass_pick: 'Electric Bass (pick)',
  fretless_bass: 'Fretless Bass',
  slap_bass_1: 'Slap Bass 1',
  slap_bass_2: 'Slap Bass 2',
  synth_bass_1: 'Synth Bass 1',
  synth_bass_2: 'Synth Bass 2',
  violin: 'Violin',
  viola: 'Viola',
  cello: 'Cello',
  contrabass: 'Contrabass',
  tremolo_strings: 'Tremolo Strings',
  pizzicato_strings: 'Pizzicato Strings',
  orchestral_harp: 'Orchestral Harp',
  timpani: 'Timpani',
  string_ensemble_1: 'String Ensemble 1',
  string_ensemble_2: 'String Ensemble 2',
  synth_strings_1: 'SynthStrings 1',
  synth_strings_2: 'SynthStrings 2',
  choir_aahs: 'Choir Aahs',
  voice_oohs: 'Voice Oohs',
  synth_choir: 'Synth Voice',
  orchestra_hit: 'Orchestra Hit',
  trumpet: 'Trumpet',
  trombone: 'Trombone',
  tuba: 'Tuba',
  muted_trumpet: 'Muted Trumpet',
  french_horn: 'French Horn',
  brass_section: 'Brass Section',
  synth_brass_1: 'SynthBrass 1',
  synth_brass_2: 'SynthBrass 2',
  soprano_sax: 'Soprano Sax',
  alto_sax: 'Alto Sax',
  tenor_sax: 'Tenor Sax',
  baritone_sax: 'Baritone Sax',
  oboe: 'Oboe',
  english_horn: 'English Horn',
  bassoon: 'Bassoon',
  clarinet: 'Clarinet',
  piccolo: 'Piccolo',
  flute: 'Flute',
  recorder: 'Recorder',
  pan_flute: 'Pan Flute',
  blown_bottle: 'Blown Bottle',
  shakuhachi: 'Shakuhachi',
  whistle: 'Whistle',
  ocarina: 'Ocarina',
  lead_1_square: 'Lead 1 (square)',
  lead_2_sawtooth: 'Lead 2 (sawtooth)',
  lead_3_calliope: 'Lead 3 (calliope)',
  lead_4_chiff: 'Lead 4 (chiff)',
  lead_5_charang: 'Lead 5 (charang)',
  lead_6_voice: 'Lead 6 (voice)',
  lead_7_fifths: 'Lead 7 (fifths)',
  lead_8_bass__lead: 'Lead 8 (bass + lead)',
  pad_1_new_age: 'Pad 1 (new age)',
  pad_2_warm: 'Pad 2 (warm)',
  pad_3_polysynth: 'Pad 3 (polysynth)',
  pad_4_choir: 'Pad 4 (choir)',
  pad_5_bowed: 'Pad 5 (bowed)',
  pad_6_metallic: 'Pad 6 (metallic)',
  pad_7_halo: 'Pad 7 (halo)',
  pad_8_sweep: 'Pad 8 (sweep)',
  fx_1_rain: 'FX 1 (rain)',
  fx_2_soundtrack: 'FX 2 (soundtrack)',
  fx_3_crystal: 'FX 3 (crystal)',
  fx_4_atmosphere: 'FX 4 (atmosphere)',
  fx_5_brightness: 'FX 5 (brightness)',
  fx_6_goblins: 'FX 6 (goblins)',
  fx_7_echoes: 'FX 7 (echoes)',
  fx_8_scifi: 'FX 8 (sci-fi)',
  sitar: 'Sitar',
  banjo: 'Banjo',
  shamisen: 'Shamisen',
  koto: 'Koto',
  kalimba: 'Kalimba',
  bagpipe: 'Bag pipe',
  fiddle: 'Fiddle',
  shanai: 'Shanai',
  tinkle_bell: 'Tinkle Bell',
  agogo: 'Agogo',
  steel_drums: 'Steel Drums',
  woodblock: 'Woodblock',
  taiko_drum: 'Taiko Drum',
  melodic_tom: 'Melodic Tom',
  synth_drum: 'Synth Drum',
  reverse_cymbal: 'Reverse Cymbal',
  guitar_fret_noise: 'Guitar Fret Noise',
  breath_noise: 'Breath Noise',
  seashore: 'Seashore',
  bird_tweet: 'Bird Tweet',
  telephone_ring: 'Telephone Ring',
  helicopter: 'Helicopter',
  applause: 'Applause',
  gunshot: 'Gunshot'
};

export function clampMidi(midi) {
  return Math.max(0, Math.min(127, Math.round(midi)));
}

export function isBlackMidi(midi) {
  return BLACK_SEMITONES.has(((midi % 12) + 12) % 12);
}

export function midiToName(midi) {
  const s = ((midi % 12) + 12) % 12;
  return NOTE_NAMES_EN[s] || '???';
}

export function midiToSolfege(midi) {
  const s = ((midi % 12) + 12) % 12;
  return NOTE_NAMES_SOLFEGE[s] || '???';
}

export function midiToFullName(midi, solfege = false) {
  const m = clampMidi(midi);
  const oct = Math.floor(m / 12) - 1;
  const base = solfege ? midiToSolfege(m) : midiToName(m);
  return `${base}${oct}`;
}

export function createEmptyCustomChords() {
  return Array.from({ length: MAX_CUSTOM_CHORDS }, () => new Array(CHORD_MAX_OFFSETS).fill(0));
}

export function cloneCustomChords(chords) {
  if (!Array.isArray(chords)) return createEmptyCustomChords();
  return Array.from({ length: MAX_CUSTOM_CHORDS }, (_, i) => {
    const src = chords[i];
    return Array.from({ length: CHORD_MAX_OFFSETS }, (_, j) => {
      const v = Number(src?.[j] ?? 0);
      if (!Number.isFinite(v)) return 0;
      return Math.max(-24, Math.min(24, Math.trunc(v)));
    });
  });
}

export function resolveChordNotes(entry, customChords = null, semitoneShift = 0) {
  if (!entry || entry.type !== ACT.CHORD) return [];
  const rootMidi = clampMidi(entry.param1 ?? 0);
  const chordId = entry.param2 ?? 0;
  const notes = [];
  const pushUnique = (n) => {
    const clamped = clampMidi(n);
    if (notes.length < CHORD_MAX_NOTES && !notes.includes(clamped)) {
      notes.push(clamped);
    }
  };

  const preset = CHORD_PRESET_META[chordId];
  if (preset) {
    if (preset.folded) {
      const baseOct = Math.floor(rootMidi / 12) * 12;
      const rootPc = rootMidi % 12;
      for (const iv of preset.intervals) {
        pushUnique(baseOct + ((rootPc + iv) % 12) + semitoneShift);
      }
      return notes;
    }
    for (const iv of preset.intervals) {
      pushUnique(rootMidi + iv + semitoneShift);
    }
    return notes;
  }

  if (chordId >= CHORD_CUSTOM_BASE && chordId < CHORD_CUSTOM_BASE + MAX_CUSTOM_CHORDS) {
    const offsets = customChords?.[chordId - CHORD_CUSTOM_BASE];
    pushUnique(rootMidi + semitoneShift);
    if (Array.isArray(offsets)) {
      for (let i = 0; i < CHORD_MAX_OFFSETS; i++) {
        if (offsets[i] !== 0) {
          pushUnique(rootMidi + offsets[i] + semitoneShift);
        }
      }
    }
    return notes;
  }

  for (const iv of CHORD_PRESET_META[CHORD_PRESET.MAJ].intervals) {
    pushUnique(rootMidi + iv + semitoneShift);
  }
  return notes;
}

export function matchBuiltInChord(sortedNotes) {
  if (!Array.isArray(sortedNotes) || sortedNotes.length < 2) return null;
  const root = sortedNotes[0];
  const rel = sortedNotes.map((n) => n - root);
  for (const [idStr, meta] of Object.entries(CHORD_PRESET_META)) {
    if (meta.folded) continue;
    if (meta.intervals.length === rel.length && meta.intervals.every((v, idx) => v === rel[idx])) {
      return { root, presetId: Number(idStr) };
    }
  }
  return null;
}

export function formatChordParts(entry, customChords = null, { solfege = false, semitoneShift = 0 } = {}) {
  if (!entry || entry.type !== ACT.CHORD) return { root: '', quality: '', rootMidi: null, isCustom: false };
  const shiftedRoot = clampMidi((entry.param1 ?? 0) + semitoneShift);
  const rootName = solfege ? midiToSolfege(shiftedRoot) : midiToName(shiftedRoot);
  const chordId = entry.param2 ?? 0;
  const preset = CHORD_PRESET_META[chordId];
  if (preset) {
    return { root: rootName, quality: preset.short, rootMidi: shiftedRoot, isCustom: false };
  }
  if (chordId >= CHORD_CUSTOM_BASE && chordId < CHORD_CUSTOM_BASE + MAX_CUSTOM_CHORDS) {
    const notes = resolveChordNotes(entry, customChords, semitoneShift).slice().sort((a, b) => a - b);
    const matched = matchBuiltInChord(notes);
    if (matched) {
      const mName = solfege ? midiToSolfege(matched.root) : midiToName(matched.root);
      return { root: mName, quality: CHORD_PRESET_META[matched.presetId].short, rootMidi: matched.root, isCustom: false };
    }
    return { root: rootName, quality: '*', rootMidi: shiftedRoot, isCustom: true };
  }
  return { root: rootName, quality: 'M', rootMidi: shiftedRoot, isCustom: false };
}

export function formatChordLabel(entry, customChords = null, opts = {}) {
  const parts = formatChordParts(entry, customChords, opts);
  if (!parts.root) return '';
  return parts.isCustom ? `${parts.root}*` : `${parts.root}${parts.quality}`;
}

export function formatChordTooltip(entry, customChords = null, { solfege = false, semitoneShift = 0 } = {}) {
  if (!entry || entry.type !== ACT.CHORD) return '';
  const notes = resolveChordNotes(entry, customChords, semitoneShift);
  const noteNames = notes.map((m) => midiToFullName(m, solfege)).join(' ');
  const shiftedRoot = clampMidi((entry.param1 ?? 0) + semitoneShift);
  const rootName = solfege ? midiToSolfege(shiftedRoot) : midiToName(shiftedRoot);
  const chordId = entry.param2 ?? 0;
  const preset = CHORD_PRESET_META[chordId];
  if (preset) {
    return `${rootName} ${preset.label} (${noteNames})`;
  }
  const sorted = notes.slice().sort((a, b) => a - b);
  const matched = matchBuiltInChord(sorted);
  if (matched) {
    const mName = solfege ? midiToSolfege(matched.root) : midiToName(matched.root);
    return `${mName} ${CHORD_PRESET_META[matched.presetId].label} (${noteNames})`;
  }
  return `Custom Chord (${noteNames})`;
}

export function formatKeyLabel(entry, { solfege = false, semitoneShift = 0, includeOctave = false, customChords = null } = {}) {
  if (!entry) return '';
  switch (entry.type) {
    case ACT.NOTE: {
      const m = clampMidi(entry.param1 + semitoneShift);
      return includeOctave ? midiToFullName(m, solfege) : (solfege ? midiToSolfege(m) : midiToName(m));
    }
    case ACT.CHORD:
      return formatChordLabel(entry, customChords, { solfege, semitoneShift });
    case ACT.SLOT_SET:
      return `S${(entry.param1 ?? 0) + 1}`;
    case ACT.MIDI_CC:
      return `CC${entry.param1 ?? 0}`;
    default:
      return ACTION_META[entry.type]?.short ?? '?';
  }
}

export function cloneEntry(entry) {
  return {
    type: entry?.type ?? ACT.NONE,
    param1: entry?.param1 ?? 0,
    param2: entry?.param2 ?? 0
  };
}

export function cloneLayer(layer) {
  return layer.map(cloneEntry);
}

export function cloneSlot(slot) {
  return {
    name: slot.name,
    layers: [cloneLayer(slot.layers[0]), cloneLayer(slot.layers[1])]
  };
}

export function entriesEqual(a, b) {
  return (a?.type ?? 0) === (b?.type ?? 0) &&
         (a?.param1 ?? 0) === (b?.param1 ?? 0) &&
         (a?.param2 ?? 0) === (b?.param2 ?? 0);
}

const kNote = (midi) => ({ type: ACT.NOTE, param1: clampMidi(midi), param2: 0 });
const kAct = (type, param1 = 0, param2 = 0) => ({ type, param1, param2 });

function applyDefaultFnControls(fnLayer) {
  fnLayer[0 * MATRIX_COLS + 0] = kAct(ACT.BOOTLOADER);
  fnLayer[1 * MATRIX_COLS + 0] = kAct(ACT.TRANSPOSE_DOWN);
  fnLayer[2 * MATRIX_COLS + 0] = kAct(ACT.TRANSPOSE_UP);
  fnLayer[3 * MATRIX_COLS + 0] = kAct(ACT.TRANSPOSE_RESET);
  fnLayer[4 * MATRIX_COLS + 0] = kAct(ACT.NONE);
  for (let s = 0; s < NUM_SLOTS; s++) {
    fnLayer[0 * MATRIX_COLS + 1 + s] = kAct(ACT.SLOT_SET, s, 0);
  }
}

function buildFromMatrix(name, rows) {
  const base = [];
  for (let r = 0; r < MATRIX_ROWS; r++) {
    for (let c = 0; c < MATRIX_COLS; c++) {
      base.push(kNote(rows[r][c]));
    }
  }
  base[0 * MATRIX_COLS + 0] = kAct(ACT.OCTAVE_DOWN);
  base[2 * MATRIX_COLS + 0] = kAct(ACT.OCTAVE_UP);
  base[4 * MATRIX_COLS + 0] = kAct(ACT.FN);

  const fn = cloneLayer(base);
  applyDefaultFnControls(fn);
  return { name, layers: [base, fn] };
}

export function createCSystemTemplate() {
  return buildFromMatrix('C-System', [
    [ 0, 55, 58, 61, 64, 67, 70, 73, 76, 79, 82, 85],
    [54, 57, 60, 63, 66, 69, 72, 75, 78, 81, 84, 87],
    [ 0, 56, 59, 62, 65, 68, 71, 74, 77, 80, 83, 86],
    [55, 58, 61, 64, 67, 70, 73, 76, 79, 82, 85, 88],
    [ 0, 57, 60, 63, 66, 69, 72, 75, 78, 81, 84, 87]
  ]);
}

export function createBSystemTemplate() {
  const starts = [55, 56, 57, 55, 56];
  const rows = starts.map((s, r) =>
    Array.from({ length: MATRIX_COLS }, (_, c) => {
      const offset = (r === 0 || r === 2 || r === 4) ? 1 : 0;
      return (offset && c === 0) ? 0 : s + (c - offset) * 3;
    })
  );
  return buildFromMatrix('B-System', rows);
}

export function createIsomorphicTemplate() {
  const starts = [62, 57, 52, 47, 42];
  const rows = starts.map((s) => Array.from({ length: MATRIX_COLS }, (_, c) => s + c * 2));
  return buildFromMatrix('Isomorphic', rows);
}

export function createChromaticTemplate() {
  let note = 36;
  const rows = Array.from({ length: MATRIX_ROWS }, () =>
    Array.from({ length: MATRIX_COLS }, () => Math.min(127, note++))
  );
  return buildFromMatrix('Chromatic', rows);
}

export function createCustomEmptyTemplate(name = 'Custom') {
  const base = Array.from({ length: MATRIX_KEYS }, () => kAct(ACT.NONE));
  base[0 * MATRIX_COLS + 0] = kAct(ACT.OCTAVE_DOWN);
  base[2 * MATRIX_COLS + 0] = kAct(ACT.OCTAVE_UP);
  base[4 * MATRIX_COLS + 0] = kAct(ACT.FN);

  const fn = cloneLayer(base);
  applyDefaultFnControls(fn);
  return { name, layers: [base, fn] };
}

export function createStradellaTemplate() {
  const fifths = [1, 8, 3, 10, 5, 0, 7, 2, 9, 4, 11, 6];
  const base = Array.from({ length: MATRIX_KEYS }, () => kAct(ACT.NONE));
  for (let r = 0; r < MATRIX_ROWS; r++) {
    const startCol = (r === 0 || r === 2 || r === 4) ? 1 : 0;
    for (let c = startCol; c < MATRIX_COLS; c++) {
      const idx = r * MATRIX_COLS + c;
      const pc = fifths[c];
      if (r === 0) {
        base[idx] = kNote(36 + ((pc + 4) % 12));
      } else if (r === 1) {
        base[idx] = kNote(36 + pc);
      } else if (r === 2) {
        base[idx] = kAct(ACT.CHORD, 48 + pc, CHORD_PRESET.STRADELLA_MAJ);
      } else if (r === 3) {
        base[idx] = kAct(ACT.CHORD, 48 + pc, CHORD_PRESET.STRADELLA_MIN);
      } else {
        base[idx] = kAct(ACT.CHORD, 48 + pc, CHORD_PRESET.STRADELLA_7);
      }
    }
  }
  base[0 * MATRIX_COLS + 0] = kAct(ACT.OCTAVE_DOWN);
  base[2 * MATRIX_COLS + 0] = kAct(ACT.OCTAVE_UP);
  base[4 * MATRIX_COLS + 0] = kAct(ACT.FN);

  const fn = cloneLayer(base);
  applyDefaultFnControls(fn);
  return { name: 'Stradella', layers: [base, fn] };
}

export function createDefaultSlot(slotIdx) {
  switch (slotIdx) {
    case 0:
      return createCSystemTemplate();
    case 1:
      return createBSystemTemplate();
    case 2:
      return createIsomorphicTemplate();
    case 3:
      return createChromaticTemplate();
    case 4:
      return createStradellaTemplate();
    default:
      return createCustomEmptyTemplate(getSlotName(slotIdx));
  }
}

export function createDefaultSlots() {
  return Array.from({ length: NUM_SLOTS }, (_, idx) => createDefaultSlot(idx));
}

export function transposeLayer(layer, semitones) {
  return layer.map((entry) => {
    if (entry.type !== ACT.NOTE && entry.type !== ACT.CHORD) return cloneEntry(entry);
    return {
      ...entry,
      param1: clampMidi(entry.param1 + semitones)
    };
  });
}

export function mirrorLayer(layer) {
  const out = cloneLayer(layer);
  for (let r = 0; r < MATRIX_ROWS; r++) {
    const startCol = (r === 0 || r === 2 || r === 4) ? 1 : 0;
    const endCol = MATRIX_COLS - 1;
    let left = startCol;
    let right = endCol;
    while (left < right) {
      const idxL = r * MATRIX_COLS + left;
      const idxR = r * MATRIX_COLS + right;
      const tmp = out[idxL];
      out[idxL] = out[idxR];
      out[idxR] = tmp;
      left++;
      right--;
    }
  }
  return out;
}

export function autoFillRow(layer, row, startMidi, stepSemitones, includeFirstCol = false) {
  const out = cloneLayer(layer);
  const startCol = includeFirstCol || (row === 1 || row === 3) ? 0 : 1;
  let note = startMidi;
  for (let c = startCol; c < MATRIX_COLS; c++) {
    const idx = row * MATRIX_COLS + c;
    out[idx] = { type: ACT.NOTE, param1: clampMidi(note), param2: 0 };
    note += stepSemitones;
  }
  return out;
}
