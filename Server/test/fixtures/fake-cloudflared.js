'use strict';
// Simula o cloudflared: imprime o endereço do túnel rápido no stderr e fica aberto.
const args = process.argv.slice(2);
if (args[0] !== 'tunnel' || !args.includes('--url')) { console.error('uso inesperado'); process.exit(2); }
setTimeout(() => {
  process.stderr.write('2026-11-22T08:00:00Z INF Requesting new quick Tunnel on trycloudflare.com...\n');
  process.stderr.write('2026-11-22T08:00:01Z INF |  https://verde-lagarto-teste.trycloudflare.com  |\n');
}, 50);
setInterval(() => {}, 1000);
