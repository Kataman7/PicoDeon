import {
  MATRIX_COLS,
  MATRIX_ROWS,
  createCSystemTemplate,
  isBlackMidi
} from './notes.js';
import {
  CMD,
  DEFAULT_SETTINGS,
  STATUS_MESSAGES,
  compareSemver,
  encodeSettingsPayload,
  inspectFirmwareBinary
} from './protocol.js';

const GITHUB_MANIFEST_URL = 'https://raw.githubusercontent.com/Kataman7/PicoDeon/main/firmware/dist/manifest.json';
const LOCAL_MANIFEST_URL = './firmware/manifest.json';

function writeU32LE(buf, offset, val) {
  buf[offset] = val & 0xFF;
  buf[offset + 1] = (val >>> 8) & 0xFF;
  buf[offset + 2] = (val >>> 16) & 0xFF;
  buf[offset + 3] = (val >>> 24) & 0xFF;
}

function readU32LE(buf, offset) {
  return (buf[offset] | (buf[offset + 1] << 8) | (buf[offset + 2] << 16) | (buf[offset + 3] << 24)) >>> 0;
}

export function createDeviceUpdater({
  rootEl,
  midiClient,
  onSettingsSaved,
  onFactoryReset,
  onReconnectRequest,
  onUpdateAvailable,
  onStatus
}) {
  let deviceInfo = null;
  let currentSettings = { ...DEFAULT_SETTINGS };
  let remoteManifest = null;
  let activeManifestUrl = null;
  let loadedBinary = null; // { bytes, info, name }
  let isFlashing = false;
  let isRebooting = false;
  let waitingForRebootVersion = null;
  let rebootAcceptedAfter = 0;
  let rebootPollTimer = null;
  let rebootAnimTimer = null;

  const els = {
    connStatus: rootEl.querySelector('#devConnStatus'),
    fwVersion: rootEl.querySelector('#devFwVersion'),
    protoVersion: rootEl.querySelector('#devProtoVersion'),
    boardUid: rootEl.querySelector('#devBoardUid'),
    latestVersion: rootEl.querySelector('#otaLatestVersion'),
    releaseNotes: rootEl.querySelector('#otaReleaseNotes'),
    btnCheckOnline: rootEl.querySelector('#btnOtaCheck'),
    btnFlashOnline: rootEl.querySelector('#btnOtaFlashOnline'),
    dropZone: rootEl.querySelector('#otaDropZone'),
    fileInput: rootEl.querySelector('#otaFileInput'),
    localFileInfo: rootEl.querySelector('#otaLocalInfo'),
    btnFlashLocal: rootEl.querySelector('#btnOtaFlashLocal'),
    progressWrap: rootEl.querySelector('#otaProgressWrap'),
    progressBar: rootEl.querySelector('#otaProgressBar'),
    progressText: rootEl.querySelector('#otaProgressText'),
    btnBootsel: rootEl.querySelector('#btnDevBootsel'),
    // Hardware settings inputs
    midiChannel: rootEl.querySelector('#cfgMidiChannel'),
    velocity: rootEl.querySelector('#cfgVelocity'),
    defaultOctave: rootEl.querySelector('#cfgDefaultOctave'),
    defaultTranspose: rootEl.querySelector('#cfgDefaultTranspose'),
    debouncePress: rootEl.querySelector('#cfgDebouncePress'),
    debounceRelease: rootEl.querySelector('#cfgDebounceRelease'),
    dupMode: rootEl.querySelector('#cfgDupMode'),
    btnSaveSettings: rootEl.querySelector('#btnCfgSave'),
    btnFactoryReset: rootEl.querySelector('#btnCfgFactoryReset'),
    mobileTabs: rootEl.querySelectorAll('[data-dev-tab]'),
    mobileCards: rootEl.querySelectorAll('[data-dev-card]'),
    iosMidiNotice: rootEl.querySelector('#iosMidiNotice'),
    bootMusicGrid: rootEl.querySelector('#bootMusicGrid')
  };

  function renderBootDiagramKeys() {
    if (!els.bootMusicGrid) return;
    const base = createCSystemTemplate().layers[0];
    const frag = document.createDocumentFragment();
    for (let r = 0; r < MATRIX_ROWS; r++) {
      const rowEl = document.createElement('div');
      rowEl.className = 'boot-music-row';
      const startCol = (r === 0 || r === 2 || r === 4) ? 1 : 0;
      for (let c = startCol; c < MATRIX_COLS; c++) {
        const entry = base[r * MATRIX_COLS + c];
        const keyEl = document.createElement('span');
        keyEl.className = isBlackMidi(entry.param1) ? 'boot-mk blk' : 'boot-mk';
        rowEl.appendChild(keyEl);
      }
      frag.appendChild(rowEl);
    }
    els.bootMusicGrid.replaceChildren(frag);
  }

  function renderDeviceInfo() {
    if (!deviceInfo) {
      els.connStatus.textContent = 'Not connected (or legacy QMK firmware)';
      els.connStatus.className = 'dev-value muted';
      els.fwVersion.textContent = '—';
      els.protoVersion.textContent = '—';
      els.boardUid.textContent = '—';
    } else {
      els.connStatus.textContent = 'Connected (Native PicoDeon)';
      els.connStatus.className = 'dev-value ok';
      els.fwVersion.textContent = `v${deviceInfo.version}`;
      els.protoVersion.textContent = `v${deviceInfo.protocolVersion} (HW rev ${deviceInfo.hwRev})`;
      els.boardUid.textContent = deviceInfo.uid;
    }

    const canSend = Boolean(deviceInfo && midiClient.hasBidirectionalPort() && !isFlashing && !isRebooting);
    els.btnBootsel.disabled = !canSend;
    els.btnSaveSettings.disabled = !canSend;
    els.btnFactoryReset.disabled = !canSend;
    updateFlashButtons();
  }

  function renderSettings() {
    els.midiChannel.value = String(currentSettings.midiChannel ?? 0);
    els.velocity.value = String(currentSettings.velocity ?? 100);
    els.defaultOctave.value = String(currentSettings.defaultOctave ?? 0);
    els.defaultTranspose.value = String(currentSettings.defaultTranspose ?? 0);
    els.debouncePress.value = String(currentSettings.debouncePressMs ?? 5);
    els.debounceRelease.value = String(currentSettings.debounceReleaseMs ?? 5);
    els.dupMode.value = String(currentSettings.dupNoteMode ?? 0);
  }

  function readSettingsForm() {
    return {
      ...currentSettings,
      midiChannel: Math.max(0, Math.min(15, parseInt(els.midiChannel.value, 10) || 0)),
      velocity: Math.max(1, Math.min(127, parseInt(els.velocity.value, 10) || 100)),
      defaultOctave: Math.max(-3, Math.min(3, parseInt(els.defaultOctave.value, 10) || 0)),
      defaultTranspose: Math.max(-12, Math.min(12, parseInt(els.defaultTranspose.value, 10) || 0)),
      debouncePressMs: Math.max(0, Math.min(30, parseInt(els.debouncePress.value, 10) || 0)),
      debounceReleaseMs: Math.max(0, Math.min(30, parseInt(els.debounceRelease.value, 10) || 0)),
      dupNoteMode: parseInt(els.dupMode.value, 10) ? 1 : 0
    };
  }

  function updateFlashButtons() {
    const canOta = Boolean(deviceInfo && midiClient.hasBidirectionalPort() && !isFlashing && !isRebooting);
    els.btnFlashLocal.disabled = !(canOta && loadedBinary?.info?.valid);
    const hasNewerRemote = Boolean(
      remoteManifest &&
      deviceInfo &&
      compareSemver(remoteManifest.version, deviceInfo.version) > 0
    );
    els.btnFlashOnline.disabled = !(canOta && remoteManifest?.file);
    els.btnFlashOnline.textContent = hasNewerRemote
      ? `Update to v${remoteManifest.version}`
      : (remoteManifest ? `Reinstall v${remoteManifest.version}` : 'Install Online Release');
    onUpdateAvailable?.(hasNewerRemote);
  }

  function setProgress(pct, label) {
    els.progressWrap.classList.remove('hidden');
    els.progressBar.style.width = `${Math.max(0, Math.min(100, pct))}%`;
    els.progressText.textContent = label;
  }

  function resetProgressBar(label) {
    els.progressWrap.classList.remove('hidden');
    els.progressBar.style.transition = 'none';
    els.progressBar.style.width = '0%';
    void els.progressBar.offsetWidth;
    els.progressBar.style.transition = '';
    els.progressText.textContent = label;
  }

  function stopRebootTimers() {
    if (rebootPollTimer) {
      clearTimeout(rebootPollTimer);
      rebootPollTimer = null;
    }
    if (rebootAnimTimer) {
      clearInterval(rebootAnimTimer);
      rebootAnimTimer = null;
    }
  }

  function startRebootReconnectPoll(targetVersion) {
    stopRebootTimers();
    const animStart = performance.now();

    rebootAnimTimer = setInterval(() => {
      if (waitingForRebootVersion !== targetVersion) {
        clearInterval(rebootAnimTimer);
        rebootAnimTimer = null;
        return;
      }
      const elapsed = performance.now() - animStart;
      const pct = Math.min(95, Math.round(95 * (1 - Math.exp(-elapsed / 4200))));
      setProgress(pct, `Rebooting PicoDeon into v${targetVersion}…`);
    }, 120);

    let attempts = 0;
    const maxAttempts = 14;

    const poll = async () => {
      if (waitingForRebootVersion !== targetVersion) {
        rebootPollTimer = null;
        return;
      }
      attempts++;
      try {
        const info = await onReconnectRequest?.();
        if (info?.version === targetVersion && performance.now() >= rebootAcceptedAfter) {
          setDeviceState({ info });
          return;
        }
      } catch {
        // Device still rebooting or re-enumerating USB MIDI
      }

      if (waitingForRebootVersion !== targetVersion) {
        rebootPollTimer = null;
        return;
      }
      if (attempts < maxAttempts) {
        rebootPollTimer = setTimeout(poll, 900);
      } else {
        stopRebootTimers();
        waitingForRebootVersion = null;
        isRebooting = false;
        if (deviceInfo?.version === targetVersion) {
          setProgress(100, `Updated! Now running v${targetVersion}`);
        } else {
          els.progressWrap.classList.remove('hidden');
          els.progressBar.style.width = '100%';
          els.progressText.textContent = 'Update installed — ';
          const reloadBtn = document.createElement('button');
          reloadBtn.type = 'button';
          reloadBtn.className = 'btn-link';
          reloadBtn.textContent = 'Reload page';
          reloadBtn.addEventListener('click', () => window.location.reload());
          els.progressText.appendChild(reloadBtn);
        }
        updateFlashButtons();
        renderDeviceInfo();
      }
    };

    // Wait past the 120 ms watchdog delay + Flash swap + USB re-enumeration
    rebootPollTimer = setTimeout(poll, 1400);
  }

  async function checkOnlineManifest() {
    els.latestVersion.textContent = 'Checking…';
    const candidates = [LOCAL_MANIFEST_URL, GITHUB_MANIFEST_URL];

    remoteManifest = null;
    activeManifestUrl = null;

    for (const url of candidates) {
      try {
        const res = await fetch(url, { cache: 'no-store' });
        if (!res.ok) continue;
        const json = await res.json();
        if (!json?.version || !json?.file) continue;
        remoteManifest = json;
        activeManifestUrl = new URL(url, window.location.href).toString();
        els.latestVersion.textContent = `v${remoteManifest.version} (${(remoteManifest.size / 1024).toFixed(1)} KB)`;
        els.releaseNotes.textContent = remoteManifest.notes || '';
        updateFlashButtons();
        return;
      } catch {
        // Try next candidate
      }
    }

    els.latestVersion.textContent = 'Unavailable offline (use local .bin below)';
    els.releaseNotes.textContent = '';
    updateFlashButtons();
  }

  async function loadLocalFile(file) {
    try {
      const buf = new Uint8Array(await file.arrayBuffer());
      const info = inspectFirmwareBinary(buf);
      if (!info.valid) {
        loadedBinary = null;
        els.localFileInfo.textContent = `Invalid file: ${info.reason}`;
        els.localFileInfo.className = 'ota-file-info error';
      } else {
        loadedBinary = { bytes: buf, info, name: file.name };
        els.localFileInfo.textContent = `${file.name} — v${info.version} · ${(info.size / 1024).toFixed(1)} KB · CRC32 0x${info.crc32.toString(16).toUpperCase().padStart(8, '0')}`;
        els.localFileInfo.className = 'ota-file-info ok';
      }
    } catch (err) {
      loadedBinary = null;
      els.localFileInfo.textContent = `Failed to read file: ${err.message}`;
      els.localFileInfo.className = 'ota-file-info error';
    }
    updateFlashButtons();
  }

  async function flashFirmwareBytes(bytes, info) {
    if (isFlashing || !midiClient.hasBidirectionalPort()) return;
    isFlashing = true;
    updateFlashButtons();
    renderDeviceInfo();

    const startTime = performance.now();
    try {
      setProgress(2, `Starting OTA for v${info.version} (${(bytes.length / 1024).toFixed(1)} KB)…`);
      const beginPayload = new Uint8Array(11);
      writeU32LE(beginPayload, 0, bytes.length);
      writeU32LE(beginPayload, 4, info.crc32);
      beginPayload[8] = info.major;
      beginPayload[9] = info.minor;
      beginPayload[10] = info.patch;

      const beginResp = await midiClient.sendCommand(CMD.OTA_BEGIN, beginPayload, 3000);
      if (beginResp[0] !== 0) {
        throw new Error(STATUS_MESSAGES[beginResp[0]] || `OTA_BEGIN error ${beginResp[0]}`);
      }
      const maxChunk = Math.max(32, Math.min(128, beginResp[1] || 128));

      let offset = 0;
      while (offset < bytes.length) {
        const take = Math.min(maxChunk, bytes.length - offset);
        const chunkPayload = new Uint8Array(4 + take);
        writeU32LE(chunkPayload, 0, offset);
        chunkPayload.set(bytes.subarray(offset, offset + take), 4);

        const resp = await midiClient.sendCommand(CMD.OTA_CHUNK, chunkPayload, 4000);
        if (resp[0] !== 0) {
          throw new Error(STATUS_MESSAGES[resp[0]] || `OTA_CHUNK error ${resp[0]}`);
        }
        offset = readU32LE(resp, 1);

        const pct = Math.round((offset / bytes.length) * 95);
        const elapsed = Math.max(0.1, (performance.now() - startTime) / 1000);
        const kbps = (offset / 1024 / elapsed).toFixed(1);
        setProgress(pct, `Uploading… ${pct}% (${kbps} KB/s)`);
      }

      setProgress(100, `Verifying and installing v${info.version}…`);
      await midiClient.sendStatusCommand(CMD.OTA_FINISH, new Uint8Array(0), 5000);
      isRebooting = true;
      waitingForRebootVersion = info.version;
      rebootAcceptedAfter = performance.now() + 1000;
      resetProgressBar(`Rebooting PicoDeon into v${info.version}…`);
      onStatus?.(`Firmware v${info.version} uploaded, rebooting PicoDeon…`);
      startRebootReconnectPoll(info.version);
    } catch (err) {
      setProgress(0, `Update failed: ${err.message}`);
      onStatus?.(`Firmware update failed: ${err.message}`, true);
    } finally {
      isFlashing = false;
      updateFlashButtons();
      renderDeviceInfo();
    }
  }

  async function flashOnlineRelease() {
    if (!remoteManifest?.file || !activeManifestUrl) return;
    try {
      setProgress(1, `Downloading ${remoteManifest.file}…`);
      const binUrl = new URL(remoteManifest.file, activeManifestUrl).toString();
      const res = await fetch(binUrl, { cache: 'no-store' });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const bytes = new Uint8Array(await res.arrayBuffer());
      const info = inspectFirmwareBinary(bytes);
      if (!info.valid) throw new Error(info.reason);
      if (remoteManifest.crc32_u32 && info.crc32 !== remoteManifest.crc32_u32) {
        throw new Error('Downloaded firmware CRC32 does not match manifest');
      }
      await flashFirmwareBytes(bytes, info);
    } catch (err) {
      setProgress(0, `Download failed: ${err.message}`);
      onStatus?.(err.message, true);
    }
  }

  function wireEvents() {
    els.btnCheckOnline.addEventListener('click', checkOnlineManifest);
    els.btnFlashOnline.addEventListener('click', flashOnlineRelease);
    els.btnFlashLocal.addEventListener('click', () => {
      if (loadedBinary?.info?.valid) {
        flashFirmwareBytes(loadedBinary.bytes, loadedBinary.info);
      }
    });

    els.dropZone.addEventListener('click', () => els.fileInput.click());
    els.fileInput.addEventListener('change', (e) => {
      const f = e.target.files?.[0];
      if (f) loadLocalFile(f);
      els.fileInput.value = '';
    });
    els.dropZone.addEventListener('dragover', (e) => {
      e.preventDefault();
      els.dropZone.classList.add('drag-over');
    });
    els.dropZone.addEventListener('dragleave', () => {
      els.dropZone.classList.remove('drag-over');
    });
    els.dropZone.addEventListener('drop', (e) => {
      e.preventDefault();
      els.dropZone.classList.remove('drag-over');
      const f = e.dataTransfer?.files?.[0];
      if (f) loadLocalFile(f);
    });

    els.btnBootsel.addEventListener('click', async () => {
      try {
        await midiClient.sendStatusCommand(CMD.REBOOT_BOOTSEL);
        onStatus?.('PicoDeon rebooted into BOOTSEL (RPI-RP2 USB drive)');
      } catch (err) {
        onStatus?.(err.message, true);
      }
    });

    els.btnSaveSettings.addEventListener('click', async () => {
      const next = readSettingsForm();
      try {
        await midiClient.sendStatusCommand(CMD.SET_SETTINGS, encodeSettingsPayload(next));
        await midiClient.sendStatusCommand(CMD.SAVE_CONFIG);
        currentSettings = next;
        onSettingsSaved?.(next);
        onStatus?.('Hardware settings saved to Flash!');
      } catch (err) {
        onStatus?.(`Save settings failed: ${err.message}`, true);
      }
    });

    els.btnFactoryReset.addEventListener('click', async () => {
      if (!confirm('Reset all layouts and hardware settings on PicoDeon to factory defaults?')) return;
      try {
        await midiClient.sendStatusCommand(CMD.FACTORY_RESET, new Uint8Array(0), 3000);
        onStatus?.('PicoDeon restored to factory defaults');
        onFactoryReset?.();
      } catch (err) {
        onStatus?.(`Factory reset failed: ${err.message}`, true);
      }
    });

    els.mobileTabs.forEach((btn) => {
      btn.addEventListener('click', () => {
        const target = btn.dataset.devTab;
        els.mobileTabs.forEach((b) => b.classList.toggle('active', b.dataset.devTab === target));
        els.mobileCards.forEach((card) => card.classList.toggle('mobile-card-active', card.dataset.devCard === target));
      });
    });

    if (els.iosMidiNotice && !('requestMIDIAccess' in navigator)) {
      els.iosMidiNotice.classList.remove('hidden');
    }
  }

  function setDeviceState({ info, settings }) {
    deviceInfo = info || null;
    if (settings) {
      currentSettings = { ...settings };
      renderSettings();
    }
    if (
      waitingForRebootVersion &&
      info?.version === waitingForRebootVersion &&
      performance.now() >= rebootAcceptedAfter
    ) {
      stopRebootTimers();
      waitingForRebootVersion = null;
      isRebooting = false;
      setProgress(100, `Updated! Now running v${info.version}`);
    }
    renderDeviceInfo();
  }

  wireEvents();
  renderBootDiagramKeys();
  renderDeviceInfo();
  renderSettings();

  return {
    setDeviceState,
    checkOnlineManifest
  };
}
