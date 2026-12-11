'use strict';
/** Utilitários OAuth: state anti-CSRF, PKCE (S256) e chamadas HTTP com timeout. */
const crypto = require('crypto');

const pending = new Map(); // state -> { provider, verifier, createdAt }

function b64url(buf) { return buf.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); }

function begin(provider) {
  const state = b64url(crypto.randomBytes(24));
  const verifier = b64url(crypto.randomBytes(48));
  const challenge = b64url(crypto.createHash('sha256').update(verifier).digest());
  pending.set(state, { provider, verifier, createdAt: Date.now() });
  for (const [k, v] of pending) if (Date.now() - v.createdAt > 10 * 60 * 1000) pending.delete(k);
  return { state, verifier, challenge };
}

function consume(state, provider) {
  const entry = pending.get(state);
  pending.delete(state);
  if (!entry || entry.provider !== provider || Date.now() - entry.createdAt > 10 * 60 * 1000) return null;
  return entry;
}

async function http(url, { method = 'GET', headers = {}, body, form, json, timeoutMs = 15000 } = {}) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  const h = { ...headers };
  let payload = body;
  if (form) { h['Content-Type'] = 'application/x-www-form-urlencoded'; payload = new URLSearchParams(form).toString(); }
  if (json !== undefined) { h['Content-Type'] = 'application/json'; payload = JSON.stringify(json); }
  try {
    const res = await fetch(url, { method, headers: h, body: payload, signal: ctrl.signal });
    const text = await res.text();
    let data = null;
    try { data = text ? JSON.parse(text) : null; } catch { data = { raw: text.slice(0, 500) }; }
    return { ok: res.ok, status: res.status, data, headers: res.headers };
  } finally { clearTimeout(timer); }
}

class HttpError extends Error {
  constructor(label, res) {
    super(`${label}: HTTP ${res.status} ${res.data?.message || res.data?.error_description || res.data?.error?.message || res.data?.error || ''}`.trim());
    this.status = res.status; this.body = res.data;
  }
}

function backoff(attempt, base = 1000, max = 60000) {
  const d = Math.min(max, base * 2 ** Math.min(attempt, 10));
  return Math.round(d / 2 + Math.random() * d / 2);
}

module.exports = { begin, consume, http, HttpError, backoff };
