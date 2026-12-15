import sys, os; sys.path.insert(0, '/tmp/lemo/repo'); os.environ['LEMO_FETCH'] = '0'
import numpy as np, soundfile as sf
from core.audio import sampler as S, pluck as P
from core.audio.sfx import SR, add
S.seed(3)
OUT = '/tmp/out/music'; os.makedirs(OUT, exist_ok=True)
CH = {'C':['C','E','G'],'G':['G','B','D'],'Am':['A','C','E'],'F':['F','A','C'],'Dm':['D','F','A'],'Em':['E','G','B']}
def loop(name, bars, bpm, fn, room=.2, beats=4):
    beat = 60 / bpm; L = bars * beats * beat
    b = np.zeros((int((L + 4) * SR), 2), np.float32)
    fn(b, beat)
    b = S.room(b, size=.4, mix=room)
    n = int(L * SR); out = b[:n].copy(); tail = b[n:]
    out[:len(tail)] += tail[:n]               # the tail rings into the start: seamless loop
    out = out / np.abs(out).max() * .8
    sf.write(f'{OUT}/{name}.wav', out, SR); print(name, round(L, 1))

def playful(b, beat):  # pizzicato strings + glockenspiel, shaker
    prog = ['C','Am','F','G','C','Am','F','G']
    mel = ['E5','G5','A5','G5','E5','D5','C5','D5','E5','E5','D5','D5','C5','-','-','-',
           'E5','G5','A5','C6','A5','G5','E5','G5','F5','E5','D5','E5','C5','-','-','-']
    for bar, c in enumerate(prog):
        t0 = bar * 4 * beat
        add(b, S.note('cellos_pizz', CH[c][0] + '3', beat, .7), t0, .9, -.1)
        add(b, S.note('cellos_pizz', CH[c][2] + '3', beat, .6), t0 + 2*beat, .8, -.1)
        for k in (1, 3):
            add(b, S.chord('violins_pizz', [n + '4' for n in CH[c]], beat, .45, strum=.012), t0 + k*beat, .55, .25)
        for k in range(8): add(b, S.hit('shaker', 'down' if k % 2 == 0 else 'up', .35, dur=.2), t0 + k*beat/2, .35, .4)
    for i, m in enumerate(mel):
        if m != '-': add(b, S.note('glockenspiel', m, beat, .5), i * beat, .5, .1)

def marimba(b, beat):  # sunny marimba, pizz bass, claps on 2 and 4
    prog = ['C','G','Am','F','C','G','F','C']
    for bar, c in enumerate(prog):
        t0 = bar * 4 * beat
        add(b, S.note('contrabass_pizz', CH[c][0] + '2', beat*1.5, .75), t0, .9)
        add(b, S.note('contrabass_pizz', CH[c][2] + '2', beat, .6), t0 + 2*beat, .8)
        arp = [CH[c][0]+'4', CH[c][1]+'4', CH[c][2]+'4', CH[c][1]+'5', CH[c][2]+'4', CH[c][1]+'4', CH[c][0]+'5', CH[c][2]+'4']
        for k, p in enumerate(arp): add(b, S.note('marimba', p, beat/2, .55 + .1*(k % 2 == 0)), t0 + k*beat/2, .7, -.2 + .05*k)
        for k in (1, 3): add(b, S.hit('claps', 'solo', .45), t0 + k*beat, .35, .15)
        add(b, S.hit('frame_drum', 'small', .5), t0, .4)

def calm(b, beat):  # harp arpeggios + flute melody, slow
    prog = ['F','C','Dm','C','F','C','G','C']
    mel = ['A5','-','G5','-','E5','-','-','-','F5','-','E5','-','D5','-','-','-','A5','-','C6','-','G5','-','-','-','D5','-','E5','-','C5','-','-','-']
    for bar, c in enumerate(prog):
        t0 = bar * 4 * beat
        notes = [CH[c][0]+'3', CH[c][1]+'3', CH[c][2]+'3', CH[c][0]+'4', CH[c][1]+'4', CH[c][0]+'4', CH[c][2]+'3', CH[c][1]+'3']
        for k, p in enumerate(notes): add(b, S.note('harp', p, beat*2, .5), t0 + k*beat/2, .7, -.3)
    for i, m in enumerate(mel):
        if m != '-': add(b, S.note('flute', m, beat*1.8, .45, attack=.04), i * beat, .45, .2)

def march(b, beat):  # bouncy cartoon: tuba staccato, xylophone, snare taps
    prog = ['C','G','C','G','F','C','G','C']
    mel = ['C5','E5','G5','E5','D5','F5','A5','F5','E5','G5','C6','G5','D5','B4','G4','-',
           'A4','C5','F5','C5','G4','C5','E5','C5','D5','G5','B5','G5','C6','-','C5','-']
    for bar, c in enumerate(prog):
        t0 = bar * 4 * beat
        for k in range(4): add(b, S.note('tuba_stac', (CH[c][0] if k % 2 == 0 else CH[c][2]) + '2', beat*.5, .65), t0 + k*beat, .8, -.1)
        for k in range(4): add(b, S.hit('snare2', 'taps', .3 + .15*(k % 2), dur=.25), t0 + k*beat + beat/2, .3, .2)
    for i, m in enumerate(mel):
        if m != '-': add(b, S.note('xylophone', m, beat*.8, .6), i * beat, .6, .15)

def lullaby(b, beat):  # music box + vibraphone pad, gentle
    prog = ['C','Am','F','G','C','Am','Dm','G']
    mel = ['E6','D6','C6','D6','E6','E6','E6','-','D6','D6','D6','-','E6','G6','G6','-',
           'E6','D6','C6','D6','E6','E6','E6','C6','D6','D6','E6','D6','C6','-','-','-']
    for bar, c in enumerate(prog):
        t0 = bar * 3 * beat
        add(b, S.chord('vibraphone', [n + '4' for n in CH[c]], beat*3, .35), t0, .45)
        add(b, S.note('cellos_pizz', CH[c][0] + '3', beat*2, .45), t0, .5)
    for i, m in enumerate(mel):
        if m != '-': add(b, P.pluck('music_box', m, beat*1.5, .55), i * beat * .75, .6, .1)

loop('playful-pizzicato', 8, 112, playful, .18)
loop('sunny-marimba', 8, 104, marimba, .15)
loop('calm-harp', 8, 76, calm, .3)
loop('cartoon-march', 8, 120, march, .12)
loop('sleepy-music-box', 8, 66, lullaby, .3, beats=3)
