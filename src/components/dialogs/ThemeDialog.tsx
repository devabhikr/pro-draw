/**
 * Video theme panel: pick what the picture is drawn on, a frame, the colour box
 * (and where it sits) and what colours the shapes in. Each choice shows a small
 * picture of how it looks; the canvas and the exported video change with it.
 */
import { useEffect, useState, type ReactNode } from 'react';
import type { OwnHand, RealHand, ThemeLogo, VideoTheme } from '@/types/document';
import { DEFAULT_REAL_HAND, REAL_PENS, realHandMarkup, SKINS, colourPenOf, type RealPen } from '@/engine/theme/realHand';
import { loadPenPicture, loadTopper, tapPenTip } from '@/services/realHand';
import { OWN_HAND_SPEEDS } from '@/engine/theme/ownHand';
import { loadOwnHand, setOwnHandTip } from '@/services/ownHand';
import { useDocument } from '@/stores/hooks';
import { colourBoxFor, NEON_LINES, themeBackMarkup, themeFrontMarkup, themeOf } from '@/engine/theme/theme';
import { brushMarkup, hasDrawAnim } from '@/engine/animation/drawAnim';
import { play } from '@/engine/animation/playback';
import * as cmd from '@/app/commands';
import { closeDialog, Dialog } from './Dialogs';
import { uiStore } from '@/stores/uiStore';

const TW = 320;
const TH = 180;
const SAMPLE = ['#ff595e', '#ffca3a', '#8ac926', '#1982c4'];

const BOARDS: [VideoTheme['board'], string][] = [
  ['none', 'Plain page'],
  ['paper', 'Paper'],
  ['notebook', 'Notebook'],
  ['chalkboard', 'Chalkboard'],
  ['easel', 'Easel'],
];
const FRAMES: [VideoTheme['frame'], string][] = [
  ['none', 'No frame'],
  ['wood', 'Wood'],
  ['crayon', 'Crayon colours'],
  ['stars', 'Stars'],
];
const BOXES: [VideoTheme['colourBox'], string][] = [
  ['dishes', 'Paint dishes'],
  ['palette', 'Paint palette'],
  ['crayons', 'Crayon box'],
  ['pencils', 'Pencil box'],
  ['markers', 'Marker row'],
];
const PLACES: [VideoTheme['boxPlace'], string][] = [
  ['bottom', 'Bottom'],
  ['left', 'Left'],
  ['right', 'Right'],
  ['top', 'Top'],
];
const TOOLS: [VideoTheme['brush'], string][] = [
  ['brush', 'Paint brush'],
  ['crayon', 'Crayon'],
  ['pencil', 'Colour pencil'],
  ['marker', 'Marker'],
  ['circle', 'Round brush tip (no hand)'],
];
const LOOKS: [NonNullable<VideoTheme['colourLook']>, string][] = [
  ['flat', 'Flat (as now)'],
  ['crayon', 'Real crayon'],
  ['marker', 'Real marker'],
];
const WAITS: [string, string][] = [
  ['2', '2 s'],
  ['3', '3 s'],
  ['5', '5 s'],
  ['8', '8 s'],
];

/** A small picture of a theme: board, a sample drawing, the colour box and the frame. */
function themeThumb(theme: VideoTheme, opts: { box?: boolean; tool?: VideoTheme['brush'] } = {}): string {
  const mini = { theme, canvas: { width: TW, height: TH, background: '#ffffff', transparent: false } };
  const chalk = theme.board === 'chalkboard';
  const ink = chalk ? '#f2f0e6' : '#1d1d24';
  const sample = `<circle cx="${TW / 2}" cy="${TH * 0.42}" r="${TH * 0.2}" fill="#ffca3a" stroke="${ink}" stroke-width="3"/><path d="M${TW / 2 - 14} ${TH * 0.38}h1M${TW / 2 + 14} ${TH * 0.38}h1" stroke="${ink}" stroke-width="7" stroke-linecap="round"/><path d="M${TW / 2 - 16} ${TH * 0.47} Q${TW / 2} ${TH * 0.57} ${TW / 2 + 16} ${TH * 0.47}" fill="none" stroke="${ink}" stroke-width="3" stroke-linecap="round"/>`;
  const box = opts.box ? colourBoxFor(mini, SAMPLE).markup(SAMPLE[1]) : '';
  const tool = opts.tool ? brushMarkup({ hand: false }, { x: TW * 0.56, y: TH * 0.52 }, 110, '#ff595e', undefined, opts.tool) : '';
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${TW} ${TH}"><rect width="${TW}" height="${TH}" fill="${theme.board === 'none' ? '#ffffff' : 'none'}"/>${themeBackMarkup(mini)}${sample}${themeFrontMarkup(mini)}${box}${tool}</svg>`;
}

function Choice<T extends string>({ items, value, onPick, thumb, testid }: { items: [T, string][]; value: T; onPick: (v: T) => void; thumb?: (v: T) => string; testid: string }) {
  return (
    <div className={`theme-choices ${thumb ? '' : 'text'}`} data-testid={testid}>
      {items.map(([v, label]) => (
        <button key={v} type="button" className={`theme-card ${v === value ? 'active' : ''}`} aria-pressed={v === value} onClick={() => onPick(v)} data-value={v}>
          {thumb && <span className="theme-thumb" dangerouslySetInnerHTML={{ __html: thumb(v) }} />}
          <span className="theme-label">{label}</span>
        </button>
      ))}
    </div>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <>
      <h3 className="audio-h">{title}</h3>
      {children}
    </>
  );
}

/** The end text: saved when you leave the box or press Enter (one undo step). */
function FinishText({ value }: { value: string }) {
  const [text, setText] = useState(value);
  useEffect(() => setText(value), [value]);
  const save = () => text !== value && cmd.setTheme({ finishText: text.slice(0, 40) });
  return (
    <input
      type="text"
      className="theme-text"
      data-testid="fun-text"
      value={text}
      maxLength={40}
      placeholder="Well done!"
      onChange={(e) => setText(e.target.value)}
      onBlur={save}
      onKeyDown={(e) => e.key === 'Enter' && save()}
    />
  );
}

const CORNERS: [ThemeLogo['corner'], string][] = [
  ['tl', 'Top left'],
  ['tr', 'Top right'],
  ['bl', 'Bottom left'],
  ['br', 'Bottom right'],
];

/** Makes the picked picture small (at most 256 px) and keeps it as a PNG data URL. */
async function smallPicture(file: File): Promise<string> {
  const bmp = await createImageBitmap(file);
  const k = Math.min(1, 256 / Math.max(bmp.width, bmp.height));
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(bmp.width * k));
  c.height = Math.max(1, Math.round(bmp.height * k));
  c.getContext('2d')!.drawImage(bmp, 0, 0, c.width, c.height);
  bmp.close();
  return c.toDataURL('image/png');
}

const COLOUR_PENS: [NonNullable<RealHand['colourPen']>, string][] = [['auto', 'Same as "Colour with"'], ...REAL_PENS];

/** A small picture of the real hand holding a pen. */
function realHandThumb(h: RealHand, pen: RealPen, colour: string): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${TW} ${TH}"><rect width="${TW}" height="${TH}" fill="#fbf7ee"/>${realHandMarkup({ ...h, size: 1 }, { x: TW * 0.3, y: TH * 0.8 }, 58, pen, colour, 0)}</svg>`;
}

/** The real hand made in code: skin, which pens, size, and your own pictures on or as the pen. */
function RealHandPicker({ hand, theme, ownOn }: { hand: RealHand | undefined; theme: VideoTheme; ownOn: boolean }) {
  const h = hand ?? { ...DEFAULT_REAL_HAND, on: false };
  const set = (patch: Partial<RealHand>) => cmd.setTheme({ realHand: { ...h, ...patch } });
  const pickTopper = async (files: FileList | null) => {
    if (files?.[0]) set(await loadTopper(files[0]).catch(() => ({})));
  };
  const pickPen = async (files: FileList | null) => {
    if (files?.[0]) set({ penPicture: await loadPenPicture(files[0]).catch(() => undefined) });
  };
  const tapTip = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!h.penPicture) return;
    const r = e.currentTarget.getBoundingClientRect();
    set({ penPicture: tapPenTip(h.penPicture, { x: (e.clientX - r.left) / r.width, y: (e.clientY - r.top) / r.height }) });
  };
  const pp = h.penPicture;
  return (
    <div className="real-hand" data-testid="real-hand">
      <label className="check" data-testid="real-hand-on">
        <input type="checkbox" checked={h.on} onChange={(e) => set({ on: e.target.checked })} /> Real hand: a hand made in code holds the pen, and the pen has the colour being used
      </label>
      {h.on && ownOn && <p className="muted small">Your own hand pictures are on, so they are used. Switch them off to see the real hand.</p>}
      {h.on && (
        <>
          <div className="theme-row">
            <span className="muted small">Skin</span>
            <div className="theme-choices text" data-testid="real-hand-skin">
              {SKINS.map(([c, label]) => (
                <button key={c} type="button" className={`theme-card ${c === h.skin ? 'active' : ''}`} aria-pressed={c === h.skin} title={label} data-value={c} onClick={() => set({ skin: c })}>
                  <span className="skin-dot" style={{ background: c }} />
                  <span className="theme-label">{label}</span>
                </button>
              ))}
            </div>
          </div>
          <h4 className="muted small">Pen for the lines</h4>
          <Choice testid="real-hand-line-pen" items={REAL_PENS} value={h.linePen} onPick={(linePen) => set({ linePen })} thumb={(pen) => realHandThumb(h, pen, '#1d1d24')} />
          <h4 className="muted small">Pen for colouring</h4>
          <Choice testid="real-hand-colour-pen" items={COLOUR_PENS} value={h.colourPen ?? 'auto'} onPick={(colourPen) => set({ colourPen })} thumb={(pen) => realHandThumb(h, pen === 'auto' ? colourPenOf({ theme }, { ...h, colourPen: 'auto' }) : pen, '#ff595e')} />
          <div className="theme-row">
            <span className="muted small">Hand size</span>
            <input type="range" min={50} max={200} value={Math.round((h.size || 1) * 100)} data-testid="real-hand-size" onChange={(e) => set({ size: Number(e.target.value) / 100 })} />
          </div>
          <h4 className="muted small">Your picture on top of the pen</h4>
          <div className="theme-row">
            <label className="btn small">
              {h.topper ? 'Change picture' : 'Pick a PNG (a star, an animal face…)'}
              <input type="file" accept="image/png,image/webp,image/svg+xml,image/gif,image/jpeg" hidden data-testid="real-hand-topper" onChange={(e) => void pickTopper(e.target.files)} />
            </label>
            {h.topper && (
              <>
                <img src={h.topper} alt="topper" className="real-hand-topper" />
                <button className="btn small" data-testid="real-hand-topper-remove" onClick={() => set({ topper: undefined, topperAspect: undefined })}>
                  Remove
                </button>
              </>
            )}
          </div>
          {h.topper && (
            <div className="theme-row">
              <span className="muted small">Picture size</span>
              <input type="range" min={40} max={250} value={Math.round((h.topperSize ?? 1) * 100)} data-testid="real-hand-topper-size" onChange={(e) => set({ topperSize: Number(e.target.value) / 100 })} />
            </div>
          )}
          <h4 className="muted small">Or your own picture as the whole pen</h4>
          <div className="theme-row">
            <label className="btn small">
              {pp ? 'Change pen picture' : 'Pick a pen picture (PNG)'}
              <input type="file" accept="image/png,image/webp,image/svg+xml,image/jpeg" hidden data-testid="real-hand-pen-picture" onChange={(e) => void pickPen(e.target.files)} />
            </label>
            {pp && (
              <button className="btn small" data-testid="real-hand-pen-remove" onClick={() => set({ penPicture: undefined })}>
                Remove
              </button>
            )}
          </div>
          {pp && (
            <>
              <p className="muted small">The red dot is the pen tip. Wrong end? Tap the other end.</p>
              <div className="own-hand-frame" onClick={tapTip} data-testid="real-hand-pen-frame" style={{ cursor: 'crosshair', aspectRatio: String(pp.width / pp.height) }}>
                <img src={pp.src} alt="pen" draggable={false} />
                <span className="own-hand-tip" style={{ left: `${pp.tip.x * 100}%`, top: `${pp.tip.y * 100}%` }} />
              </div>
            </>
          )}
        </>
      )}
    </div>
  );
}

/** Your own hand: pick pictures or a GIF, tap the pen tip, set size and shake speed. */
function OwnHandPicker({ hand }: { hand: OwnHand | undefined }) {
  const [busy, setBusy] = useState(false);
  const pick = async (files: FileList | null) => {
    if (!files?.length) return;
    setBusy(true);
    try {
      cmd.setTheme({ ownHand: await loadOwnHand([...files], hand) });
    } catch {
      /* not a picture */
    }
    setBusy(false);
  };
  const tapTip = async (e: React.MouseEvent<HTMLDivElement>) => {
    if (!hand) return;
    const r = e.currentTarget.getBoundingClientRect();
    const tip = { x: Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)), y: Math.min(1, Math.max(0, (e.clientY - r.top) / r.height)) };
    cmd.setTheme({ ownHand: await setOwnHandTip(hand, tip) });
  };
  return (
    <div className="own-hand" data-testid="own-hand">
      <div className="theme-row">
        <label className="btn small">
          {busy ? 'Loading…' : hand ? 'Change pictures' : 'Pick hand pictures or a GIF'}
          <input type="file" accept="image/png,image/gif,image/webp,image/svg+xml,image/jpeg" multiple hidden data-testid="own-hand-input" onChange={(e) => void pick(e.target.files)} />
        </label>
        {hand && (
          <button className="btn small" data-testid="own-hand-remove" onClick={() => cmd.setTheme({ ownHand: undefined })}>
            Remove
          </button>
        )}
      </div>
      {!hand && <p className="muted small">A hand holding a pen, with no background (PNG or GIF). Pick 2 or 3 slightly different pictures, or a GIF, and the hand will move a little while it draws.</p>}
      {hand && (
        <>
          <label className="check" data-testid="own-hand-on">
            <input type="checkbox" checked={hand.on} onChange={(e) => cmd.setTheme({ ownHand: { ...hand, on: e.target.checked } })} /> Use my hand instead of the cartoon hand ({hand.frames.length} {hand.frames.length === 1 ? 'picture' : 'pictures'})
          </label>
          <p className="muted small">Tap the pen tip in the picture.</p>
          <div className="own-hand-frames">
            {hand.frames.map((src, i) => (
              <div key={i} className="own-hand-frame" onClick={i === 0 ? (e) => void tapTip(e) : undefined} data-testid={`own-hand-frame-${i}`} style={{ cursor: i === 0 ? 'crosshair' : undefined, aspectRatio: String(hand.aspect) }}>
                <img src={src} alt={`hand ${i + 1}`} draggable={false} />
                {hand.tips[i] && <span className="own-hand-tip" style={{ left: `${hand.tips[i].x * 100}%`, top: `${hand.tips[i].y * 100}%` }} />}
              </div>
            ))}
          </div>
          <div className="theme-row">
            <span className="muted small">Size</span>
            <input type="range" min={20} max={120} value={Math.round(hand.size * 100)} data-testid="own-hand-size" onChange={(e) => cmd.setTheme({ ownHand: { ...hand, size: Number(e.target.value) / 100 } })} />
          </div>
          {hand.frames.length > 1 && (
            <div className="theme-row">
              <span className="muted small">Hand moves</span>
              <Choice testid="own-hand-speed" items={OWN_HAND_SPEEDS} value={String(hand.fps)} onPick={(v) => cmd.setTheme({ ownHand: { ...hand, fps: Number(v) } })} />
            </div>
          )}
        </>
      )}
    </div>
  );
}

/** Channel logo: pick a picture, its corner and its size. */
function LogoPicker({ logo }: { logo: ThemeLogo | undefined }) {
  const pick = async (file: File | undefined) => {
    if (!file) return;
    try {
      cmd.setTheme({ logo: { corner: logo?.corner ?? 'br', size: logo?.size ?? 0.16, src: await smallPicture(file) } });
    } catch {
      /* not a picture */
    }
  };
  return (
    <div className="logo-picker">
      <div className="theme-row">
        <span className="muted small">Logo</span>
        {logo?.src && <img src={logo.src} alt="logo" className="logo-thumb" />}
        <label className="btn small">
          {logo?.src ? 'Change' : 'Pick a picture'}
          <input type="file" accept="image/*" hidden data-testid="logo-input" onChange={(e) => void pick(e.target.files?.[0])} />
        </label>
        {logo?.src && (
          <button className="btn small" data-testid="logo-remove" onClick={() => cmd.setTheme({ logo: undefined })}>
            Remove
          </button>
        )}
      </div>
      {logo?.src && (
        <>
          <Choice testid="logo-corner" items={CORNERS} value={logo.corner} onPick={(corner) => cmd.setTheme({ logo: { ...logo, corner } })} />
          <div className="theme-row">
            <span className="muted small">Size</span>
            <input type="range" min={0.08} max={0.3} step={0.01} value={logo.size ?? 0.16} data-testid="logo-size" onChange={(e) => cmd.setTheme({ logo: { ...logo, size: Number(e.target.value) } })} />
          </div>
        </>
      )}
    </div>
  );
}

/** The answer for "guess the picture": saved when you leave the box or press Enter. */
function PictureName({ value, placeholder, testid = 'picture-name' }: { value: string; placeholder: string; testid?: string }) {
  const [text, setText] = useState(value);
  useEffect(() => setText(value), [value]);
  const save = () => text !== value && cmd.setTheme({ pictureName: text.slice(0, 40) });
  return (
    <input
      type="text"
      className="theme-text"
      data-testid={testid}
      value={text}
      maxLength={40}
      placeholder={placeholder}
      onChange={(e) => setText(e.target.value)}
      onBlur={save}
      onKeyDown={(e) => e.key === 'Enter' && save()}
    />
  );
}

export function ThemeDialog() {
  const doc = useDocument((s) => s.doc);
  const theme = themeOf(doc);
  const animLayers = doc.layerOrder.map((id) => doc.layers[id]).filter(hasDrawAnim);
  const hand = animLayers.some((l) => l.drawAnim.hand);
  const boxOn = animLayers.some((l) => l.drawAnim.palette);
  const flat = { ...theme, frame: 'none' as const };
  return (
    <Dialog
      title="Video theme"
      wide
      footer={
        <>
          <button
            type="button"
            className="btn"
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
      <p className="muted small">Pick a look for your video. The page, the picture you export and the video all change.</p>
      <Section title="Draw on">
        <Choice testid="theme-board" items={BOARDS} value={theme.board} onPick={(board) => cmd.setTheme({ board })} thumb={(board) => themeThumb({ ...flat, board })} />
      </Section>
      <Section title="Neon glow">
        <label className="check" data-testid="theme-neon">
          <input type="checkbox" checked={!!theme.neon} onChange={(e) => cmd.setTheme({ neon: e.target.checked })} /> Glowing lines and colours on a dark night board (each part lights up when it is done)
        </label>
        {theme.neon && (
          <div className="theme-row">
            <span className="muted small">Line colour</span>
            <Choice testid="neon-line" items={NEON_LINES} value={theme.neonLine ?? NEON_LINES[0][0]} onPick={(neonLine) => cmd.setTheme({ neonLine })} />
          </div>
        )}
      </Section>
      <Section title="Frame">
        <Choice testid="theme-frame" items={FRAMES} value={theme.frame} onPick={(frame) => cmd.setTheme({ frame })} thumb={(frame) => themeThumb({ ...theme, frame })} />
      </Section>
      <Section title="Colour box">
        <Choice testid="theme-box" items={BOXES} value={theme.colourBox} onPick={(colourBox) => cmd.setTheme({ colourBox })} thumb={(colourBox) => themeThumb({ ...flat, board: 'none', colourBox, boxPlace: 'bottom' }, { box: true })} />
        <div className="theme-row">
          <span className="muted small">Place</span>
          <Choice testid="theme-place" items={PLACES} value={theme.boxPlace} onPick={(boxPlace) => cmd.setTheme({ boxPlace })} />
          {animLayers.length > 0 && (
            <label className="check small">
              <input type="checkbox" checked={boxOn} onChange={(e) => cmd.setColourBoxForAll(e.target.checked)} /> Show colour box
            </label>
          )}
        </div>
      </Section>
      <Section title="Colour with">
        <Choice testid="theme-tool" items={TOOLS} value={theme.brush} onPick={(brush) => cmd.setTheme({ brush })} thumb={(brush) => themeThumb({ ...flat, board: 'none' }, { tool: brush })} />
        {animLayers.length > 0 && (
          <label className="check small">
            <input type="checkbox" checked={hand} onChange={(e) => cmd.setHandForAll(e.target.checked)} /> Cartoon hand holds the pen and the colouring tool
          </label>
        )}
        <h4 className="muted small">Real hand</h4>
        <RealHandPicker hand={theme.realHand} theme={theme} ownOn={!!theme.ownHand?.on && !!theme.ownHand.frames.length} />
        <h4 className="muted small">Your own hand</h4>
        <OwnHandPicker hand={theme.ownHand} />
        <div className="theme-row">
          <span className="muted small">Colour looks like</span>
          <Choice testid="colour-look" items={LOOKS} value={theme.colourLook ?? 'flat'} onPick={(colourLook) => cmd.setTheme({ colourLook })} />
        </div>
      </Section>
      <Section title="Lines and name">
        <label className="check" data-testid="theme-dashed">
          <input type="checkbox" checked={!!theme.dashed} onChange={(e) => cmd.setTheme({ dashed: e.target.checked })} /> Dashed lines first: every line waits as a grey dashed line, then gets inked over
        </label>
        <label className="check" data-testid="theme-trace-name">
          <input type="checkbox" checked={!!theme.traceName} onChange={(e) => cmd.setTheme({ traceName: e.target.checked })} /> Write the picture&apos;s name at the bottom when the picture is done
        </label>
        {theme.traceName && (
          <div className="theme-row">
            <span className="muted small">Name</span>
            <PictureName testid="trace-name-text" value={theme.pictureName ?? ''} placeholder={/^untitled/i.test(doc.name) ? 'for example: dinosaur' : doc.name} />
          </div>
        )}
      </Section>
      <Section title="Ending and logo">
        <label className="check" data-testid="theme-loop">
          <input type="checkbox" checked={!!theme.loop} onChange={(e) => cmd.setTheme({ loop: e.target.checked })} /> Loop ending: at the end the picture fades back to the start, so the video plays round and round smoothly
        </label>
        <LogoPicker logo={theme.logo} />
      </Section>
      <Section title="Fun">
        <label className="check" data-testid="fun-pick">
          <input type="checkbox" checked={!!theme.pickFx} onChange={(e) => cmd.setTheme({ pickFx: e.target.checked })} /> When a colour is picked: it wiggles, paint splashes, pop sound
        </label>
        <label className="check" data-testid="fun-finish">
          <input type="checkbox" checked={!!theme.finishFx} onChange={(e) => cmd.setTheme({ finishFx: e.target.checked })} /> At the end: picture bounces, confetti, stars, ta-da and clapping
        </label>
        <label className="check" data-testid="fun-glitter">
          <input type="checkbox" checked={theme.glitterFx !== false} onChange={(e) => cmd.setTheme({ glitterFx: e.target.checked })} /> Glitter shapes twinkle, shine and pop stars (pick the Glitter finish when you colour)
        </label>
        <label className="check" data-testid="fun-bounce">
          <input type="checkbox" checked={!!theme.bounceFx} onChange={(e) => cmd.setTheme({ bounceFx: e.target.checked })} /> Each part bounces when it is coloured
        </label>
        <label className="check" data-testid="fun-rainbow">
          <input type="checkbox" checked={!!theme.rainbowFx} onChange={(e) => cmd.setTheme({ rainbowFx: e.target.checked })} /> At the end: a rainbow sweeps across the picture
        </label>
        <span className="muted small">Sound effects</span>
        <label className="check" data-testid="sfx-scratch">
          <input type="checkbox" checked={!!theme.scratchSfx} onChange={(e) => cmd.setTheme({ scratchSfx: e.target.checked })} /> Pencil scratch while lines draw
        </label>
        <label className="check" data-testid="sfx-pop">
          <input type="checkbox" checked={!!theme.fillPopSfx} onChange={(e) => cmd.setTheme({ fillPopSfx: e.target.checked })} /> Pop when a part is coloured
        </label>
        <label className="check" data-testid="sfx-cheer">
          <input type="checkbox" checked={!!theme.cheerSfx} onChange={(e) => cmd.setTheme({ cheerSfx: e.target.checked })} /> Kids cheer &quot;Yay!&quot; at the end
        </label>
        {theme.finishFx && (
          <div className="theme-row">
            <span className="muted small">End text</span>
            <FinishText value={theme.finishText ?? 'Well done!'} />
          </div>
        )}
      </Section>
      <Section title="Games and learning">
        <label className="check" data-testid="game-guess">
          <input type="checkbox" checked={!!theme.guess} onChange={(e) => cmd.setTheme({ guess: e.target.checked })} /> Guess the colour: before each new colour it asks &quot;What colour?&quot;, counts down, picks a wrong colour (Oops!), then the right one (Yes!)
        </label>
        {(theme.guess || theme.guessPicture) && (
          <div className="theme-row">
            <span className="muted small">Time to think</span>
            <Choice testid="game-wait" items={WAITS} value={String(theme.guessWait ?? 3)} onPick={(w) => cmd.setTheme({ guessWait: Number(w) })} />
          </div>
        )}
        <label className="check" data-testid="game-learn">
          <input type="checkbox" checked={!!theme.learn} onChange={(e) => cmd.setTheme({ learn: e.target.checked })} /> Learn colours: each new colour&apos;s name pops up big (with a ding), and at the end all colours show again with their names
        </label>
        {theme.learn && (
          <div className="sub-options">
            <label className="check" data-testid="say-names">
              <input type="checkbox" checked={theme.sayNames !== false} onChange={(e) => cmd.setTheme({ sayNames: e.target.checked })} /> Say the colour name out loud (&quot;Red!&quot;), works offline
            </label>
            <div className="seg" role="radiogroup" aria-label="Colour name language">
              {(['en', 'hi'] as const).map((l) => (
                <button key={l} type="button" data-testid={`name-lang-${l}`} className={(theme.nameLang ?? doc.story?.lang ?? 'en') === l ? 'active' : ''} onClick={() => cmd.setTheme({ nameLang: l })}>
                  {l === 'en' ? 'English' : 'हिंदी Hindi'}
                </button>
              ))}
            </div>
            <div className="theme-row">
              <span className="muted small">Name place: {theme.namePos ? 'your own place' : 'next to the colour box'}</span>
              <button
                type="button"
                className="btn small"
                data-testid="move-name"
                onClick={() => {
                  closeDialog();
                  uiStore.setState({ moveName: true });
                }}
              >
                Move the name
              </button>
            </div>
          </div>
        )}
        <label className="check" data-testid="game-count">
          <input type="checkbox" checked={!!theme.count} onChange={(e) => cmd.setTheme({ count: e.target.checked })} /> Counting: parts of the same colour get numbers 1, 2, 3… as they are coloured, and a &quot;Let&apos;s count!&quot; card at the end
        </label>
        <label className="check" data-testid="game-picture">
          <input type="checkbox" checked={!!theme.guessPicture} onChange={(e) => cmd.setTheme({ guessPicture: e.target.checked })} /> Guess the picture: the drawing stops part way, asks &quot;Can you guess?&quot;, counts down, then shows the answer
        </label>
        {theme.guessPicture && (
          <div className="theme-row">
            <span className="muted small">Answer</span>
            <PictureName value={theme.pictureName ?? ''} placeholder={/^untitled/i.test(doc.name) ? 'for example: house' : doc.name} />
          </div>
        )}
        <label className="check" data-testid="game-shapes">
          <input type="checkbox" checked={!!theme.shapes} onChange={(e) => cmd.setTheme({ shapes: e.target.checked })} /> Shapes: each new circle, square, triangle, star… glows and its name pops up, and a &quot;Shapes we drew!&quot; card at the end
        </label>
        <label className="check" data-testid="game-silly">
          <input type="checkbox" checked={!!theme.silly} onChange={(e) => cmd.setTheme({ silly: e.target.checked })} /> Wrong-colour fun: a few big parts get a silly colour first, then &quot;Oops!&quot;, the paint is wiped away and the right colour goes on
        </label>
        {(theme.guess || theme.learn || theme.count || theme.guessPicture || theme.shapes || theme.silly) && <p className="muted small">Tip: in the Story panel, press Fill fun lines again to get lines like &quot;What colour is this?&quot; or &quot;This is red!&quot;. Colour names use the Story language.</p>}
      </Section>
      {animLayers.length === 0 && <p className="muted small">Tip: the colour box and hand show when your picture has a draw &amp; colour animation (Steps tool or Trace).</p>}
    </Dialog>
  );
}
