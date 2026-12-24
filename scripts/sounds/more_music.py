"""
Second set of background tunes (own melodies, written for ProDraw).
Needs: apt install fluidsynth fluid-soundfont-gm ffmpeg; pip install numpy scipy mido
Run:   python3 scripts/sounds/more_music.py   -> public/sounds/music/*.mp3
Every tune is a seamless loop: the ringing tail of the end is mixed into the start.
"""
import warnings
import os, re, subprocess, sys, tempfile
import mido, numpy as np
from scipy.io import wavfile

warnings.filterwarnings('ignore', category=wavfile.WavFileWarning)
SR = 48000
SF2 = '/usr/share/sounds/sf2/FluidR3_GM.sf2'
OUT = os.path.join(os.path.dirname(__file__), '../../public/sounds/music')
PC = {'C': 0, 'D': 2, 'E': 4, 'F': 5, 'G': 7, 'A': 9, 'B': 11}
CHORD = {'': (0, 4, 7), 'm': (0, 3, 7), '7': (0, 4, 10)}
rng = np.random.default_rng(4)


def pitch(n):
    m = re.fullmatch(r'([A-G])([#b]?)(-?\d)', n)
    return PC[m[1]] + {'#': 1, 'b': -1, '': 0}[m[2]] + 12 * (int(m[3]) + 1)


def chord(name, octave):
    m = re.fullmatch(r'([A-G][#b]?)(m|7|)', name)
    root = pitch(m[1] + str(octave))
    return [root + i for i in CHORD[m[2]]]


class Song:
    def __init__(self, bpm, bars, beats=4, room=.35):
        self.bpm, self.len, self.beats, self.room = bpm, bars * beats, beats, room
        self.ev, self.setup, self.chan = [], [], {}

    def inst(self, name, program, vol=100, pan=64, reverb=45):
        ch = 9 if program is None else [c for c in range(16) if c != 9][len([v for v in self.chan.values() if v != 9])]
        self.chan[name] = ch
        if program is not None: self.setup.append(mido.Message('program_change', channel=ch, program=program))
        for cc, v in ((7, vol), (10, pan), (91, reverb)): self.setup.append(mido.Message('control_change', channel=ch, control=cc, value=v))

    def note(self, inst, p, at, dur, vel=80):
        ch = self.chan[inst]
        at = max(0, at + rng.normal(0, .006))
        vel = int(np.clip(vel + rng.normal(0, 4), 1, 127))
        p = pitch(p) if isinstance(p, str) else p
        self.ev += [(at, 1, mido.Message('note_on', channel=ch, note=p, velocity=vel)), (at + dur, 0, mido.Message('note_off', channel=ch, note=p))]

    def tune(self, inst, text, at=0, vel=85, legato=.92, shift=0):
        """'E5 G5/2 -/1.5': note/length in beats, '-' is a rest, '|' only helps the eye."""
        for tok in text.replace('|', ' ').split():
            n, _, d = tok.partition('/')
            d = float(d or 1)
            if n != '-': self.note(inst, pitch(n) + shift, at, d * legato, vel + (6 if at % self.beats == 0 else 0))
            at += d
        return at

    def drums(self, inst, note, pattern, vel=80, bars=None, step=None):
        """One bar of 'x.X.' steps, repeated: x = soft, X = strong."""
        step = step or self.beats / len(pattern)
        for bar in bars if bars is not None else range(self.len // self.beats):
            for i, c in enumerate(pattern):
                if c != '.': self.note(inst, note, bar * self.beats + i * step, .2, vel if c == 'X' else vel * .62)

    def render(self, name):
        mid = mido.MidiFile(ticks_per_beat=960)
        tr = mido.MidiTrack(); mid.tracks.append(tr)
        tr.append(mido.MetaMessage('set_tempo', tempo=mido.bpm2tempo(self.bpm)))
        tr.extend(self.setup)
        last = 0
        for at, _, msg in sorted(self.ev, key=lambda e: (e[0], e[1])):
            t = round(at * 960); tr.append(msg.copy(time=t - last)); last = t
        with tempfile.TemporaryDirectory() as tmp:
            mid.save(f'{tmp}/a.mid')
            subprocess.run(['fluidsynth', '-ni', '-g', '0.5', '-r', str(SR), '-o', f'synth.reverb.level={self.room}', '-o', 'synth.reverb.room-size=0.5', '-F', f'{tmp}/a.wav', '-O', 'float', '-T', 'wav', SF2, f'{tmp}/a.mid'], check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
            a = wavfile.read(f'{tmp}/a.wav')[1].astype(np.float32)
            n = round(self.len * 60 / self.bpm * SR)
            a = np.pad(a, ((0, max(0, n - len(a))), (0, 0)))
            loop, tail = a[:n].copy(), a[n:2 * n]
            loop[:len(tail)] += tail
            def measure(x):
                wavfile.write(f'{tmp}/b.wav', SR, x)
                log = subprocess.run(['ffmpeg', '-hide_banner', '-i', f'{tmp}/b.wav', '-af', 'ebur128', '-f', 'null', '-'], capture_output=True, text=True).stderr
                return float(re.findall(r'I:\s+(-?[\d.]+) LUFS', log)[-1])
            loop *= 10 ** ((-17 - measure(loop)) / 20)            # as loud as the first set
            over = np.abs(loop) > .7                              # round off the few highest peaks
            loop[over] = np.sign(loop[over]) * (.7 + .15 * np.tanh((np.abs(loop[over]) - .7) / .15))
            measure(loop)
            subprocess.run(['ffmpeg', '-y', '-v', 'error', '-i', f'{tmp}/b.wav', '-b:a', '112k', f'{OUT}/{name}.mp3'], check=True)
        print(name, round(n / SR, 3), 's, peak', round(float(np.abs(loop).max()), 2))


KICK, SNARE, CLAP, HAT, OPEN, SHAKER, TAMB, STICK = 36, 38, 39, 42, 46, 70, 54, 37
CONGA_MUTE, CONGA, CONGA_LOW, BONGO_HI, BONGO_LO = 62, 63, 64, 60, 61


def happy_ukulele():
    s = Song(116, 16)
    s.inst('uke', 24, 92, 50); s.inst('whistle', 78, 66, 74, 60); s.inst('bass', 32, 95); s.inst('bell', 9, 92, 84); s.inst('dr', None, 112)
    prog = 'C G Am F C G F C F C Dm G C G F C'.split()
    for b, c in enumerate(prog):
        up = [p if p > 62 else p + 12 for p in chord(c, 4)] + [chord(c, 4)[0] + 12]
        for at, v in ((0, 78), (1, 62), (1.5, 58), (2.5, 66), (3, 70), (3.5, 56)):
            for i, p in enumerate(sorted(set(up), reverse=at % 1 > 0)): s.note('uke', p, b * 4 + at + i * .025, .42, v)
        r = chord(c, 2)
        s.note('bass', r[0], b * 4, 1.4, 88); s.note('bass', r[2], b * 4 + 2, 1.4, 80)
    a = 'E5 G5 G5/1.5 A5/.5 | G5 D5 D5/2 | C5 E5 E5/1.5 D5/.5 | C5 A4 A4/2 | '
    s.tune('whistle', a + 'E5 G5 G5/1.5 A5/.5 | B5 G5 D5/2 | A5 G5/.5 F5/.5 E5 D5 | C5/3 -', 0, 84)
    s.tune('bell', 'A5/.5 C6/.5 A5 F5/2 | G5/.5 C6/.5 G5 E5/2 | F5/.5 A5/.5 F5 D5/2 | G5 A5 B5 D6', 32, 80)
    s.tune('whistle', 'E5 G5 G5/1.5 A5/.5 | B5 G5 D5/2 | A5 G5/.5 F5/.5 E5 D5 | C5/3 -', 48, 84)
    s.drums('dr', KICK, 'X...X...', 74); s.drums('dr', CLAP, '..X...X.', 66); s.drums('dr', SHAKER, 'xXxXxXxX', 58)
    s.render('happy-ukulele')


def desi_sitar():
    # Sa Re Ga Pa Dha (raag Bhupali notes on D) over a drone, keherwa-like 8-beat hand drums.
    s = Song(100, 16)
    s.inst('sitar', 104, 98, 58, 55); s.inst('drone', 104, 80, 80, 70); s.inst('flute', 73, 74, 76, 65); s.inst('bass', 32, 70); s.inst('dr', None, 100)
    for b in range(16):
        for i, p in enumerate(('A3', 'D4', 'D4', 'D3')): s.note('drone', p, b * 4 + i, 1.6, 62)
        s.note('bass', 'D2', b * 4, 1.6, 78); s.note('bass', 'A2' if b % 4 != 3 else 'E2', b * 4 + 2.5, 1.2, 70)
    a = 'D5 E5/.5 F#5/.5 A5 F#5 | E5/.5 F#5/.5 E5 D5/2 | B4 D5/.5 E5/.5 F#5 E5 | D5/.5 B4/.5 A4 D5/2 | '
    b = 'D5 E5/.5 F#5/.5 A5 B5 | D6/.5 B5/.5 A5 F#5/2 | A5/.5 F#5/.5 E5 F#5/.5 E5/.5 D5 | B4/.5 D5/.5 E5/.5 F#5/.5 D5/2 | '
    s.tune('sitar', a + b, 0, 92)
    s.tune('flute', 'A5/3 F#5 | B5/1.5 A5/.5 F#5/2 | E5/1.5 F#5/.5 A5 F#5 | E5/3 -', 32, 84)
    s.tune('sitar', '-/2 D5/.5 E5/.5 F#5 | -/2 A5/.5 B5/.5 A5 | -/2 E5/.5 D5/.5 B4 | A4/.5 B4/.5 D5/.5 E5/.5 F#5/.5 A5/.5 B5/.5 D6/.5', 32, 74)
    s.tune('sitar', b, 48, 92); s.tune('flute', 'D5/4 | F#5/4 | E5/4 | D5/4', 48, 60)
    s.drums('dr', CONGA_LOW, 'X.....X.X.......', 96); s.drums('dr', CONGA, '....x.....x.X...', 84); s.drums('dr', BONGO_HI, '..X.x.x...X.x.xx', 74)
    s.drums('dr', TAMB, '....x.......x...', 48)
    s.render('desi-sitar')


def bhangra_party():
    s = Song(104, 16)
    s.inst('harm', 20, 72, 54, 40); s.inst('tumbi', 105, 120, 70); s.inst('dhol', 116, 78, 60, 30); s.inst('dr', None, 88); s.inst('bass', 38, 58)
    prog = 'G G C G G G D G C C G G C D G G'.split()
    for b, c in enumerate(prog):
        r = chord(c, 2)[0]
        for at in (0, 1.33, 2, 3.33): s.note('bass', r, b * 4 + at, .5, 84)
        for at in (.67, 1.67, 2.67, 3.67):
            for p in chord(c, 4): s.note('harm', p, b * 4 + at, .28, 62)
    q = 'G5/.67 G5/.33 B5/.67 A5/.33 G5/.67 E5/.33 D5 | E5/.67 G5/.33 A5/.67 B5/.33 G5/2 | '
    r = 'C6/.67 C6/.33 B5/.67 A5/.33 G5/.67 A5/.33 B5 | D6/.67 B5/.33 A5/.67 B5/.33 G5/2 | '
    s.tune('tumbi', q + r + q + 'A5/.67 A5/.33 B5/.67 C6/.33 D6/.67 C6/.33 A5 | B5/.67 A5/.33 G5/.67 A5/.33 G5/2', 0, 92)
    s.tune('harm', 'E5/2 G5/2 | E5/1 D5/1 C5/2 | D5/2 B5/2 | A5/1 G5/3', 32, 90)
    s.tune('tumbi', '-/3 G5/.67 G5/.33 | -/3 E5/.67 G5/.33 | -/3 D5/.67 G5/.33 | -/3 A5/.67 B5/.33', 32, 80)
    s.tune('tumbi', r + 'A5/.67 A5/.33 B5/.67 A5/.33 F#5/.67 A5/.33 D5 | G5/.67 B5/.33 D6/.67 B5/.33 G5/2', 48, 92)
    # Swinging chaal beat, 12 steps in a bar.
    s.drums('dhol', 43, 'X....xX.....', 104); s.drums('dr', CONGA_LOW, 'X....XX....x', 96); s.drums('dr', BONGO_HI, '..xX.x..xX.x', 92)
    s.drums('dr', CLAP, '...X.....X..', 72); s.drums('dr', TAMB, 'x.xx.xx.xx.x', 46)
    s.render('bhangra-party')


def steel_beach():
    s = Song(108, 16)
    s.inst('steel', 114, 96, 58, 55); s.inst('gtr', 24, 70, 84); s.inst('bass', 33, 92); s.inst('dr', None, 116); s.inst('mar', 12, 92, 40)
    prog = 'F C Bb C F Dm Bb C Bb F C F Bb F C F'.split()
    for b, c in enumerate(prog):
        r = chord(c, 2)
        for at, k in ((0, 0), (1.5, 0), (2, 2), (3, 1)): s.note('bass', r[k], b * 4 + at, .7, 86)
        for at in (.5, 1.5, 2.5, 3.5):
            for p in chord(c, 4): s.note('gtr', p, b * 4 + at, .3, 70)
        ch = chord(c, 4)
        for i, k in enumerate((0, 2, 1, 2, 0, 2, 1, 2)): s.note('mar', ch[k] + 12, b * 4 + i / 2, .3, 52)
    s.tune('steel', 'A5/1.5 C6/.5 A5 F5 | G5/1.5 A5/.5 G5/2 | F5/.5 G5/.5 A5/.5 Bb5/.5 D6 Bb5 | C6/1.5 Bb5/.5 G5/2 | '
           'A5/1.5 C6/.5 A5 F5 | D5/.5 F5/.5 A5 F5/2 | Bb5/.5 A5/.5 G5/.5 F5/.5 D5 F5 | G5/3 -', 0, 92)
    s.tune('steel', 'D6/1 Bb5/.5 D6/1.5 Bb5 | C6/1 A5/.5 C6/1.5 A5 | Bb5 G5/.5 Bb5/1.5 G5 | A5/.5 G5/.5 F5 A5/2 | '
           'D6/1 Bb5/.5 D6/1.5 Bb5 | C6/1 A5/.5 F5/1.5 A5 | G5/.5 A5/.5 Bb5/.5 G5/.5 E5 G5 | F5/3 -', 32, 92)
    s.drums('dr', KICK, 'X...X...', 80); s.drums('dr', STICK, '...x..x.', 74); s.drums('dr', SHAKER, 'XxxxXxxxXxxxXxxx', 56); s.drums('dr', CONGA, '......x.......xx', 72)
    s.render('steel-beach')


def soft_kalimba():
    s = Song(84, 16, room=.6)
    s.inst('kal', 108, 104, 56, 70); s.inst('pad', 89, 50, 64, 80); s.inst('bass', 32, 74); s.inst('bell', 11, 118, 80, 80); s.inst('dr', None, 90)
    prog = 'C Am F G C Em F G Am F C G F G C C'.split()
    for b, c in enumerate(prog):
        ch = chord(c, 4)
        for p in ch: s.note('pad', p, b * 4, 3.9, 60)
        s.note('bass', chord(c, 2)[0], b * 4, 3, 72)
        for i, k in enumerate((0, 2, 1, 2, 0, 2, 1, 2)): s.note('kal', ch[k], b * 4 + i / 2, .8, 58)
    s.tune('kal', 'G5 E5/.5 G5/.5 C6/2 | A5 G5/.5 E5/.5 C5/2 | F5 A5/.5 G5/.5 F5 C5 | D5/3 - | G5 E5/.5 G5/.5 C6/2 | B5 G5/.5 E5/.5 G5/2 | A5 C6/.5 A5/.5 G5 F5 | G5/3 -', 0, 92)
    s.tune('bell', 'E5/2 A5/2 | C6/2 A5/2 | G5/2 E5/2 | D5/4 | A5/2 F5/2 | G5/2 B5/2 | C6/4', 32, 76)
    s.tune('kal', '-/3 C6/.5 A5/.5 | -/3 F5/.5 A5/.5 | -/3 C6/.5 G5/.5 | -/3 B5/.5 D6/.5 | A5 C6/.5 A5/.5 F5/2 | B5 A5/.5 G5/.5 D5/2 | E5/.5 G5/.5 C6 G5/2 | E5/.5 D5/.5 C5/3', 32, 82)
    s.drums('dr', SHAKER, 'x.xXx.xX', 50)
    s.render('soft-kalimba')


def piano_story():
    s = Song(80, 16, room=.55)
    s.inst('pno', 0, 100, 60, 55); s.inst('str', 48, 58, 70, 75); s.inst('cello', 42, 60, 50, 70)
    prog = 'G D Em C G D C D Em C G D C D G G'.split()
    for b, c in enumerate(prog):
        lo, ch = chord(c, 2)[0], chord(c, 3)
        for i, p in enumerate((lo, ch[0], ch[2], ch[1] + 12, ch[2], ch[1] + 12, ch[0], ch[2])): s.note('pno', p, b * 4 + i / 2, .9, 56 if i else 66)
        if b >= 4:
            for p in chord(c, 4): s.note('str', p, b * 4, 3.95, 56)
        s.note('cello', ch[0], b * 4, 3.9, 56)
    s.tune('pno', 'B5/1.5 A5/.5 G5 D5 | F#5/1.5 E5/.5 D5/2 | G5/1.5 A5/.5 B5 G5 | E5/3 - | B5/1.5 A5/.5 G5 D5 | F#5/1.5 G5/.5 A5/2 | G5 E5 C5 E5 | D5/3 -', 0, 82)
    s.tune('pno', 'G5/.5 A5/.5 B5 E6 B5 | C6/1.5 B5/.5 G5/2 | B5/.5 A5/.5 G5 B5 D6 | A5/3 - | E5/.5 G5/.5 C6 E6 G5 | A5/1.5 F#5/.5 D5/2 | G5/.5 A5/.5 B5 A5 D5 | G5/4', 32, 88)
    s.render('piano-story')


def sneaky_steps():
    # Tiptoe tune for guessing videos: bassoon, plucked strings, finger-snap sticks.
    s = Song(104, 16, room=.3)
    s.inst('bsn', 70, 92, 54); s.inst('pizz', 45, 96, 74); s.inst('cl', 71, 70, 84); s.inst('cel', 8, 72, 40); s.inst('dr', None, 112)
    prog = 'Am Am E7 Am Dm Am E7 Am F C E7 Am Dm Am E7 Am'.split()
    for b, c in enumerate(prog):
        r, ch = chord(c, 3), chord(c, 4)
        for at, k in ((0, 0), (2, 2)): s.note('pizz', r[k] - 12, b * 4 + at, .4, 88)
        for at in (1, 3):
            for p in ch: s.note('pizz', p, b * 4 + at, .3, 64)
    q = 'A3/.5 -/.5 C4/.5 -/.5 E4/.5 -/.5 C4/.5 -/.5 | B3/.5 C4/.5 B3/.5 A3/.5 E3 - | G#3/.5 -/.5 B3/.5 -/.5 D4/.5 -/.5 B3/.5 -/.5 | C4/.5 B3/.5 C4/.5 D4/.5 A3 - | '
    e = 'D4/.5 -/.5 F4/.5 -/.5 A4/.5 -/.5 F4/.5 -/.5 | E4/.5 F4/.5 E4/.5 D4/.5 C4 - | B3/.5 D4/.5 C4/.5 B3/.5 G#3 B3 | A3/1 -/3 | '
    s.tune('bsn', q + e, 0, 92, .7)
    s.tune('cl', 'A5/.5 G5/.5 F5 A5 F5 | G5/.5 F5/.5 E5 G5/2 | G#5/.5 A5/.5 B5 G#5 E5 | A5/.5 B5/.5 C6 A5/2', 32, 80, .75)
    s.tune('bsn', e, 48, 92, .7); s.tune('cel', e, 48, 78, .7, 24)
    s.tune('cel', '-/3 E6/.5 A6/.5 | -/4 | -/3 G#6/.5 E6/.5 | -/4', 0, 66)
    s.drums('dr', STICK, '..X...X.', 72); s.drums('dr', HAT, 'x.xxx.xx', 44); s.drums('dr', KICK, 'x...x...', 58)
    s.render('sneaky-steps')


def fast_fun():
    # Quick and bright, for speed drawing.
    s = Song(138, 24)
    s.inst('lead', 80, 36, 70, 45); s.inst('pno', 0, 84, 52); s.inst('bass', 33, 82); s.inst('dr', None, 92); s.inst('mar', 13, 125, 72)
    prog = 'C C F G C Am F G Am F C G Am F G G C C F G C Am G C'.split()
    for b, c in enumerate(prog):
        r, ch = chord(c, 2), chord(c, 4)
        for i, k in enumerate((0, 0, 2, 0, 0, 0, 2, 1)): s.note('bass', r[k], b * 4 + i / 2, .42, 84 if i % 2 == 0 else 70)
        for at in (0, 1.5, 3):
            for p in ch: s.note('pno', p, b * 4 + at, .45, 74)
    a = 'G5/.5 E5/.5 G5/.5 C6/1.5 G5 | E5/.5 G5/.5 E5/.5 D5/.5 C5/2 | A5/.5 F5/.5 A5/.5 C6/1.5 A5 | B5/.5 A5/.5 G5/.5 A5/.5 B5/2 | '
    s.tune('mar', a + 'G5/.5 E5/.5 G5/.5 C6/1.5 G5 | E5/.5 G5/.5 A5/.5 B5/.5 C6/2 | A5/.5 C6/.5 A5/.5 F5/.5 A5 C6 | B5/.5 D6/.5 B5/.5 G5/.5 G5/2', 0, 94)
    s.tune('lead', 'C6/1.5 B5/.5 A5/2 | A5/1.5 G5/.5 F5/2 | E5/.5 F5/.5 G5 C6 G5 | B5/3 - | C6/1.5 B5/.5 A5/2 | A5/1.5 C6/.5 F5/2 | G5/.5 A5/.5 B5/.5 C6/.5 D6 B5 | G5/3 -', 32, 80)
    s.tune('mar', a + 'G5/.5 E5/.5 G5/.5 C6/1.5 G5 | E5/.5 G5/.5 A5/.5 B5/.5 C6/2 | B5/.5 A5/.5 G5/.5 F5/.5 D5 B5 | C6/3 -', 64, 94)
    s.drums('dr', KICK, 'X...X...', 92); s.drums('dr', SNARE, '..X...X.', 74); s.drums('dr', HAT, 'xXxXxXxX', 58); s.drums('dr', CLAP, '..X...X.', 60, range(16, 24))
    s.render('fast-fun')


ALL = [happy_ukulele, desi_sitar, bhangra_party, steel_beach, soft_kalimba, piano_story, sneaky_steps, fast_fun]
if __name__ == '__main__':
    for fn in ALL:
        if len(sys.argv) < 2 or fn.__name__ in sys.argv[1:]: fn()
