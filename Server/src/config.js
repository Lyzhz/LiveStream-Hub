'use strict';
/**
 * Configuração central. Lê Server/.env, garante a chave de criptografia local
 * e expõe os endpoints oficiais (sobrescrevíveis apenas para testes automatizados).
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const SERVER_DIR = path.join(__dirname, '..');
const ROOT_DIR = path.join(SERVER_DIR, '..');
const ENV_FILE = process.env.LYZARD_ENV_FILE || path.join(SERVER_DIR, '.env');

require('dotenv').config({ path: ENV_FILE });

function ensureSecretKey() {
  let key = process.env.LYZARD_SECRET_KEY;
  if (key && /^[0-9a-f]{64}$/i.test(key)) return key;
  key = crypto.randomBytes(32).toString('hex');
  try {
    let content = fs.existsSync(ENV_FILE) ? fs.readFileSync(ENV_FILE, 'utf8') : '';
    if (/^LYZARD_SECRET_KEY=.*$/m.test(content)) {
      content = content.replace(/^LYZARD_SECRET_KEY=.*$/m, `LYZARD_SECRET_KEY=${key}`);
    } else {
      content += `${content.endsWith('\n') || !content ? '' : '\n'}LYZARD_SECRET_KEY=${key}\n`;
    }
    fs.writeFileSync(ENV_FILE, content, 'utf8');
  } catch (err) {
    // Sem permissão de escrita: segue com chave efêmera (tokens não sobreviverão a um restart).
    console.warn('[config] Não foi possível gravar LYZARD_SECRET_KEY no .env:', err.message);
  }
  process.env.LYZARD_SECRET_KEY = key;
  return key;
}

const env = (name, fallback = '') => (process.env[name] ?? fallback).toString().trim();

const config = {
  envFile: ENV_FILE,
  rootDir: ROOT_DIR,
  serverDir: SERVER_DIR,
  dataDir: process.env.LYZARD_DATA_DIR || path.join(SERVER_DIR, 'data'),
  logDir: process.env.LYZARD_LOG_DIR || path.join(SERVER_DIR, 'logs'),
  port: parseInt(env('PORT', '3333'), 10) || 3333,
  host: env('LYZARD_BIND_HOST', '127.0.0.1'),
  publicBaseUrl: env('PUBLIC_BASE_URL').replace(/\/+$/, ''),
  tunnel: {
    // auto = túnel rápido do Cloudflare quando PUBLIC_BASE_URL está vazio e a Kick está configurada
    mode: env('TUNNEL', 'auto').toLowerCase(),
    cloudflaredPath: env('CLOUDFLARED_PATH'),
    fixedUrl: env('PUBLIC_BASE_URL').replace(/\/+$/, ''),
  },
  logLevel: env('LOG_LEVEL', 'info'),
  secretKey: ensureSecretKey(),

  obs: {
    url: env('OBS_WS_URL', 'ws://127.0.0.1:4455'),
    password: env('OBS_WS_PASSWORD'),
    enabled: env('OBS_AUTO_CONNECT', 'true') !== 'false',
  },

  twitch: {
    clientId: env('TWITCH_CLIENT_ID'),
    clientSecret: env('TWITCH_CLIENT_SECRET'),
    scopes: ['moderator:read:followers', 'channel:read:subscriptions', 'bits:read', 'user:read:chat'],
    idBase: env('TWITCH_ID_BASE', 'https://id.twitch.tv'),
    apiBase: env('TWITCH_API_BASE', 'https://api.twitch.tv/helix'),
    eventSubUrl: env('TWITCH_EVENTSUB_URL', 'wss://eventsub.wss.twitch.tv/ws'),
  },

  youtube: {
    clientId: env('YOUTUBE_CLIENT_ID'),
    clientSecret: env('YOUTUBE_CLIENT_SECRET'),
    scopes: ['https://www.googleapis.com/auth/youtube.readonly'],
    authBase: env('GOOGLE_AUTH_BASE', 'https://accounts.google.com/o/oauth2/v2/auth'),
    tokenUrl: env('GOOGLE_TOKEN_URL', 'https://oauth2.googleapis.com/token'),
    apiBase: env('YOUTUBE_API_BASE', 'https://www.googleapis.com/youtube/v3'),
  },

  kick: {
    clientId: env('KICK_CLIENT_ID'),
    clientSecret: env('KICK_CLIENT_SECRET'),
    scopes: ['user:read', 'channel:read', 'events:subscribe'],
    idBase: env('KICK_ID_BASE', 'https://id.kick.com'),
    apiBase: env('KICK_API_BASE', 'https://api.kick.com/public/v1'),
    publicKeyUrl: env('KICK_PUBLIC_KEY_URL', 'https://api.kick.com/public/v1/public-key'),
  },

  // LivePix (doações via Pix). App criado em livepix.gg → Configurações da conta → Aplicações.
  livepix: {
    clientId: env('LIVEPIX_CLIENT_ID'),
    clientSecret: env('LIVEPIX_CLIENT_SECRET'),
    scope: env('LIVEPIX_SCOPE', 'messages:read webhooks'),
    oauthBase: env('LIVEPIX_OAUTH_BASE', 'https://oauth.livepix.gg'),
    apiBase: env('LIVEPIX_API_BASE', 'https://api.livepix.gg'),
    pollSec: Number(env('LIVEPIX_POLL_SEC', '20')) || 20,
  },
};

config.localBaseUrl = `http://localhost:${config.port}`;

fs.mkdirSync(config.dataDir, { recursive: true });
fs.mkdirSync(config.logDir, { recursive: true });

module.exports = config;
