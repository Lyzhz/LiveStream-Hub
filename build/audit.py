"""Auditoria visual: renderiza overlays em 1920x1080 e 2560x1440, dispara eventos de demonstração."""
import asyncio, json, sys, os, urllib.request
from playwright.async_api import async_playwright
from PIL import Image, ImageDraw, ImageFilter
BASE = 'http://localhost:3333'; OUT = sys.argv[1] if len(sys.argv) > 1 else 'scratch/audit'; os.makedirs(OUT, exist_ok=True)
ONLY = sys.argv[2].split(',') if len(sys.argv) > 2 else None

def api(path, body=None, method='POST'):
    req = urllib.request.Request(BASE + path, data=json.dumps(body or {}).encode(), method=method, headers={'Content-Type': 'application/json', 'X-Lyzard': '1'})
    return json.loads(urllib.request.urlopen(req).read() or b'{}')

def fake_game(w, h):
    """Fundo que simula um jogo colorido e movimentado (para julgar contraste/legibilidade)."""
    img = Image.new('RGB', (w, h)); d = ImageDraw.Draw(img)
    for y in range(h):
        t = y / h; d.line([(0, y), (w, y)], fill=(int(90 + 120 * t), int(150 + 60 * (1 - t)), int(220 - 120 * t)))
    import random; r = random.Random(4)
    for i in range(14):
        x = r.randint(-200, w); s = r.randint(int(h*.2), int(h*.5))
        d.polygon([(x, h*0.75), (x + s, h*0.75 - s*0.8), (x + 2*s, h*0.75)], fill=(r.randint(40, 90), r.randint(100, 150), r.randint(60, 100)))
    d.rectangle([0, int(h*.74), w, h], fill=(70, 120, 50))
    for i in range(60):
        x, y, rr = r.randint(0, w), r.randint(int(h*.7), h), r.randint(8, 40)
        d.ellipse([x-rr, y-rr, x+rr, y+rr], fill=(r.randint(180, 255), r.randint(180, 255), r.randint(60, 200)))
    d.rectangle([int(w*.45), int(h*.45), int(w*.55), int(h*.75)], fill=(240, 240, 235))
    return img.filter(ImageFilter.GaussianBlur(1))

async def shot(page, url, path, w, h, wait=1500, before=None, compose=None):
    await page.set_viewport_size({'width': w, 'height': h})
    await page.goto(BASE + url); await page.wait_for_timeout(700)
    if before: before()
    await page.wait_for_timeout(wait)
    await page.screenshot(path=path, omit_background=True)
    if compose:
        bg = compose(w, h).convert('RGBA'); fg = Image.open(path).convert('RGBA')
        bg.alpha_composite(fg); bg.convert('RGB').save(path)

async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--autoplay-policy=no-user-gesture-required'])
        pg = await b.new_page()
        pg.on('console', lambda m: m.type in ('error', 'warning') and print('  console:', m.text))
        pg.on('pageerror', lambda e: print('  PAGEERROR:', e))
        jobs = [
            ('gameplay-tl', '/overlay/gameplay-tl', 2560, 1440, None, fake_game),
            ('gameplay-br-1080', '/overlay/gameplay-br', 1920, 1080, None, fake_game),
            ('starting', '/overlay/starting', 2560, 1440, None, None),
            ('starting-1080', '/overlay/starting', 1920, 1080, None, None),
            ('brb', '/overlay/brb', 1920, 1080, 'chat', None),
            ('chatting', '/overlay/chatting', 1920, 1080, 'chat', None),
            ('intermission', '/overlay/intermission', 1920, 1080, 'chat', None),
            ('ending', '/overlay/ending', 1920, 1080, None, None),
            ('offline', '/overlay/offline', 1920, 1080, None, None),
            ('webcam-frame', '/overlay/webcam-frame', 1280, 720, None, fake_game),
            ('chat', '/overlay/chat', 600, 900, 'chat', fake_game),
            ('nowplaying', '/overlay/now-playing', 1000, 150, None, fake_game),
        ]
        for name, url, w, h, ev, comp in jobs:
            if ONLY and name not in ONLY: continue
            def fire():
                if ev == 'chat':
                    api('/api/test/chat-clear')
                    for m in [('twitch','HyruleRunner','Boa noite, toca! Bora zerar hoje?',['subscriber']),('youtube','Mariana Gecko','Overlay ficou absurdo de bonito 😍',[]),('kick','scalesgamer','vai pela esquerda que tem um baú',['moderator']),('twitch','Lagarto_Supremo','KKKKKKKK o lagarto não erra',[]),('youtube','Pedro Teiú','Qual a build pra esse boss?',['member']),('twitch','NightCrawler','gg',[])]:
                        api('/api/test/chat', {'platform': m[0], 'user': m[1], 'text': m[2], 'badges': m[3]})
            print('render', name)
            await shot(pg, url, f'{OUT}/{name}.png', w, h, before=fire, compose=comp)
        for t, plat in [('follow','twitch'),('superchat','youtube'),('raid','twitch'),('resub','kick')]:
            if ONLY and 'alerts' not in ONLY: continue
            print('render alert', t)
            await pg.set_viewport_size({'width': 1280, 'height': 360}); await pg.goto(BASE + '/overlay/alerts'); await pg.wait_for_timeout(600)
            api('/api/test/alert', {'type': t, 'platform': plat}); await pg.wait_for_timeout(1700)
            await pg.screenshot(path=f'{OUT}/alert-{t}.png', omit_background=True)
            bg = fake_game(1280, 360).convert('RGBA'); fg = Image.open(f'{OUT}/alert-{t}.png').convert('RGBA'); bg.alpha_composite(fg); bg.convert('RGB').save(f'{OUT}/alert-{t}.png')
        await b.close()
if __name__ == '__main__': asyncio.run(main())
