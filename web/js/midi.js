import { buildCommandFrame, parseSysExMessage, STATUS_MESSAGES } from './protocol.js';

const MIDI_CMD_MASK = 0xF0;
const NOTE_ON = 0x90;
const NOTE_OFF = 0x80;
const CONTROL_CHANGE = 0xB0;

let midiAccess = null;
let sysexEnabled = false;
let currentInput = null;
let currentOutput = null;
let selectedInputId = '';
let seqCounter = 1;

const pendingRequests = new Map();

const callbacks = {
  onNote: null,
  onCC: null,
  onMatrix: null,
  onState: null,
  onDevicesChanged: null,
  onConnectionLost: null
};

export function setCallbacks(cbs) {
  Object.assign(callbacks, cbs);
}

export function isSupported() {
  return typeof navigator !== 'undefined' && typeof navigator.requestMIDIAccess === 'function';
}

export function hasSysEx() {
  return sysexEnabled;
}

function isVirtualThroughPort(name = '') {
  return /midi\s*through/i.test(name);
}

export function getInputs() {
  if (!midiAccess) return [];
  return Array.from(midiAccess.inputs.values()).filter(
    (i) => i.state === 'connected' && !isVirtualThroughPort(i.name || '')
  );
}

export function getCurrentInput() {
  return currentInput;
}

export function getCurrentOutput() {
  return currentOutput;
}

export function hasBidirectionalPort() {
  return Boolean(
    sysexEnabled &&
    currentInput &&
    currentInput.state === 'connected' &&
    currentOutput &&
    currentOutput.state === 'connected'
  );
}

export function isPicoDeonName(name = '') {
  return name.toLowerCase().includes('picodeon');
}

function findMatchingOutput(input) {
  if (!midiAccess || !input) return null;
  const targetName = (input.name || '').toLowerCase();
  const outputs = Array.from(midiAccess.outputs.values()).filter(
    (o) => o.state === 'connected' && !isVirtualThroughPort(o.name || '')
  );
  return (
    outputs.find((o) => (o.name || '').toLowerCase() === targetName) ||
    outputs.find((o) => isPicoDeonName(o.name)) ||
    null
  );
}

function rejectAllPending(reason) {
  for (const [key, entry] of pendingRequests.entries()) {
    clearTimeout(entry.timer);
    entry.reject(new Error(reason));
    pendingRequests.delete(key);
  }
}

function handleSysEx(data) {
  const parsed = parseSysExMessage(data);
  if (!parsed) return;

  if (parsed.kind === 'matrix') {
    callbacks.onMatrix?.(parsed);
  } else if (parsed.kind === 'state') {
    callbacks.onState?.(parsed);
  } else if (parsed.kind === 'response') {
    const reqKey = `${parsed.cmd}:${parsed.seq}`;
    const pending = pendingRequests.get(reqKey);
    if (pending) {
      clearTimeout(pending.timer);
      pendingRequests.delete(reqKey);
      pending.resolve(parsed.raw);
    }
  }
}

function handleMidiMessage(event) {
  const data = event.data;
  if (!data || data.length === 0) return;

  if (data[0] === 0xF0) {
    handleSysEx(data);
    return;
  }

  const cmd = data[0] & MIDI_CMD_MASK;
  const channel = data[0] & 0x0F;
  const d1 = data[1] ?? 0;
  const d2 = data[2] ?? 0;

  if (cmd === NOTE_ON && d2 > 0) {
    callbacks.onNote?.(d1, true, d2, channel);
  } else if (cmd === NOTE_OFF || (cmd === NOTE_ON && d2 === 0)) {
    callbacks.onNote?.(d1, false, 0, channel);
  } else if (cmd === CONTROL_CHANGE) {
    callbacks.onCC?.(d1, d2, channel);
  }
}

export function connectInput(id) {
  if (currentInput) {
    currentInput.onmidimessage = null;
  }
  currentInput = null;
  currentOutput = null;
  selectedInputId = id || '';
  rejectAllPending('MIDI port changed');

  if (!id || !midiAccess) return null;

  const input = midiAccess.inputs.get(id);
  if (!input) return null;

  currentInput = input;
  currentInput.onmidimessage = handleMidiMessage;
  currentOutput = findMatchingOutput(input);

  return {
    id: currentInput.id,
    name: currentInput.name,
    hasOutput: Boolean(currentOutput),
    isPicoDeon: isPicoDeonName(currentInput.name)
  };
}

export function autoPickInputId() {
  const inputs = getInputs();
  const pico = inputs.find((i) => isPicoDeonName(i.name));
  if (pico) return pico.id;
  if (selectedInputId && inputs.some((i) => i.id === selectedInputId)) {
    return selectedInputId;
  }
  return inputs[0]?.id || '';
}

function notifyDevices() {
  const inputs = getInputs();
  const latestInput = currentInput && midiAccess ? midiAccess.inputs.get(currentInput.id) : null;
  const stillConnected = Boolean(
    currentInput &&
    latestInput &&
    latestInput === currentInput &&
    currentInput.state === 'connected'
  );
  if (currentInput && !stillConnected) {
    currentInput.onmidimessage = null;
    currentInput = null;
    currentOutput = null;
    rejectAllPending('Device disconnected');
    callbacks.onConnectionLost?.();
  } else if (currentInput && (!currentOutput || currentOutput.state !== 'connected')) {
    currentOutput = findMatchingOutput(currentInput);
  }
  callbacks.onDevicesChanged?.(inputs);
}

export async function reconnectPicoDeon() {
  if (!isSupported()) return false;

  if (currentInput) {
    currentInput.onmidimessage = null;
    try {
      await currentInput.close?.();
    } catch {
      // Ignore close error
    }
  }
  if (currentOutput) {
    try {
      await currentOutput.close?.();
    } catch {
      // Ignore close error
    }
  }
  currentInput = null;
  currentOutput = null;
  rejectAllPending('Reconnecting after reboot');

  if (midiAccess) {
    midiAccess.onstatechange = null;
  }

  try {
    midiAccess = await navigator.requestMIDIAccess({ sysex: true });
    sysexEnabled = true;
  } catch {
    return false;
  }
  midiAccess.onstatechange = () => notifyDevices();

  const id = autoPickInputId();
  if (!id) return false;
  const res = connectInput(id);
  if (!res) return false;

  try {
    await currentInput?.open?.();
  } catch {
    // Ignore open errors; caller will retry if handshake fails
  }
  if (!currentOutput || currentOutput.state !== 'connected') {
    currentOutput = findMatchingOutput(currentInput);
  }
  try {
    await currentOutput?.open?.();
  } catch {
    // Ignore open errors; caller will retry if handshake fails
  }

  return hasBidirectionalPort();
}

export async function init() {
  if (!isSupported()) {
    return { supported: false, sysex: false, error: 'Web MIDI not supported in this browser' };
  }

  try {
    midiAccess = await navigator.requestMIDIAccess({ sysex: true });
    sysexEnabled = true;
  } catch {
    try {
      midiAccess = await navigator.requestMIDIAccess({ sysex: false });
      sysexEnabled = false;
    } catch (err) {
      return { supported: true, sysex: false, denied: true, error: err?.message || 'MIDI access denied' };
    }
  }

  midiAccess.onstatechange = () => notifyDevices();
  notifyDevices();
  return { supported: true, sysex: sysexEnabled, denied: false };
}

export function sendCommand(cmd, rawPayload = new Uint8Array(0), timeoutMs = 1200) {
  if (!sysexEnabled || !currentOutput) {
    return Promise.reject(new Error('SysEx MIDI output not available'));
  }

  const seq = seqCounter;
  seqCounter = (seqCounter % 126) + 1;
  const frame = buildCommandFrame(cmd, seq, rawPayload);
  const reqKey = `${cmd & 0x7F}:${seq}`;

  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      pendingRequests.delete(reqKey);
      reject(new Error(`Command 0x${cmd.toString(16)} timed out`));
    }, timeoutMs);

    pendingRequests.set(reqKey, { resolve, reject, timer });

    try {
      currentOutput.send(frame);
    } catch (err) {
      clearTimeout(timer);
      pendingRequests.delete(reqKey);
      reject(err);
    }
  });
}

export async function sendStatusCommand(cmd, rawPayload = new Uint8Array(0), timeoutMs = 1500) {
  const raw = await sendCommand(cmd, rawPayload, timeoutMs);
  const code = raw?.[0] ?? 0xFF;
  if (code !== 0) {
    throw new Error(STATUS_MESSAGES[code] || `Device error 0x${code.toString(16)}`);
  }
  return raw;
}
