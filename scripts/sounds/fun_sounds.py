import sys, os; sys.path.insert(0, '/tmp/lemo/repo')
os.environ['LEMO_FETCH'] = '0'
import numpy as np, soundfile as sf
from core.audio import sampler as S, pluck as P
from core.audio.sfx import SR, add, limit
S.seed(7)
OUT = '/tmp/out/sfx'
def buf(d): return np.zeros((int(d * SR), 2), np.float32)
def save(name, b, room=.12):
    b = S.room(b, size=.3, mix=room) if room else b
    # trim trailing silence, short fade out
    a = np.abs(b).max(1); idx = np.where(a > 1e-3)[0]; end = min(len(b), idx[-1] + int(.05 * SR)) if len(idx) else len(b)
    b = b[:end].copy(); f = min(int(.03 * SR), len(b)); b[-f:] *= np.linspace(1, 0, f)[:, None]
    b = b / max(1e-6, np.abs(b).max()) * .8
    sf.write(f'{OUT}/{name}.wav', b, SR)
    print(name, round(len(b) / SR, 2))

# 1 Magic: harp glissando up + glockenspiel sparkle
b = buf(3)
for i, p in enumerate(['C4','D4','E4','G4','A4','C5','D5','E5','G5','A5','C6']): add(b, S.note('harp', p, 1.5, .55 + i*.02), i*.045, .8, -.6 + i*.12)
for i, p in enumerate(['C6','E6','G6','C7']): add(b, S.note('glockenspiel', p, 1.2, .5), .5 + i*.07, .5, .3)
save('magic', b, .25)
# 2 Xylophone up
b = buf(2)
for i, p in enumerate(['C5','D5','E5','F5','G5','A5','B5','C6']): add(b, S.note('xylophone', p, .4, .7), i*.06, .9, -.4 + i*.1)
save('xylo-up', b)
# 3 Xylophone down
b = buf(2)
for i, p in enumerate(['C6','B5','A5','G5','F5','E5','D5','C5']): add(b, S.note('xylophone', p, .4, .7), i*.06, .9, .4 - i*.1)
save('xylo-down', b)
# 4 Drum roll + cymbal
b = buf(4)
add(b, S.hit('snare2', 'roll', .55, dur=2.0), 0, .8)
add(b, S.hit('clash', 'crash', .8), 2.0, .8)
add(b, S.hit('bass_drum', None, .8), 2.0, .7)
save('drum-roll', b, .1)
# 5 Wah wah wah (sad trombone/tuba "oops")
b = buf(3.5)
for i, p in enumerate(['C3','B2','Bb2']): add(b, S.note('trombone', p, .45, .6), i*.5, .9)
add(b, S.note('trombone', 'A2', 1.2, .55, attack=.02), 1.5, .9)
save('wah-wah', b)
# 6 Level up / win (glockenspiel + marimba arpeggio)
b = buf(2.5)
for i, p in enumerate(['C5','E5','G5','C6']): add(b, S.note('marimba', p, .5, .75), i*.09, .8)
for i, p in enumerate(['C6','E6','G6','C7']): add(b, S.note('glockenspiel', p, 1.5, .55), i*.09, .45, .2)
save('win', b)
# 7 Triangle ding
b = buf(3); add(b, S.hit('triangle', 'open', .7), 0); save('triangle', b, .05)
# 8 Tick tock (woodblock)
b = buf(2.1)
for i in range(4): add(b, S.hit('woodblock', 'a' if i % 2 == 0 else 'c', .7), i*.5)
save('tick-tock', b, .05)
# 9 Big claps (real group claps)
b = buf(3)
for i in range(6): add(b, S.hit('claps', 'group', .8), i*.32, .9, (-1)**i*.2)
save('claps', b, .1)
# 10 Boing / bounce (marimba notes bouncing down faster)
b = buf(2); t = 0; gap = .22
for i, p in enumerate(['G5','E5','C5','G4','E4','C4']): add(b, S.note('marimba', p, .3, .8 - i*.08), t); t += gap; gap *= .78
save('bounce', b)
# 11 Shaker swish
b = buf(1.2); add(b, S.hit('shaker', 'roll', .7, dur=.8), 0); save('shaker', b, .05)
# 12 Big boom (timpani)
b = buf(3); add(b, S.hit('timpani', 0, .9), 0); add(b, S.hit('gran_cassa', 'hit', .6), 0, .6); save('boom', b, .1)
# 13 Music box twinkle
b = buf(3)
for i, p in enumerate(['C6','C6','G6','G6','A6','A6','G6']): add(b, P.pluck('music_box', p, 1.0, .7), i*.22)
save('music-box', b, .2)
# 14 Bell chime (hand chimes)
b = buf(3)
for i, p in enumerate(['E5','C5','D5','G4']): add(b, S.note('hand_chimes', p, 1.2, .6), i*.35)
save('chimes', b, .2)
# 15 Cowbell + conga "ta-dum"
b = buf(1.5); add(b, S.hit('conga', 'conga', .8), 0); add(b, S.hit('conga', 'tumba', .8), .18); add(b, S.hit('cowbell', None, .6), .36, .6)
save('ta-dum', b, .05)
