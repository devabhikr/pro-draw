/** Pick a ready-made video (template) or only the kind of video (style). Used when starting a new video, and from the timeline. */
import { useMemo } from 'react';
import type { VideoStyle } from '@/types/document';
import { useDocument } from '@/stores/hooks';
import { VIDEO_STYLES, styleOf } from '@/engine/theme/style';
export { lastStyle } from '@/engine/theme/style';
import { Dialog, closeDialog } from './Dialogs';
import { play } from '@/engine/animation/playback';
import { DEFAULT_THEME } from '@/engine/theme/theme';
import { templateOf, VIDEO_TEMPLATES, type TemplateId } from '@/engine/theme/templates';
import { PictureName } from './ThemeDialog';
import { themeThumb } from './themeThumb';
import * as cmd from '@/app/commands';

export function TemplatePicker({ value, onPick }: { value: TemplateId | null; onPick: (id: TemplateId) => void }) {
  const thumbs = useMemo(() => VIDEO_TEMPLATES.map((t) => themeThumb({ ...DEFAULT_THEME, ...t.theme }, { box: true })), []);
  return (
    <div className="template-picker" role="radiogroup" aria-label="Ready-made videos">
      {VIDEO_TEMPLATES.map((t, i) => (
        <button key={t.id} type="button" role="radio" aria-checked={value === t.id} className={`theme-card template-card ${value === t.id ? 'active' : ''}`} data-testid={`template-${t.id}`} onClick={() => onPick(t.id)}>
          <span className="theme-thumb" dangerouslySetInnerHTML={{ __html: thumbs[i] }} />
          <b>
            <span aria-hidden>{t.icon}</span> {t.name}
          </b>
          <span className="template-text">{t.text}</span>
        </button>
      ))}
    </div>
  );
}

export function StylePicker({ value, onPick }: { value: VideoStyle | null; onPick: (s: VideoStyle) => void }) {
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
  const template = useDocument((s) => templateOf(s.doc));
  const painter = useDocument((s) => !!s.doc.painter);
  const theme = useDocument((s) => s.doc.theme);
  const name = useDocument((s) => s.doc.name);
  return (
    <Dialog
      title="Video templates"
      wide
      footer={
        <>
          <button
            type="button"
            className="btn"
            data-testid="style-play"
            onClick={() => {
              closeDialog();
              play();
            }}
          >
            Close and play
          </button>
          <button type="button" className="btn primary" onClick={closeDialog}>
            Done
          </button>
        </>
      }
    >
      <p className="note">Tap one. The board, colour box, game and effects are set for you, and your picture stays the same. Undo brings the old look back.</p>
      {(theme?.traceName || theme?.guessPicture) && (
        <div className="theme-row template-name">
          <span className="small">Name of your picture</span>
          <PictureName testid="template-picture-name" value={theme.pictureName ?? ''} placeholder={/^untitled/i.test(name) ? 'for example: house' : name} />
        </div>
      )}
      <TemplatePicker value={painter ? null : template} onPick={cmd.setVideoTemplate} />
      <h3 className="new-step">Or change only the style</h3>
      <button type="button" style={{ width: '100%', marginBottom: 8 }} className={`style-card ${painter ? 'active' : ''}`} data-testid="open-painter" onClick={() => cmd.openDialog('painter')}>
        <span className="style-icon" aria-hidden>
          🖌️
        </span>
        <span className="style-text">
          <b>Paint like a painter{painter ? ' (on)' : ''}</b>
          <span>No lines first. A brush paints the whole picture with colour, big parts first. Good for faces too.</span>
        </span>
      </button>
      <StylePicker value={painter || template ? null : style} onPick={cmd.setVideoStyle} />
    </Dialog>
  );
}
