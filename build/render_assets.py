import asyncio, os, sys
from playwright.async_api import async_playwright
from PIL import Image
ROOT = sys.argv[1]; B = 'http://localhost:3333/Branding/Generator/?a='
PANELS = ['sobre-mim','about-me','redes-sociais','regras','setup','agenda','apoie','comandos','discord']
JOBS = [
  ('twitch-banner', 1200, 480, 'Twitch/Banners/twitch-banner-1200x480.png', False),
  ('twitch-offline', 1920, 1080, 'Twitch/Offline/twitch-offline-1920x1080.png', False),
  ('avatar', 800, 800, 'Twitch/Profile/twitch-avatar-800x800.png', False),
  ('youtube-banner', 2560, 1440, 'YouTube/Banners/youtube-banner-2560x1440.png', False),
  ('avatar', 800, 800, 'YouTube/Graphics/youtube-avatar-800x800.png', False),
  ('watermark', 150, 150, 'YouTube/Graphics/youtube-watermark-150x150.png', True),
  ('thumbnail', 1280, 720, 'YouTube/Graphics/thumbnail-template-1280x720.png', False),
  ('youtube-offline', 1920, 1080, 'YouTube/Graphics/youtube-aguardando-live-1920x1080.png', False),
  ('kick-banner', 1920, 1080, 'Kick/Banners/kick-banner-1920x1080.png', False),
  ('kick-offline', 1920, 1080, 'Kick/Offline/kick-offline-1920x1080.png', False),
  ('avatar', 800, 800, 'Kick/Profile/kick-avatar-800x800.png', False),
]
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome')
        pg = await b.new_page()
        async def shot(a, w, h, out, transparent):
            await pg.set_viewport_size({'width': w, 'height': h}); await pg.goto(B + a)
            await pg.wait_for_selector('body[data-ready="1"]'); await pg.wait_for_timeout(400)
            path = os.path.join(ROOT, out); os.makedirs(os.path.dirname(path), exist_ok=True)
            await pg.screenshot(path=path, omit_background=transparent)
            if not transparent: Image.open(path).convert('RGB').save(path, optimize=True)
            return path
        for a, w, h, out, tr in JOBS: print(out, os.path.getsize(await shot(a, w, h, out, tr)) // 1024, 'KB')
        for plat in ['Twitch', 'Kick']:
            names = PANELS if plat == 'Twitch' else ['sobre-mim', 'redes-sociais', 'regras', 'setup', 'agenda']
            for n in names:
                big = await shot('panel-' + n, 640, 200, f'{plat}/Panels/@2x/painel-{n}-640x200.png', True)
                os.makedirs(os.path.join(ROOT, plat, 'Panels'), exist_ok=True)
                Image.open(big).resize((320, 100), Image.LANCZOS).save(os.path.join(ROOT, plat, 'Panels', f'painel-{n}-320x100.png'))
        await b.close()
asyncio.run(main())
