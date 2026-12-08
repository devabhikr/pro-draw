/** Pick the kind of video: a card for each style. Used when starting a new video, and from the timeline. */
import type { VideoStyle } from '@/types/document';
import { useDocument } from '@/stores/hooks';
import { VIDEO_STYLES, styleOf } from '@/engine/theme/style';
export { lastStyle } from '@/engine/theme/style';
import { Dialog, closeDialog } from './Dialogs';
import * as cmd from '@/app/commands';

export function StylePicker({ value, onPick }: { value: VideoStyle; onPick: (s: VideoStyle) => void }) {
  return (
    <div className="style-picker" role="radiogroup" aria-label="Video style">
      {VIDEO_STYLES.map((s, i) => (
        <button key={s.id} type="button" role="radio" aria-checked={value === s.id} className={`style-card ${value === s.id ? 'active' : ''}`} data-testid={`style-${s.id}`} onClick={() => onPick(s.id)}>
          <span className="style-icon" aria-hidden>
            {s.icon}
          </span>
          <span className="style-text">
            <b>
              {i + 1}. {s.name}
            </b>
            <span>{s.text}</span>
          </span>
        </button>
      ))}
    </div>
  );
}

export function StyleDialog() {
  const style = useDocument((s) => styleOf(s.doc));
  return (
    <Dialog
      title="Video style"
      footer={
        <button type="button" className="btn primary" onClick={closeDialog}>
          Done
        </button>
      }
    >
      <p className="note">The same traced picture works for every style. Pick one and press Play to see it.</p>
      <StylePicker value={style} onPick={(s) => cmd.setVideoStyle(s)} />
    </Dialog>
  );
}
