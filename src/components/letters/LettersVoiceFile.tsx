/** One voice file for the whole letter video: the same panel as in Story, but the lines are known already. */
import { useMemo } from 'react';
import type { Film } from '@/engine/letters/film';
import type { LetterVideo, SetId } from '@/engine/letters/types';
import { fullPieces, lineAt, linesToSay, withFullVoice, withoutFullVoice } from '@/engine/letters/video';
import { cutPieces } from '@/services/story/voiceFile';
import { lettersStore } from '@/stores/lettersStore';
import type { useListen } from '../dialogs/StoryDialog';
import { newKeptVoice, VoiceFilePanel, type KeptVoice } from '../dialogs/VoiceFilePanel';

const kept: Partial<Record<SetId, KeptVoice>> = {};

export function LettersVoiceFile({ video, film, listen }: { video: LetterVideo; film: Film; listen: ReturnType<typeof useListen> }) {
  const refs = useMemo(() => linesToSay(video, [...film.said].sort((a, b) => a.t - b.t).map((s) => s.ref)), [video, film]);
  const places = useMemo(() => refs.map(() => ({ phase: 'draw' as const })), [refs]);
  const texts = refs.map((r) => lineAt(video, r)!.text.replace(/\s+/g, ' ').trim());
  const { change } = lettersStore.getState();
  return (
    <VoiceFilePanel
      kept={(kept[video.set] ??= newKeptVoice())}
      list={texts.join('\n\n')}
      lines={texts.join('\n')}
      words={{ one: 'place', many: 'lines', copy: 'Copy all lines', copied: 'All lines copied. Make one sound file from them.' }}
      help={
        <>
          1. Copy all lines. 2. Make one sound file outside the app (your own recording, or for example ElevenLabs), with a pause of about 1 second after each line. 3. Give the file here. <b>No times needed</b>: the app finds where each line starts by itself. Did you say other words? Change them in the box below, one line for each. 4. Fix the voice in the editor if you want (cut a mistake, or drag a line's start). 5. Tap "Put voice on lines".
        </>
      }
      places={places}
      pieces={fullPieces(video)}
      on={video.fullVoice}
      onSwitch={(on) => change(`full voice ${on}`, (v) => ({ ...v, fullVoice: on }))}
      onPut={async (voice, missed) => {
        const { pieces, unused } = await cutPieces(voice, places);
        change('voice file', (v) =>
          withFullVoice(
            v,
            pieces.map(({ step, text, src, length, env }) => ({ ref: refs[step], text, clip: { src, length, env } })),
          ),
        );
        return { placed: pieces.length, unused: unused + missed };
      }}
      onClear={() => change('no voice file', withoutFullVoice)}
      listen={listen}
      volume={video.voiceVolume}
      note="The music gets quieter while the voice talks. Each picture waits for its line."
    />
  );
}
