/** "This picture": its word, what is said, and its colours. */
import { useEffect, useState } from 'react';
import type { LetterVideo, LineKey, VideoItem } from '@/engine/letters/types';
import { colourOf, LINE_KEYS, newItem, pictureOf, withColour, withWord } from '@/engine/letters/video';
import { lettersStore } from '@/stores/lettersStore';
import { ColorField } from '../common/Fields';
import { FinishedPicture } from './FinishedPicture';
import { LineEditor, type LineTools } from './LineEditor';

const LABELS: Record<LineKey, string> = {
  write: 'While the pencil draws',
  talk: 'The picture says',
  end: 'At the end',
  recap: 'On the last page',
};

const change = (what: string, key: string, fn: (i: VideoItem) => VideoItem) =>
  lettersStore.getState().change(`${what} ${key}`, (v) => ({ ...v, items: v.items.map((i) => (i.key === key ? fn(i) : i)) }));

/** The new word goes into the lines too, so it is set when it is fully typed. */
function WordField({ item }: { item: VideoItem }) {
  const [word, setWord] = useState(item.word);
  useEffect(() => setWord(item.word), [item.word]);
  const done = () => word !== item.word && change('word', item.key, (i) => withWord(i, word));
  return (
    <label className="field">
      <span className="field-label">Word</span>
      <input type="text" data-testid="letters-word" value={word} maxLength={40} onChange={(e) => setWord(e.target.value)} onBlur={done} onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()} />
    </label>
  );
}

export function PictureTab({ video, item, tools }: { video: LetterVideo; item: VideoItem; tools: LineTools }) {
  const pic = pictureOf(item.picture);
  const [picked, setPicked] = useState<number | null>(null);
  const [same, setSame] = useState(true);
  useEffect(() => setPicked(null), [item.key]);
  const part = picked !== null && pic.parts[picked]?.fill ? picked : null;
  /** Every colour of the picture once, with the first part that has it. */
  const palette = new Map<string, number>();
  pic.parts.forEach((p, i) => {
    const c = p.fill && colourOf(item, i)!;
    if (c && !palette.has(c)) palette.set(c, i);
  });
  return (
    <>
      <WordField item={item} />
      <p className="small muted">A new word also goes into the lines below. Then tap "Make voices".</p>
      {LINE_KEYS.map((k) => (
        <LineEditor key={`${item.key}-${k}`} video={video} line={{ item, line: k }} label={LABELS[k]} tools={tools} />
      ))}
      {palette.size > 0 && (
        <>
          <h4>Colours</h4>
          <p className="small muted">Tap a part of the picture, then pick its colour.</p>
          <FinishedPicture item={item} width={240} onPart={setPicked} />
          <div className="lv-palette">
            {[...palette].map(([c, i]) => (
              <button key={i} type="button" className={part !== null && colourOf(item, part) === c ? 'active' : ''} style={{ background: c }} title={c} aria-label={`Colour ${c}`} onClick={() => setPicked(i)} />
            ))}
          </div>
          {part !== null && (
            <>
              <ColorField label="New colour" value={colourOf(item, part)!} onChange={(c) => change(`colour ${part}`, item.key, (i) => withColour(i, part, c, same))} />
              <label className="check">
                <input type="checkbox" checked={same} onChange={(e) => setSame(e.target.checked)} /> Also the other parts with this colour
              </label>
            </>
          )}
        </>
      )}
      <button type="button" className="btn small" data-testid="letters-reset-picture" onClick={() => change('reset', item.key, (i) => ({ ...newItem(i.picture), key: i.key, on: i.on }))}>
        Back to the ready picture
      </button>
    </>
  );
}
