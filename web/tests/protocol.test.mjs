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
  encodeLayerPayload,
  encodeSettingsPayload,
  inspectFirmwareBinary,
  parseInfoResponse,
  parseLayerResponse,
  parseSettingsResponse,
  parseSysExMessage
} from '../js/protocol.js';
import {
  ACT,
  ACTION_META,
  MATRIX_KEYS,
  SLOT_NAMES,
  autoFillRow,
  createCSystemTemplate,
  createDefaultSlots,
  formatKeyLabel,
  getSlotName,
  mirrorLayer,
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
  assert.equal(slots.length, 7);
  assert.equal(slots[4].name, 'Custom 1');
  assert.equal(slots[5].name, 'Custom 2');
  assert.equal(slots[6].name, 'Custom 3');
  assert.equal(slots[4].layers[0][1].type, ACT.NONE);
  assert.equal(slots[6].layers[0][1].type, ACT.NONE);
  assert.equal(slots[4].layers[0][0].type, ACT.OCTAVE_DOWN);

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
  assert.equal(compareSemver('2.3.1', manifest.version), 1);
  assert.equal(compareSemver('2.3.0', manifest.version), 0);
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

test('Client-side SLOT_NAMES and getSlotName provide fixed 7-slot labels', () => {
  assert.deepEqual(SLOT_NAMES, [
    'C-System',
    'B-System',
    'Isomorphic',
    'Chromatic',
    'Custom 1',
    'Custom 2',
    'Custom 3'
  ]);
  for (let i = 0; i < 7; i++) {
    assert.equal(getSlotName(i), SLOT_NAMES[i]);
  }
  assert.equal(getSlotName(9), 'Layout 10');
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
