'use strict';
const { isolate } = require('./helpers');
isolate();
const test = require('node:test');
const assert = require('node:assert/strict');
const WebSocket = require('ws');

test('servidor local: CSRF, túnel e WebSocket de origem externa', async () => {
  const { server } = require('../src/index');
  await new Promise((r) => (server.listening ? r() : server.on('listening', r)));
  const base = `http://127.0.0.1:${server.address().port}`;
  const put = (headers) => fetch(`${base}/api/settings`, { method: 'PUT', headers: { 'Content-Type': 'application/json', ...headers }, body: '{"chat":{"maxMessages":5}}' });
  assert.equal((await put({})).status, 403, 'sem X-Lyzard');
  assert.equal((await put({ 'X-Lyzard': '1', Origin: 'https://site-malicioso.com' })).status, 403, 'origem externa');
  assert.equal((await put({ 'X-Lyzard': '1', Origin: base })).status, 200, 'painel local');
  assert.equal((await fetch(`${base}/dashboard`, { headers: { 'cf-connecting-ip': '8.8.8.8' } })).status, 404, 'painel não exposto no túnel');
  assert.equal((await fetch(`${base}/overlay/gameplay-tl`, { redirect: 'manual' })).status, 302);
  const ok = await new Promise((r) => { const ws = new WebSocket(`${base.replace('http', 'ws')}/ws`, { origin: 'http://localhost:3333' }); ws.on('message', (m) => { r(JSON.parse(m).type); ws.close(); }); ws.on('error', () => r('erro')); });
  assert.equal(ok, 'hello');
  const blocked = await new Promise((r) => { const ws = new WebSocket(`${base.replace('http', 'ws')}/ws`, { origin: 'https://site-malicioso.com' }); ws.on('open', () => r('aberto')); ws.on('error', () => r('bloqueado')); });
  assert.equal(blocked, 'bloqueado');
  server.close(); setTimeout(() => process.exit(0), 100);
});
