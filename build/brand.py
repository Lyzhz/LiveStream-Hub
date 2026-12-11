"""Gera os assets vetoriais da marca Lyzard (símbolo, textura de escamas, silhueta)."""
import math, os, sys
OUT = sys.argv[1]
os.makedirs(f"{OUT}/Logo", exist_ok=True); os.makedirs(f"{OUT}/Textures", exist_ok=True); os.makedirs(f"{OUT}/Illustrations", exist_ok=True)

JADE="#34E39B"; JADE_D="#12A86A"; MOSS="#0E5A3D"; GOLD="#F2C14E"; OBS0="#070C0A"; OBS1="#0B1411"; OBS2="#11201B"

SCALE = "M50 0 C78 0 100 18 100 44 C100 74 74 100 50 120 C26 100 0 74 0 44 C0 18 22 0 50 0 Z"

def mark(variant="color"):
    if variant == "mono":
        return f'''<svg xmlns="http://www.w3.org/2000/svg" viewBox="-6 -6 112 132">
<path d="{SCALE}" fill="none" stroke="currentColor" stroke-width="7"/>
<path d="M50 9 V28 M50 77 V104" stroke="currentColor" stroke-width="4" stroke-linecap="round"/>
<path d="M14 52 C30 31 70 31 86 52 C70 73 30 73 14 52 Z" fill="currentColor"/>
<path d="M50 37 C55.5 44 55.5 60 50 67 C44.5 60 44.5 44 50 37 Z" fill="#000" fill-opacity=".85"/>
</svg>'''
    return f'''<svg xmlns="http://www.w3.org/2000/svg" viewBox="-6 -6 112 132">
<defs>
 <linearGradient id="sc" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#16362A"/><stop offset="1" stop-color="{OBS0}"/></linearGradient>
 <linearGradient id="rim" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="{JADE}"/><stop offset="1" stop-color="{JADE_D}"/></linearGradient>
 <radialGradient id="iris" cx="50%" cy="50%" r="50%"><stop offset="0" stop-color="#FFE7A0"/><stop offset=".45" stop-color="{GOLD}"/><stop offset="1" stop-color="#2F9E5E"/></radialGradient>
 <clipPath id="eye"><path d="M14 52 C30 31 70 31 86 52 C70 73 30 73 14 52 Z"/></clipPath>
</defs>
<path d="{SCALE}" fill="url(#sc)" stroke="url(#rim)" stroke-width="6" stroke-linejoin="round"/>
<path d="M50 9 V27 M50 78 V104" stroke="{JADE}" stroke-opacity=".55" stroke-width="3.2" stroke-linecap="round"/>
<g clip-path="url(#eye)">
 <rect x="0" y="0" width="100" height="120" fill="#0A1A13"/>
 <circle cx="50" cy="52" r="19" fill="url(#iris)"/>
 <path class="pupil" d="M50 35 C55.5 43 55.5 61 50 69 C44.5 61 44.5 43 50 35 Z" fill="{OBS0}"/>
 <circle cx="56.5" cy="45" r="2.6" fill="#fff" fill-opacity=".85"/>
</g>
<path d="M14 52 C30 31 70 31 86 52 C70 73 30 73 14 52 Z" fill="none" stroke="{JADE}" stroke-width="2.4"/>
</svg>'''

def scale_tile(w=44, h=52, step=None, base=("#14291F","#0A140F"), line="#040806", keel="#2A5A43", opacity=1.0, name="scales"):
    """Ladrilho sem emendas de escamas sobrepostas (linhas de baixo desenhadas primeiro)."""
    step = step or h*0.56
    tw, th = w, step*2
    sx, sy = w/100, h/120
    def one(cx, cy):
        return (f'<g transform="translate({cx-w/2:.2f} {cy:.2f}) scale({sx:.4f} {sy:.4f})">'
                f'<path d="{SCALE}" fill="url(#g{name})" stroke="{line}" stroke-width="{2.2/sx:.2f}"/>'
                f'<path d="M50 14 V70" stroke="{keel}" stroke-width="{1.2/sx:.2f}" stroke-linecap="round" opacity=".45"/>'
                f'<path d="M22 22 C34 10 66 10 78 22" fill="none" stroke="#3E7C5E" stroke-opacity=".35" stroke-width="{1.2/sx:.2f}"/>'
                '</g>')
    items=[]
    rows=range(4,-3,-1)  # baixo -> cima (as de cima sobrepõem a ponta das de baixo? escamas apontam para baixo e cobrem a linha seguinte)
    # Telhado: cada linha cobre a parte de cima da linha abaixo => desenhar de baixo para cima.
    for r in rows:
        y = r*step - h*0.5
        off = (w/2) if (r % 2) else 0
        for c in range(-1,3):
            items.append(one(c*w+off, y))
    return f'''<svg xmlns="http://www.w3.org/2000/svg" width="{tw:.0f}" height="{th:.2f}" viewBox="0 0 {tw:.2f} {th:.2f}" opacity="{opacity}">
<defs><linearGradient id="g{name}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="{base[0]}"/><stop offset="1" stop-color="{base[1]}"/></linearGradient></defs>
<rect width="100%" height="100%" fill="{base[1]}"/>
{''.join(items)}
</svg>'''

def lizard(L=1000):
    """Silhueta de lagarto vista de cima (marcha diagonal), gerada por espinha + perfil de largura."""
    def spine(t):
        x = L*0.06 + t*L*0.88
        y = L*0.22 + math.sin(t*math.pi*1.25 - 0.35)*L*0.045
        return x, y
    def width(t):
        pts=[(0,0.006),(0.018,0.026),(0.05,0.046),(0.075,0.05),(0.1,0.043),(0.125,0.03),(0.15,0.036),(0.22,0.056),(0.31,0.062),(0.39,0.055),(0.44,0.044),(0.49,0.032),(0.6,0.021),(0.78,0.011),(0.93,0.004),(1,0.0)]
        for (a,wa),(b,wb) in zip(pts,pts[1:]):
            if a<=t<=b:
                u=(t-a)/(b-a); u=u*u*(3-2*u); return L*(wa+(wb-wa)*u)
        return 0
    def frame(t):
        x,y=spine(t); x2,y2=spine(min(1,t+1e-3)); dx,dy=x2-x,y2-y; n=math.hypot(dx,dy) or 1
        return x,y,dx/n,dy/n
    N=260; left=[]; right=[]
    for i in range(N+1):
        t=i/N; x,y,tx,ty=frame(t); nx,ny=-ty,tx; wv=width(t)
        left.append((x+nx*wv,y+ny*wv)); right.append((x-nx*wv,y-ny*wv))
    body="M"+" L".join(f"{x:.1f} {y:.1f}" for x,y in left+right[::-1])+"Z"
    parts=[]
    def leg(t, side, kind, phase):
        # kind: 'front' -> cotovelo para fora/trás, mão para frente ; 'hind' -> joelho para fora/frente, pé para trás
        x,y,tx,ty=frame(t); fx,fy=-tx,-ty  # frente = em direção à cabeça
        nx,ny=-ty*side, tx*side
        w=width(t)
        p0=(x+nx*w*0.6, y+ny*w*0.6)
        if kind=='front':
            e=(p0[0]+nx*L*0.075+fx*L*(-0.01+0.03*phase), p0[1]+ny*L*0.075+fy*L*(-0.01+0.03*phase))
            h=(e[0]+fx*L*0.055+nx*L*0.01, e[1]+fy*L*0.055+ny*L*0.01); toe_dir=(fx*0.8+nx*0.6, fy*0.8+ny*0.6)
        else:
            e=(p0[0]+nx*L*0.07+fx*L*(0.035-0.03*phase), p0[1]+ny*L*0.07+fy*L*(0.035-0.03*phase))
            h=(e[0]-fx*L*0.065+nx*L*0.012, e[1]-fy*L*0.065+ny*L*0.012); toe_dir=(-fx*0.5+nx*0.85, -fy*0.5+ny*0.85)
        sw=L*0.019
        parts.append(f'<path d="M{p0[0]:.1f} {p0[1]:.1f} L{e[0]:.1f} {e[1]:.1f} L{h[0]:.1f} {h[1]:.1f}" fill="none" stroke="currentColor" stroke-width="{sw:.1f}" stroke-linecap="round" stroke-linejoin="round"/>')
        base=math.atan2(toe_dir[1],toe_dir[0])
        for k in range(5):
            a=base+(k-2)*0.38
            tl=L*(0.026 if k in (1,2,3) else 0.019)
            ex,ey=h[0]+math.cos(a)*tl, h[1]+math.sin(a)*tl
            parts.append(f'<path d="M{h[0]:.1f} {h[1]:.1f} L{ex:.1f} {ey:.1f}" stroke="currentColor" stroke-width="{L*0.0065:.1f}" stroke-linecap="round"/>')
            parts.append(f'<circle cx="{ex:.1f}" cy="{ey:.1f}" r="{L*0.0058:.1f}" fill="currentColor"/>')
    # marcha diagonal: dianteira esquerda + traseira direita avançadas
    leg(0.165, 1,'front',1.0); leg(0.165,-1,'front',0.0)
    leg(0.415, 1,'hind',0.0);  leg(0.415,-1,'hind',1.0)
    # olhos (recortes) para leitura de cabeça
    hx,hy,tx,ty=frame(0.06); nx,ny=-ty,tx
    eyes=''.join(f'<circle cx="{hx+nx*s*L*0.03:.1f}" cy="{hy+ny*s*L*0.03:.1f}" r="{L*0.0075:.1f}" fill="#070C0A"/>' for s in (1,-1))
    return f'''<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {L} {L*0.45:.0f}" fill="currentColor" color="{JADE}">
{''.join(parts)}<path d="{body}"/>{eyes}</svg>'''

open(f"{OUT}/Logo/lyzard-mark.svg","w").write(mark())
open(f"{OUT}/Logo/lyzard-mark-mono.svg","w").write(mark("mono"))
open(f"{OUT}/Textures/scales-dark.svg","w").write(scale_tile())
open(f"{OUT}/Textures/scales-jade.svg","w").write(scale_tile(base=("#1E6B4A","#0D3A27"), line="#06140E", keel="#5BE3A8", name="j"))
open(f"{OUT}/Textures/scales-fine.svg","w").write(scale_tile(w=22,h=26, name="f"))
open(f"{OUT}/Illustrations/lizard-topdown.svg","w").write(lizard())
print("ok")
