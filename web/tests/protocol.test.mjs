import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  CMD,
  buildCommandFrame,
  compareSemver,
  crc32,
  crc8,
  decode7Bit,
  encode7Bit,
  encodeChordsPayload,
  encodeLayerPayload,
  encodeSettingsPayload,
  inspectFirmwareBinary,
  parseChordsResponse,
  parseInfoResponse,
  parseLayerResponse,
  parseSettingsResponse,
  parseSysExMessage
} from '../js/protocol.js';
import {
  ACT,
  ACTION_META,
  CHORD_CUSTOM_BASE,
  CHORD_PRESET,
  MATRIX_COLS,
  MATRIX_KEYS,
  SLOT_NAMES,
  autoFillRow,
  createCSystemTemplate,
  createDefaultSlots,
  createEmptyCustomChords,
  createStradellaTemplate,
  formatChordParts,
  formatKeyLabel,
  getSlotName,
  matchBuiltInChord,
  mirrorLayer,
  resolveChordNotes,
  transposeLayer
} from '../js/notes.js';

test('CRC32 and CRC8 match C firmware standard vectors', () => {
  const vec = new TextEncoder().encode('123456789');
  assert.equal(crc32(vec), 0xCBF43926);
  assert.equal(crc8(vec), 0xF4);
});

test('7-bit SysEx codec round-trips arbitrary binary bytes 0..200', () => {
  for (let len = 0; len <= 200; len++) {
    const raw = new Uint8Array(len);
    for (let i = 0; i < len; i++) {
      raw[i] = (i * 37 + 0x80) & 0xFF;
    }
    const enc = encode7Bit(raw);
    for (const b of enc) {
      assert.equal(b & 0x80, 0, 'encoded SysEx byte must be 7-bit safe');
    }
    const dec = decode7Bit(enc);
    assert.deepEqual(dec, raw);
  }
  assert.equal(decode7Bit(new Uint8Array([0x80, 0x01])), null);
  assert.equal(decode7Bit(new Uint8Array([0x00])), null);
});

test('Command frame builder & parser round-trip', () => {
  const payload = new Uint8Array([0xAA, 0x55, 0xFF, 0x00, 0x7F, 0x80]);
  const frame = buildCommandFrame(CMD.SET_KEY, 42, payload);
  assert.equal(frame[0], 0xF0);
  assert.equal(frame[frame.length - 1], 0xF7);

  const parsed = parseSysExMessage(frame);
  assert.equal(parsed.kind, 'response');
  assert.equal(parsed.cmd, CMD.SET_KEY);
  assert.equal(parsed.seq, 42);
  assert.deepEqual(parsed.raw, payload);

  // Corrupt CRC
  const bad = new Uint8Array(frame);
  bad[bad.length - 2] ^= 0x01;
  assert.equal(parseSysExMessage(bad), null);
});

test('Telemetry matrix and state event parsers', () => {
  const m = parseSysExMessage(new Uint8Array([0xF0, 0x7D, 0x50, 0x44, 0x03, 17, 0x03, 60, 0xF7]));
  assert.deepEqual(m, { kind: 'matrix', keyIdx: 17, pressed: true, layer: 1, midiNote: 60 });

  const s = parseSysExMessage(new Uint8Array([0xF0, 0x7D, 0x50, 0x44, 0x04, 2, 65, 62, 1, 0xF7]));
  assert.deepEqual(s, { kind: 'state', activeSlot: 2, octave: 1, transpose: -2, activeLayer: 1 });
});

test('Layer and settings encode/decode round-trip', () => {
  const slots = createDefaultSlots();
  const cSys = createCSystemTemplate();
  assert.equal(cSys.layers[0].length, MATRIX_KEYS);
  assert.equal(cSys.layers[0][0].type, ACT.OCTAVE_DOWN);
  assert.equal(cSys.layers[0][24].type, ACT.OCTAVE_UP);
  assert.equal(cSys.layers[0][48].type, ACT.FN);
  assert.equal(slots.length, 8);
  assert.equal(slots[4].name, 'Stradella');
  assert.equal(slots[5].name, 'Custom 1');
  assert.equal(slots[6].name, 'Custom 2');
  assert.equal(slots[7].name, 'Custom 3');
  assert.equal(slots[5].layers[0][1].type, ACT.NONE);
  assert.equal(slots[7].layers[0][1].type, ACT.NONE);
  assert.equal(slots[5].layers[0][0].type, ACT.OCTAVE_DOWN);

  const layerBytes = encodeLayerPayload(1, 0, cSys.layers[0]);
  const parsedLayer = parseLayerResponse(layerBytes);
  assert.equal(parsedLayer.slot, 1);
  assert.equal(parsedLayer.layer, 0);
  assert.deepEqual(parsedLayer.entries, cSys.layers[0]);

  const settings = {
    midiChannel: 3,
    velocity: 112,
    defaultOctave: -1,
    defaultTranspose: 5,
    activeSlot: 5,
    debouncePressMs: 3,
    debounceReleaseMs: 6,
    dupNoteMode: 1
  };
  const parsedSettings = parseSettingsResponse(encodeSettingsPayload(settings));
  assert.deepEqual(parsedSettings, settings);
});

test('Keymap transforms (transpose, mirror, row auto-fill)', () => {
  const cSys = createCSystemTemplate();
  const tr = transposeLayer(cSys.layers[0], 2);
  assert.equal(tr[1].param1, cSys.layers[0][1].param1 + 2);
  assert.equal(tr[0].type, ACT.OCTAVE_DOWN);

  const mir = mirrorLayer(cSys.layers[0]);
  assert.equal(mir[1].param1, cSys.layers[0][11].param1);
  assert.equal(mir[0].type, ACT.OCTAVE_DOWN); // control key at [0,0] stays in place

  const filled = autoFillRow(cSys.layers[0], 1, 48, 3);
  assert.equal(filled[12].param1, 48);
  assert.equal(filled[13].param1, 51);
  assert.equal(filled[23].param1, 48 + 11 * 3);
});

test('Inspect compiled RP2040 app binary matches manifest.json', () => {
  const testDir = path.dirname(fileURLToPath(import.meta.url));
  const distDir = path.resolve(testDir, '../../firmware/dist');
  const manifestPath = path.join(distDir, 'manifest.json');
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  const binPath = path.join(distDir, manifest.file);
  const bin = new Uint8Array(fs.readFileSync(binPath));

  const inspected = inspectFirmwareBinary(bin);
  assert.equal(inspected.valid, true);
  assert.equal(inspected.version, manifest.version);
  assert.equal(inspected.size, manifest.size);
  assert.equal(inspected.crc32, manifest.crc32_u32);
  assert.equal(compareSemver('9.0.0', manifest.version), 1);
  assert.equal(compareSemver(manifest.version, manifest.version), 0);
  assert.equal(compareSemver('2.2.0', manifest.version), -1);
});

test('Info response parser decodes 20-byte device info payload', () => {
  const raw = new Uint8Array([
    2, 0, 0, 1, 1, 5, 12, 4, 1, 64, 67, 0,
    0xE6, 0x61, 0x41, 0x03, 0xE3, 0x11, 0x22, 0x33
  ]);
  const info = parseInfoResponse(raw);
  assert.equal(info.version, '2.0.0');
  assert.equal(info.activeSlot, 1);
  assert.equal(info.transpose, 3);
  assert.equal(info.uid, 'E6614103E3112233');
});

test('Client-side SLOT_NAMES and getSlotName provide 8-slot and legacy 7-slot labels', () => {
  assert.deepEqual(SLOT_NAMES, [
    'C-System',
    'B-System',
    'Isomorphic',
    'Chromatic',
    'Stradella',
    'Custom 1',
    'Custom 2',
    'Custom 3'
  ]);
  for (let i = 0; i < 8; i++) {
    assert.equal(getSlotName(i), SLOT_NAMES[i]);
  }
  assert.equal(getSlotName(4, 7), 'Custom 1');
  assert.equal(getSlotName(9), 'Layout 10');
});

test('Chords codec, Stradella template, chord resolution, and built-in matching match firmware', () => {
  const table = createEmptyCustomChords();
  table[0] = [7, 14, -12, 24, 0];
  table[31] = [-24, 4, 7, 11, 14];
  const encoded = encodeChordsPayload(table);
  assert.equal(encoded.length, 32 * 5);
  const decoded = parseChordsResponse(encoded);
  assert.deepEqual(decoded[0], [7, 14, -12, 24, 0]);
  assert.deepEqual(decoded[31], [-24, 4, 7, 11, 14]);

  const stradella = createStradellaTemplate();
  assert.equal(stradella.name, 'Stradella');
  const base = stradella.layers[0];
  assert.equal(base[0 * MATRIX_COLS + 5].type, ACT.NOTE);
  assert.equal(base[0 * MATRIX_COLS + 5].param1, 40); // E2 counterbass
  assert.equal(base[1 * MATRIX_COLS + 5].param1, 36); // C2 bass
  assert.deepEqual(base[2 * MATRIX_COLS + 5], { type: ACT.CHORD, param1: 48, param2: CHORD_PRESET.STRADELLA_MAJ });
  assert.deepEqual(base[3 * MATRIX_COLS + 5], { type: ACT.CHORD, param1: 48, param2: CHORD_PRESET.STRADELLA_MIN });
  assert.deepEqual(base[4 * MATRIX_COLS + 5], { type: ACT.CHORD, param1: 48, param2: CHORD_PRESET.STRADELLA_7 });

  assert.deepEqual(resolveChordNotes({ type: ACT.CHORD, param1: 48, param2: CHORD_PRESET.MAJ }), [48, 52, 55]);
  assert.deepEqual(resolveChordNotes({ type: ACT.CHORD, param1: 55, param2: CHORD_PRESET.STRADELLA_MAJ }), [55, 59, 50]);
  assert.deepEqual(resolveChordNotes({ type: ACT.CHORD, param1: 55, param2: CHORD_PRESET.STRADELLA_7 }), [55, 59, 53]);
  assert.deepEqual(resolveChordNotes({ type: ACT.CHORD, param1: 48, param2: CHORD_CUSTOM_BASE }, table, 12), [60, 67, 74, 48, 84]);

  assert.deepEqual(matchBuiltInChord([48, 52, 55, 59]), { root: 48, presetId: CHORD_PRESET.MAJ7 });
  assert.equal(matchBuiltInChord([48, 55, 62]), null);

  assert.equal(formatKeyLabel({ type: ACT.CHORD, param1: 48, param2: CHORD_PRESET.STRADELLA_MAJ }), 'CM');
  assert.equal(formatKeyLabel({ type: ACT.CHORD, param1: 48, param2: CHORD_PRESET.STRADELLA_MIN }), 'Cm');
  assert.equal(formatKeyLabel({ type: ACT.CHORD, param1: 48, param2: CHORD_PRESET.STRADELLA_7 }), 'C7');
  assert.equal(formatKeyLabel({ type: ACT.CHORD, param1: 48, param2: CHORD_PRESET.MAJ7 }), 'CM7');
  assert.equal(formatKeyLabel({ type: ACT.CHORD, param1: 48, param2: CHORD_PRESET.STRADELLA_MAJ }, { solfege: true }), 'DoM');
  assert.equal(formatKeyLabel({ type: ACT.CHORD, param1: 48, param2: CHORD_PRESET.STRADELLA_MIN }, { solfege: true }), 'Dom');
  assert.equal(formatKeyLabel({ type: ACT.CHORD, param1: 48, param2: CHORD_PRESET.STRADELLA_7 }, { solfege: true }), 'Do7');
  assert.equal(formatKeyLabel({ type: ACT.CHORD, param1: 48, param2: CHORD_PRESET.MAJ7 }, { solfege: true }), 'DoM7');

  assert.deepEqual(formatChordParts({ type: ACT.CHORD, param1: 48, param2: CHORD_PRESET.STRADELLA_MAJ }, null, { solfege: true }), {
    root: 'Do', quality: 'M', rootMidi: 48, isCustom: false
  });
  assert.deepEqual(formatChordParts({ type: ACT.CHORD, param1: 48, param2: CHORD_PRESET.MIN }), {
    root: 'C', quality: 'm', rootMidi: 48, isCustom: false
  });
  assert.deepEqual(formatChordParts({ type: ACT.CHORD, param1: 49, param2: CHORD_PRESET.MAJ7 }, null, { solfege: true }), {
    root: 'R\u00E9\u266D', quality: 'M7', rootMidi: 49, isCustom: false
  });
  assert.deepEqual(formatChordParts({ type: ACT.CHORD, param1: 48, param2: CHORD_CUSTOM_BASE }, table, { solfege: true }), {
    root: 'Do', quality: '*', rootMidi: 48, isCustom: true
  });
});

test('ACTION_META covers all ACT values and formatKeyLabel renders every default slot cleanly', () => {
  for (const actVal of Object.values(ACT)) {
    assert.ok(ACTION_META[actVal], `Missing ACTION_META entry for action ${actVal}`);
    assert.equal(typeof ACTION_META[actVal].short, 'string');
    assert.equal(typeof ACTION_META[actVal].label, 'string');
  }

  assert.equal(formatKeyLabel({ type: ACT.NONE, param1: 0, param2: 0 }), '');
  assert.equal(formatKeyLabel({ type: ACT.OCTAVE_DOWN, param1: 0, param2: 0 }), 'OCT\u2212');
  assert.equal(formatKeyLabel({ type: ACT.OCTAVE_UP, param1: 0, param2: 0 }), 'OCT+');
  assert.equal(formatKeyLabel({ type: ACT.FN, param1: 0, param2: 0 }), 'Fn');
  assert.equal(formatKeyLabel({ type: ACT.SLOT_SET, param1: 0, param2: 0 }), 'S1');
  assert.equal(formatKeyLabel({ type: ACT.MIDI_CC, param1: 64, param2: 127 }), 'CC64');
  assert.equal(formatKeyLabel({ type: ACT.BOOTLOADER, param1: 0, param2: 0 }), 'BOOT');
  assert.equal(formatKeyLabel({ type: 255, param1: 0, param2: 0 }), '?');

  const slots = createDefaultSlots();
  for (const slot of slots) {
    for (const layer of slot.layers) {
      assert.equal(layer.length, MATRIX_KEYS);
      for (const entry of layer) {
        for (const opts of [
          { solfege: false, semitoneShift: 0, includeOctave: false },
          { solfege: true, semitoneShift: 12, includeOctave: true }
        ]) {
          const lbl = formatKeyLabel(entry, opts);
          assert.equal(typeof lbl, 'string');
          assert.notEqual(lbl, '?');
        }
      }
    }
  }
});
