/**
 * Ready-made sound files that come with the app (free, offline after the first visit):
 * background music and fun sounds played on real instruments, and short voice clips
 * in English and Hindi. Made once with the free tools of Lemo-Opuscar (MIT code):
 * the instrument recordings are VSCO 2 CE and VCSL (CC0, free for any use, no credit needed),
 * the music box is made by maths, and the voices are Kokoro (Apache 2.0).
 * The second set of tunes (scripts/sounds/more_music.py) is our own melodies, played with the
 * FluidR3 instruments (MIT). Music lengths are the exact loop lengths, so a tune repeats without a gap.
 * See scripts/sounds/ for how they were made.
 */
import type { AudioKind } from '@/types/document';

export interface SoundFile {
  /** Path inside the app (saved in the project as is). */
  src: string;
  name: string;
  kind: AudioKind;
  /** Voice clips: the language they speak. */
  lang?: 'en' | 'hi';
  /** Seconds. */
  length: number;
  /** Music: what it feels like, in a word or two. */
  mood?: string;
}

export const SOUND_FILES: SoundFile[] = [
  { src: 'sounds/music/happy-ukulele.mp3', name: 'Happy ukulele', kind: 'music', length: 33.103, mood: 'Happy' },
  { src: 'sounds/music/desi-sitar.mp3', name: 'Desi sitar', kind: 'music', length: 38.4, mood: 'Indian' },
  { src: 'sounds/music/bhangra-party.mp3', name: 'Bhangra party', kind: 'music', length: 36.923, mood: 'Indian, dance' },
  { src: 'sounds/music/steel-beach.mp3', name: 'Beach drums', kind: 'music', length: 35.556, mood: 'Sunny' },
  { src: 'sounds/music/fast-fun.mp3', name: 'Fast and fun', kind: 'music', length: 41.739, mood: 'Speed drawing' },
  { src: 'sounds/music/sneaky-steps.mp3', name: 'Sneaky steps', kind: 'music', length: 36.923, mood: 'Guessing' },
  { src: 'sounds/music/soft-kalimba.mp3', name: 'Soft kalimba', kind: 'music', length: 45.714, mood: 'Calm' },
  { src: 'sounds/music/piano-story.mp3', name: 'Piano story', kind: 'music', length: 48.0, mood: 'Story' },
  { src: 'sounds/music/playful-pizzicato.mp3', name: "Playful strings", kind: 'music', length: 17.143, mood: 'Playful' },
  { src: 'sounds/music/sunny-marimba.mp3', name: "Sunny marimba", kind: 'music', length: 18.462, mood: 'Happy' },
  { src: 'sounds/music/cartoon-march.mp3', name: "Cartoon march", kind: 'music', length: 16.0, mood: 'Funny' },
  { src: 'sounds/music/calm-harp.mp3', name: "Calm harp and flute", kind: 'music', length: 25.263, mood: 'Calm' },
  { src: 'sounds/music/sleepy-music-box.mp3', name: "Sleepy music box", kind: 'music', length: 21.818, mood: 'Bedtime' },
  { src: 'sounds/fx/magic.mp3', name: "Magic harp", kind: 'effect', length: 2.52 },
  { src: 'sounds/fx/win.mp3', name: "You win!", kind: 'effect', length: 2.11 },
  { src: 'sounds/fx/xylo-up.mp3', name: "Xylophone up", kind: 'effect', length: 1.58 },
  { src: 'sounds/fx/xylo-down.mp3', name: "Xylophone down", kind: 'effect', length: 1.56 },
  { src: 'sounds/fx/bounce.mp3', name: "Bounce", kind: 'effect', length: 1.61 },
  { src: 'sounds/fx/drum-roll.mp3', name: "Drum roll + crash", kind: 'effect', length: 4.03 },
  { src: 'sounds/fx/wah-wah.mp3', name: "Wah wah (oops)", kind: 'effect', length: 3.34 },
  { src: 'sounds/fx/ta-dum.mp3', name: "Ta-dum drums", kind: 'effect', length: 1.06 },
  { src: 'sounds/fx/claps.mp3', name: "Real claps", kind: 'effect', length: 2.33 },
  { src: 'sounds/fx/triangle.mp3', name: "Triangle ding", kind: 'effect', length: 1.3 },
  { src: 'sounds/fx/chimes.mp3', name: "Bell chimes", kind: 'effect', length: 3.02 },
  { src: 'sounds/fx/music-box.mp3', name: "Music box", kind: 'effect', length: 2.47 },
  { src: 'sounds/fx/tick-tock.mp3', name: "Tick tock", kind: 'effect', length: 2.11 },
  { src: 'sounds/fx/shaker.mp3', name: "Shaker", kind: 'effect', length: 1.22 },
  { src: 'sounds/fx/boom.mp3', name: "Big boom", kind: 'effect', length: 3.02 },
  { src: 'sounds/voice/en/hello.mp3', name: "Hello friends!", kind: 'voice', lang: 'en', length: 1.08 },
  { src: 'sounds/voice/en/lets-draw.mp3', name: "Let's draw!", kind: 'voice', lang: 'en', length: 0.89 },
  { src: 'sounds/voice/en/lets-colour.mp3', name: "Let's colour!", kind: 'voice', lang: 'en', length: 0.91 },
  { src: 'sounds/voice/en/wow.mp3', name: "Wow!", kind: 'voice', lang: 'en', length: 0.62 },
  { src: 'sounds/voice/en/great-job.mp3', name: "Great job!", kind: 'voice', lang: 'en', length: 0.91 },
  { src: 'sounds/voice/en/well-done.mp3', name: "Well done!", kind: 'voice', lang: 'en', length: 0.79 },
  { src: 'sounds/voice/en/yay.mp3', name: "Yay!", kind: 'voice', lang: 'en', length: 0.6 },
  { src: 'sounds/voice/en/super.mp3', name: "Super!", kind: 'voice', lang: 'en', length: 0.72 },
  { src: 'sounds/voice/en/so-pretty.mp3', name: "So pretty!", kind: 'voice', lang: 'en', length: 0.84 },
  { src: 'sounds/voice/en/look.mp3', name: "Look at that!", kind: 'voice', lang: 'en', length: 0.94 },
  { src: 'sounds/voice/en/what-colour.mp3', name: "What colour is this?", kind: 'voice', lang: 'en', length: 1.27 },
  { src: 'sounds/voice/en/guess.mp3', name: "Can you guess?", kind: 'voice', lang: 'en', length: 0.91 },
  { src: 'sounds/voice/en/oops.mp3', name: "Oops!", kind: 'voice', lang: 'en', length: 0.67 },
  { src: 'sounds/voice/en/try-again.mp3', name: "Try again!", kind: 'voice', lang: 'en', length: 0.91 },
  { src: 'sounds/voice/en/you-did-it.mp3', name: "You did it!", kind: 'voice', lang: 'en', length: 0.86 },
  { src: 'sounds/voice/en/bye.mp3', name: "Bye bye! See you next time!", kind: 'voice', lang: 'en', length: 1.66 },
  { src: 'sounds/voice/hi/hello.mp3', name: "नमस्ते दोस्तों!", kind: 'voice', lang: 'hi', length: 1.56 },
  { src: 'sounds/voice/hi/lets-draw.mp3', name: "चलो ड्रॉ करें!", kind: 'voice', lang: 'hi', length: 1.37 },
  { src: 'sounds/voice/hi/lets-colour.mp3', name: "चलो रंग भरें!", kind: 'voice', lang: 'hi', length: 1.44 },
  { src: 'sounds/voice/hi/wow.mp3', name: "वाह!", kind: 'voice', lang: 'hi', length: 0.84 },
  { src: 'sounds/voice/hi/great-job.mp3', name: "बहुत बढ़िया!", kind: 'voice', lang: 'hi', length: 1.37 },
  { src: 'sounds/voice/hi/well-done.mp3', name: "शाबाश!", kind: 'voice', lang: 'hi', length: 1.03 },
  { src: 'sounds/voice/hi/yay.mp3', name: "हुर्रे!", kind: 'voice', lang: 'hi', length: 0.89 },
  { src: 'sounds/voice/hi/super.mp3', name: "सुपर!", kind: 'voice', lang: 'hi', length: 0.89 },
  { src: 'sounds/voice/hi/so-pretty.mp3', name: "कितना सुंदर!", kind: 'voice', lang: 'hi', length: 1.34 },
  { src: 'sounds/voice/hi/look.mp3', name: "देखो!", kind: 'voice', lang: 'hi', length: 0.96 },
  { src: 'sounds/voice/hi/what-colour.mp3', name: "यह कौन सा रंग है?", kind: 'voice', lang: 'hi', length: 1.7 },
  { src: 'sounds/voice/hi/guess.mp3', name: "बताओ, क्या है?", kind: 'voice', lang: 'hi', length: 1.22 },
  { src: 'sounds/voice/hi/oops.mp3', name: "अरे!", kind: 'voice', lang: 'hi', length: 0.82 },
  { src: 'sounds/voice/hi/try-again.mp3', name: "फिर से कोशिश करो!", kind: 'voice', lang: 'hi', length: 1.68 },
  { src: 'sounds/voice/hi/you-did-it.mp3', name: "तुमने कर दिखाया!", kind: 'voice', lang: 'hi', length: 1.49 },
  { src: 'sounds/voice/hi/bye.mp3', name: "बाय बाय! फिर मिलेंगे!", kind: 'voice', lang: 'hi', length: 1.68 },
];

export const soundFile = (src: string) => SOUND_FILES.find((s) => s.src === src);
