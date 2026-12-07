export function getNumber(key, fallback) {
  const raw = localStorage.getItem(key);
  if (raw === null) return fallback;
  const parsed = parseFloat(raw);
  return Number.isNaN(parsed) ? fallback : parsed;
}

export function setNumber(key, value) {
  localStorage.setItem(key, String(value));
}

export function getBoolean(key, fallback = false) {
  const raw = localStorage.getItem(key);
  if (raw === null) return fallback;
  return raw === '1';
}

export function setBoolean(key, value) {
  localStorage.setItem(key, value ? '1' : '0');
}

export function getString(key, fallback = '') {
  return localStorage.getItem(key) ?? fallback;
}

export function setString(key, value) {
  localStorage.setItem(key, String(value));
}
