"""Sons originais dos alertas (sintetizados; livres de direitos). 48 kHz, mono, 16-bit."""
import numpy as np, wave, sys, os
SR = 48000
OUT = sys.argv[1]; os.makedirs(OUT, exist_ok=True)

def env(n, a=0.005, d=0.4, curve=4.0):
    t = np.arange(n) / SR
    e = np.minimum(1, t / a) * np.exp(-curve * np.maximum(0, t - a) / d)
    return e

def tone(freq, dur, kind='tri', vib=0.0, decay=0.4, curve=4.0):
    n = int(SR * dur); t = np.arange(n) / SR
    ph = 2 * np.pi * freq * t + vib * np.sin(2 * np.pi * 5.5 * t)
    if kind == 'sine': w = np.sin(ph)
    elif kind == 'tri': w = 2 / np.pi * np.arcsin(np.sin(ph))
    elif kind == 'bell': w = np.sin(ph) + 0.35 * np.sin(2.76 * ph) * np.exp(-6 * t) + 0.2 * np.sin(5.4 * ph) * np.exp(-12 * t)
    return w * env(n, d=decay, curve=curve)

def click(dur=0.03, freq=3200):
    n = int(SR * dur); t = np.arange(n) / SR
    return (np.random.default_rng(3).standard_normal(n) * 0.4 + np.sin(2 * np.pi * freq * t)) * np.exp(-t * 180)

def mix(total, parts):
    out = np.zeros(int(SR * total))
    for start, sig, gain in parts:
        s = int(SR * start); e = min(len(out), s + len(sig)); out[s:e] += sig[: e - s] * gain
    return out

def reverb(x, taps=((0.031, .35), (0.047, .28), (0.073, .2), (0.11, .14), (0.17, .08))):
    y = x.copy()
    for d, g in taps:
        k = int(SR * d); y[k:] += x[:-k] * g
    return y

def save(name, x, peak=0.5):
    x = reverb(x); x = x / (np.max(np.abs(x)) + 1e-9) * peak
    fade = int(SR * 0.02); x[-fade:] *= np.linspace(1, 0, fade)
    with wave.open(os.path.join(OUT, name), 'wb') as w:
        w.setnchannels(1); w.setsampwidth(2); w.setframerate(SR)
        w.writeframes((x * 32767).astype(np.int16).tobytes())

# follow: dois toques suaves (sexta maior) + "estalo de escama"
save('follow.wav', mix(1.2, [(0, click(), .5), (0.02, tone(659.25, .9, 'bell', decay=.35), .8), (0.14, tone(1046.5, .9, 'bell', decay=.4), .6)]))
# sub: arpejo ascendente quente (I-III-V-VIII)
save('sub.wav', mix(1.6, [(i * .09, tone(f, 1.2, 'tri', decay=.5), .55) for i, f in enumerate([392, 493.88, 587.33, 783.99])] + [(.36, tone(1174.66, 1.2, 'bell', decay=.5), .35)]))
# gift: brilho cascata
save('gift.wav', mix(1.6, [(i * .055, tone(f, .8, 'bell', decay=.3), .45) for i, f in enumerate([1318.5, 1174.7, 1568, 1396.9, 1760, 2093])]))
# raid: tambor grave + acorde que cresce
def swell(freqs, dur):
    n = int(SR * dur); t = np.arange(n) / SR; e = np.minimum(1, t / (dur * .45)) * np.exp(-np.maximum(0, t - dur * .45) * 3)
    return sum(2 / np.pi * np.arcsin(np.sin(2 * np.pi * f * t)) for f in freqs) * e
drum = lambda: np.sin(2 * np.pi * np.cumsum(np.linspace(140, 45, int(SR * .35))) / SR) * np.exp(-np.arange(int(SR * .35)) / SR * 10)
save('raid.wav', mix(2.0, [(0, drum(), 1), (.22, drum(), .8), (.3, swell([196, 293.66, 392, 587.33], 1.5), .35)]), peak=.55)
# tip: "gema" — tilintar metálico
save('tip.wav', mix(1.4, [(0, tone(2637, .6, 'bell', decay=.25), .5), (.07, tone(3136, .6, 'bell', decay=.25), .4), (.16, tone(1567.98, 1.0, 'bell', decay=.45), .55)]))
# epic: tambor + fanfarra ascendente (I-V-VIII-X) + brilho final — versão para apoios grandes
save('epic.wav', mix(2.8, [(0, drum(), 1), (.16, drum(), .7)]
  + [(.2 + i * .11, tone(f, 1.6, 'tri', decay=.6), .5) for i, f in enumerate([261.63, 392, 523.25, 659.25])]
  + [(.62, swell([523.25, 659.25, 783.99, 1046.5], 2.0), .3)]
  + [(.9 + i * .06, tone(f, .9, 'bell', decay=.35), .32) for i, f in enumerate([1568, 2093, 2637, 3136])]), peak=.55)
print('ok')
