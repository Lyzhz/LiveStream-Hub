"""Renderiza Branding/Transitions/lyzard-stinger.webm (VP9 com alfa + som curto) a partir de build/stinger.html."""
import os, subprocess, tempfile, wave
import numpy as np
from playwright.sync_api import sync_playwright

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT_DIR = os.path.join(ROOT, 'Branding', 'Transitions')
os.makedirs(OUT_DIR, exist_ok=True)
tmp = tempfile.mkdtemp(prefix='stinger-')

with sync_playwright() as p:
    b = p.chromium.launch(args=['--allow-file-access-from-files'])
    pg = b.new_page(viewport={'width': 1920, 'height': 1080})
    pg.goto('file://' + os.path.join(ROOT, 'build', 'stinger.html'))
    pg.evaluate('window.ready')
    meta = pg.evaluate('window.META')
    frames = round(meta['FPS'] * meta['TOTAL'])
    canvas = pg.locator('#c')
    for i in range(frames):
        pg.evaluate(f'draw({i / meta["FPS"]})')
        canvas.screenshot(path=os.path.join(tmp, f'f{i:03d}.png'), omit_background=True)
    b.close()

# Som: "whoosh" de escamas (ruído filtrado com varredura) + estalo no corte — sintetizado, livre de direitos
SR = 48000; dur = meta['TOTAL']; n = int(SR * dur); t = np.arange(n) / SR
rng = np.random.default_rng(7); noise = rng.standard_normal(n)
sweep = np.exp(-((t - 0.32) / 0.2) ** 2) + 0.7 * np.exp(-((t - 0.78) / 0.22) ** 2)
# filtro passa-banda simples com frequência variável (ressonador de 2 polos)
y = np.zeros(n); y1 = y2 = 0.0
for i in range(n):
    f = 500 + 2600 * min(1, t[i] / 0.5) if t[i] < 0.55 else 3100 - 2300 * min(1, (t[i] - 0.55) / 0.55)
    w0 = 2 * np.pi * f / SR; r = 0.985
    yi = noise[i] * (1 - r) + 2 * r * np.cos(w0) * y1 - r * r * y2
    y[i] = yi; y2 = y1; y1 = yi
y = y / (np.max(np.abs(y)) + 1e-9) * sweep
click_t = t - meta['CUT_MS'] / 1000
click = np.where(click_t >= 0, np.sin(2 * np.pi * 180 * click_t) * np.exp(-click_t * 28), 0)
audio = y * 0.55 + click * 0.35
audio = audio / (np.max(np.abs(audio)) + 1e-9) * 0.35
wav = os.path.join(tmp, 'a.wav')
with wave.open(wav, 'wb') as w:
    w.setnchannels(1); w.setsampwidth(2); w.setframerate(SR); w.writeframes((audio * 32767).astype(np.int16).tobytes())

out = os.path.join(OUT_DIR, 'lyzard-stinger.webm')
subprocess.run(['ffmpeg', '-y', '-loglevel', 'error', '-framerate', str(meta['FPS']), '-i', os.path.join(tmp, 'f%03d.png'), '-i', wav,
                '-c:v', 'libvpx-vp9', '-pix_fmt', 'yuva420p', '-b:v', '0', '-crf', '28', '-row-mt', '1', '-auto-alt-ref', '0',
                '-c:a', 'libopus', '-b:a', '96k', '-shortest', out], check=True)
print(out, os.path.getsize(out), 'bytes;', frames, 'quadros; corte em', meta['CUT_MS'], 'ms; quadros em', tmp)
