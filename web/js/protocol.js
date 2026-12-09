import { CHORD_MAX_OFFSETS, MAX_CUSTOM_CHORDS, MATRIX_KEYS } from './notes.js';

export const SYSEX_START = 0xF0;
export const SYSEX_END = 0xF7;
export const SYSEX_MFG_ID = 0x7D;
export const SYSEX_PROD_P = 0x50;
export const SYSEX_PROD_D = 0x44;

export const EVT_MATRIX = 0x03;
export const EVT_STATE = 0x04;

export const CMD = {
  GET_INFO: 0x01,
  SET_TELEMETRY: 0x02,
  GET_LAYER: 0x11,
  SET_KEY: 0x12,
  SET_LAYER: 0x13,
  SET_ACTIVE_SLOT: 0x15,
  GET_SETTINGS: 0x16,
  SET_SETTINGS: 0x17,
  SAVE_CONFIG: 0x18,
  RELOAD_CONFIG: 0x19,
  FACTORY_RESET: 0x1A,
  GET_CHORDS: 0x1B,
  SET_CHORDS: 0x1C,
  OTA_BEGIN: 0x20,
  OTA_CHUNK: 0x21,
  OTA_FINISH: 0x22,
  REBOOT_BOOTSEL: 0x2F
};

export const STATUS_MESSAGES = {
  0x00: 'OK',
  0x01: 'Bad SysEx frame or checksum',
  0x02: 'Invalid argument',
  0x03: 'Unknown command',
  0x04: 'Flash write failed',
  0x05: 'Invalid OTA state',
  0x06: 'Firmware CRC32 mismatch',
  0x07: 'Firmware size out of range'
};

export const DEFAULT_SETTINGS = {
  midiChannel: 0,
  velocity: 100,
  defaultOctave: 0,
  defaultTranspose: 0,
  activeSlot: 0,
  debouncePressMs: 5,
  debounceReleaseMs: 5,
  dupNoteMode: 0
};

export function crc32(bytes) {
  let c = 0xFFFFFFFF;
  for (let i = 0; i < bytes.length; i++) {
    c ^= bytes[i];
    for (let b = 0; b < 8; b++) {
      const mask = -(c & 1);
      c = (c >>> 1) ^ (0xEDB88320 & mask);
    }
  }
  return (c ^ 0xFFFFFFFF) >>> 0;
}

export function crc8(bytes) {
  let crc = 0x00;
  for (let i = 0; i < bytes.length; i++) {
    crc ^= bytes[i] & 0xFF;
    for (let b = 0; b < 8; b++) {
      if (crc & 0x80) {
        crc = ((crc << 1) ^ 0x07) & 0xFF;
      } else {
        crc = (crc << 1) & 0xFF;
      }
    }
  }
  return crc;
}

export function encode7Bit(raw) {
  if (!raw || raw.length === 0) return new Uint8Array(0);
  const full = Math.floor(raw.length / 7);
  const rem = raw.length % 7;
  const out = new Uint8Array(full * 8 + (rem ? 1 + rem : 0));

  let inIdx = 0;
  let outIdx = 0;
  while (inIdx < raw.length) {
    const chunk = Math.min(7, raw.length - inIdx);
    let msb = 0;
    for (let i = 0; i < chunk; i++) {
      const b = raw[inIdx + i] & 0xFF;
      if (b & 0x80) msb |= (1 << i);
      out[outIdx + 1 + i] = b & 0x7F;
    }
    out[outIdx] = msb;
    inIdx += chunk;
    outIdx += 1 + chunk;
  }
  return out;
}

export function decode7Bit(encoded) {
  if (!encoded || encoded.length === 0) return new Uint8Array(0);
  const out = [];
  let inIdx = 0;
  while (inIdx < encoded.length) {
    const msb = encoded[inIdx++];
    if (msb & 0x80) return null;
    const avail = encoded.length - inIdx;
    if (avail === 0) return null;
    const chunk = Math.min(7, avail);
    for (let i = 0; i < chunk; i++) {
      const lo = encoded[inIdx++];
      if (lo & 0x80) return null;
      out.push(lo | (((msb >> i) & 1) << 7));
    }
  }
  return new Uint8Array(out);
}

export function buildCommandFrame(cmd, seq, rawPayload = new Uint8Array(0)) {
  const payload = rawPayload instanceof Uint8Array ? rawPayload : new Uint8Array(rawPayload);
  const crcInput = new Uint8Array(2 + payload.length);
  crcInput[0] = cmd & 0x7F;
  crcInput[1] = seq & 0x7F;
  crcInput.set(payload, 2);
  const crc7 = crc8(crcInput) & 0x7F;

  const packed = encode7Bit(payload);
  const frame = new Uint8Array(6 + packed.length + 2);
  frame[0] = SYSEX_START;
  frame[1] = SYSEX_MFG_ID;
  frame[2] = SYSEX_PROD_P;
  frame[3] = SYSEX_PROD_D;
  frame[4] = cmd & 0x7F;
  frame[5] = seq & 0x7F;
  frame.set(packed, 6);
  frame[6 + packed.length] = crc7;
  frame[7 + packed.length] = SYSEX_END;
  return frame;
}

export function parseSysExMessage(data) {
  if (!data || data.length < 7) return null;
  if (data[0] !== SYSEX_START || data[data.length - 1] !== SYSEX_END) return null;
  if (data[1] !== SYSEX_MFG_ID || data[2] !== SYSEX_PROD_P || data[3] !== SYSEX_PROD_D) return null;

  const tag = data[4];
  if (tag === EVT_MATRIX && data.length >= 9) {
    const keyIdx = data[5];
    const flags = data[6];
    const midiNote = data[7];
    return {
      kind: 'matrix',
      keyIdx,
      pressed: (flags & 1) !== 0,
      layer: (flags >> 1) & 1,
      midiNote
    };
  }

  if (tag === EVT_STATE && data.length >= 10) {
    return {
      kind: 'state',
      activeSlot: data[5],
      octave: data[6] - 64,
      transpose: data[7] - 64,
      activeLayer: data[8]
    };
  }

  if (data.length < 8) return null;
  const cmd = data[4];
  const seq = data[5];
  const rxCrc = data[data.length - 2];
  const packed = data.slice(6, data.length - 2);
  const raw = decode7Bit(packed);
  if (!raw) return null;

  const crcInput = new Uint8Array(2 + raw.length);
  crcInput[0] = cmd;
  crcInput[1] = seq;
  crcInput.set(raw, 2);
  const calcCrc = crc8(crcInput) & 0x7F;
  if (calcCrc !== rxCrc) return null;

  return { kind: 'response', cmd, seq, raw };
}

export function parseInfoResponse(raw) {
  if (!raw || raw.length < 20) return null;
  const uidBytes = raw.slice(12, 20);
  const uid = Array.from(uidBytes, (b) => b.toString(16).padStart(2, '0')).join('').toUpperCase();
  return {
    version: `${raw[0]}.${raw[1]}.${raw[2]}`,
    versionMajor: raw[0],
    versionMinor: raw[1],
    versionPatch: raw[2],
    protocolVersion: raw[3],
    hwRev: raw[4],
    rows: raw[5],
    cols: raw[6],
    numSlots: raw[7],
    activeSlot: raw[8],
    octave: raw[9] - 64,
    transpose: raw[10] - 64,
    activeLayer: raw[11],
    uid
  };
}

export function encodeLayerPayload(slot, layer, entries) {
  const out = new Uint8Array(2 + MATRIX_KEYS * 3);
  out[0] = slot & 0xFF;
  out[1] = layer & 0xFF;
  for (let i = 0; i < MATRIX_KEYS; i++) {
    const e = entries[i] || { type: 0, param1: 0, param2: 0 };
    out[2 + i * 3] = e.type & 0xFF;
    out[2 + i * 3 + 1] = e.param1 & 0xFF;
    out[2 + i * 3 + 2] = e.param2 & 0xFF;
  }
  return out;
}

export function parseLayerResponse(raw) {
  if (!raw || raw.length < 2 + MATRIX_KEYS * 3) return null;
  const entries = [];
  for (let i = 0; i < MATRIX_KEYS; i++) {
    entries.push({
      type: raw[2 + i * 3],
      param1: raw[2 + i * 3 + 1],
      param2: raw[2 + i * 3 + 2]
    });
  }
  return {
    slot: raw[0],
    layer: raw[1],
    entries
  };
}

export function parseSettingsResponse(raw) {
  if (!raw || raw.length < 8) return null;
  const toSigned = (b) => (b > 127 ? b - 256 : b);
  return {
    midiChannel: raw[0],
    velocity: raw[1],
    defaultOctave: toSigned(raw[2]),
    defaultTranspose: toSigned(raw[3]),
    activeSlot: raw[4],
    debouncePressMs: raw[5],
    debounceReleaseMs: raw[6],
    dupNoteMode: raw[7]
  };
}

export function encodeSettingsPayload(s) {
  return new Uint8Array([
    s.midiChannel & 0x0F,
    Math.max(1, Math.min(127, s.velocity)),
    (s.defaultOctave & 0xFF),
    (s.defaultTranspose & 0xFF),
    s.activeSlot & 0x0F,
    Math.max(0, Math.min(30, s.debouncePressMs)),
    Math.max(0, Math.min(30, s.debounceReleaseMs)),
    s.dupNoteMode ? 1 : 0
  ]);
}

export function encodeChordsPayload(customChords) {
  const out = new Uint8Array(MAX_CUSTOM_CHORDS * CHORD_MAX_OFFSETS);
  for (let i = 0; i < MAX_CUSTOM_CHORDS; i++) {
    const offsets = customChords?.[i];
    for (let j = 0; j < CHORD_MAX_OFFSETS; j++) {
      const clamped = Math.max(-24, Math.min(24, Math.trunc(Number(offsets?.[j] ?? 0)) || 0));
      out[i * CHORD_MAX_OFFSETS + j] = clamped & 0xFF;
    }
  }
  return out;
}

export function parseChordsResponse(raw) {
  if (!raw || raw.length < MAX_CUSTOM_CHORDS * CHORD_MAX_OFFSETS) return null;
  const chords = [];
  for (let i = 0; i < MAX_CUSTOM_CHORDS; i++) {
    const offsets = [];
    for (let j = 0; j < CHORD_MAX_OFFSETS; j++) {
      const b = raw[i * CHORD_MAX_OFFSETS + j];
      const signed = b > 127 ? b - 256 : b;
      offsets.push(Math.max(-24, Math.min(24, signed)));
    }
    chords.push(offsets);
  }
  return chords;
}

export function inspectFirmwareBinary(bytes) {
  const u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  if (u8.length < 0x108 || u8.length > 512 * 1024) {
    return { valid: false, reason: `Invalid binary size (${u8.length} bytes)` };
  }

  // Verify Cortex-M0+ vector table at offset 0x100
  const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
  const sp = dv.getUint32(0x100, true);
  const resetHandler = dv.getUint32(0x104, true);
  if (sp < 0x20000000 || sp > 0x20042000) {
    return { valid: false, reason: 'Invalid RP2040 stack pointer (not a Slot A OTA .bin)' };
  }
  if ((resetHandler & 1) === 0 || resetHandler < 0x10008100 || resetHandler >= 0x10088000) {
    return { valid: false, reason: 'Invalid Reset_Handler address (use picodeon-app-*.bin, not .uf2)' };
  }

  // Locate PDFW tag (0x50, 0x44, 0x46, 0x57)
  let info = null;
  for (let i = 0; i <= u8.length - 12; i++) {
    if (u8[i] === 0x50 && u8[i + 1] === 0x44 && u8[i + 2] === 0x46 && u8[i + 3] === 0x57) {
      info = {
        major: u8[i + 4],
        minor: u8[i + 5],
        patch: u8[i + 6],
        protocolVersion: u8[i + 7],
        hwRev: u8[i + 8],
        version: `${u8[i + 4]}.${u8[i + 5]}.${u8[i + 6]}`
      };
      break;
    }
  }

  if (!info) {
    return { valid: false, reason: 'Missing PDFW firmware header tag' };
  }

  return {
    valid: true,
    size: u8.length,
    crc32: crc32(u8),
    ...info
  };
}

export function compareSemver(a, b) {
  const pa = String(a).split('.').map((n) => parseInt(n, 10) || 0);
  const pb = String(b).split('.').map((n) => parseInt(n, 10) || 0);
  for (let i = 0; i < 3; i++) {
    const diff = (pa[i] || 0) - (pb[i] || 0);
    if (diff !== 0) return diff > 0 ? 1 : -1;
  }
  return 0;
}
