'use strict';
/**
 * Proteções do servidor local:
 *  - Requisições vindas pelo túnel público (Cloudflare) só podem acessar /webhooks/kick.
 *  - POST/PUT/DELETE da API exigem Origin local + cabeçalho X-Lyzard (impede CSRF de sites externos).
 *  - WebSocket só aceita origens locais (OBS/CEF, painel) ou sem Origin.
 */
const config = require('../config');

const LOCAL_ORIGIN = /^(https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?|file:\/\/|null)$/i;

function viaTunnel(req) {
  return !!(req.headers['cf-connecting-ip'] || req.headers['cf-ray'] || req.headers['x-forwarded-for'] || req.headers['forwarded']);
}

function guard(req, res, next) {
  if (viaTunnel(req) && !req.path.startsWith('/webhooks/')) return res.status(404).end();
  if (req.path.startsWith('/api/') && !['GET', 'HEAD', 'OPTIONS'].includes(req.method)) {
    const origin = req.headers.origin;
    if ((origin && !LOCAL_ORIGIN.test(origin)) || req.headers['x-lyzard'] !== '1') return res.status(403).json({ error: 'Origem não permitida' });
  }
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'no-referrer');
  next();
}

function allowWs(req) {
  if (viaTunnel(req)) return false;
  const origin = req.headers.origin;
  return !origin || LOCAL_ORIGIN.test(origin);
}

module.exports = { guard, allowWs, viaTunnel, LOCAL_ORIGIN, config };
