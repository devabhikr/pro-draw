/**
 * Bottom timeline: transport (play/pause/stop/frame step), FPS + duration,
 * a scrubbable ruler with a live playhead, and per-object tracks.
 * Reveal covers show their recorded strokes as blocks, draw & colour layers
 * their per-shape blocks, and keyframed shapes their keyframe diamonds.
 */
import { useRef } from 'react';
import { useAnimation, useDocument, useSelection } from '@/stores/hooks';
import { documentStore } from '@/stores/documentStore';
import { animationStore } from '@/stores/animationStore';
import { pause, play, seek, stepFrame, stop } from '@/engine/animation/playback';
import { IconButton, NumberField, Select } from '../common/Fields';
import { Icon } from '../common/Icon';
import { isRevealCover, revealSchedule } from '@/engine/animation/reveal';
import { drawSchedule, hasDrawAnim } from '@/engine/animation/drawAnim';
import { keyTimes } from '@/engine/animation/keyframes';
import { selectionStore } from '@/stores/selectionStore';
import type { Layer } from '@/types/document';
import * as cmd from '@/app/commands';

/** Recorded reveal strokes as blocks on the cover layer's lane. */
/** Draw (outline) and colour blocks of each shape on an animated vector layer's lane. Click selects the shape. */
function DrawBlocks({ layer, duration }: { layer: Layer; duration: number }) {
  const doc = useDocument((s) => s.doc);
  const selected = useSelection((s) => s.objectIds);
  if (!hasDrawAnim(layer)) return null;
  const { items } = drawSchedule(doc, layer);
  const pct = (t: number) => `${(Math.min(t, duration) / duration) * 100}%`;
  return (
    <>
      {items.map((it, i) => {
        const o = doc.objects[it.objectId];
        const color = o.fill.kind === 'solid' ? o.fill.color : '#9aa0b4';
        const sel = selected.includes(it.objectId);
        const pick = () => selectionStore.setState({ objectIds: [it.objectId], anchors: new Set() });
        return (
          <span key={it.objectId}>
            <div className={`draw-block line ${sel ? 'sel' : ''}`} title={`${o.name}: lines ${it.drawStart.toFixed(2)}–${it.drawEnd.toFixed(2)}s (#${i + 1})`} style={{ left: pct(it.drawStart), width: pct(it.drawEnd - it.drawStart) }} onPointerDown={(e) => e.stopPropagation()} onClick={pick} />
            {it.fillEnd > it.fillStart && (
              <div className={`draw-block fill ${sel ? 'sel' : ''}`} title={`${o.name}: colour ${it.fillStart.toFixed(2)}–${it.fillEnd.toFixed(2)}s`} style={{ left: pct(it.fillStart), width: pct(it.fillEnd - it.fillStart), background: color }} onPointerDown={(e) => e.stopPropagation()} onClick={pick} />
            )}
          </span>
        );
      })}
    </>
  );
}

/** Keyframe diamonds of the shapes on a layer. Click selects and jumps; drag retimes. */
function KeyDiamonds({ layer, duration }: { layer: Layer; duration: number }) {
  const doc = useDocument((s) => s.doc);
  const selected = useSelection((s) => s.objectIds);
  const fps = doc.timeline.fps;
  const keys: { id: string; t: number }[] = [];
  for (const oid of layer.objectIds) for (const t of keyTimes(doc, oid)) keys.push({ id: oid, t });
  if (!keys.length) return null;
  const down = (e: React.PointerEvent, id: string, t: number) => {
    e.stopPropagation();
    const lane = (e.currentTarget as HTMLElement).parentElement!;
    const r = lane.getBoundingClientRect();
    selectionStore.setState({ objectIds: [id], anchors: new Set() });
    pause();
    seek(t);
    const timeAt = (x: number) => Math.round(Math.max(0, Math.min(duration, ((x - r.left) / r.width) * duration)) * fps) / fps;
    const startX = e.clientX;
    let moved = false;
    const move = (ev: PointerEvent) => {
      if (Math.abs(ev.clientX - startX) > 3) moved = true;
      if (moved) (e.target as HTMLElement).style.left = `${(timeAt(ev.clientX) / duration) * 100}%`;
    };
    const up = (ev: PointerEvent) => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      if (!moved) return;
      const to = timeAt(ev.clientX);
      if (Math.abs(to - t) > 0.5 / fps) {
        cmd.retimeKeyframe(id, t, to);
        seek(to);
      }
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };
  return (
    <>
      {keys.map((k) => (
        <div
          key={`${k.id}@${k.t}`}
          className={`key-diamond ${selected.includes(k.id) ? 'sel' : ''}`}
          style={{ left: `${(Math.min(k.t, duration) / duration) * 100}%` }}
          title={`${doc.objects[k.id]?.name ?? 'Shape'} · keyframe at ${k.t.toFixed(2)} s (drag to move)`}
          onPointerDown={(e) => down(e, k.id, k.t)}
        />
      ))}
    </>
  );
}

function RevealBlocks({ layer, duration, time }: { layer: Layer; duration: number; time: number }) {
  if (!isRevealCover(layer)) return null;
  const { strokes } = revealSchedule(layer.reveal);
  if (!strokes.length) return <span className="lane-empty">Reveal cover: no strokes recorded yet (Reveal tool, R)</span>;
  return (
    <>
      {strokes.map((s) => (
        <div
          key={s.index}
          className={`reveal-block ${time >= s.end ? 'done' : ''}`}
          title={`Reveal stroke ${s.index + 1}: ${s.start.toFixed(2)}s – ${s.end.toFixed(2)}s`}
          style={{ left: `${(s.start / duration) * 100}%`, width: `${((s.end - s.start) / duration) * 100}%` }}
        />
      ))}
    </>
  );
}

const fmt = (t: number, fps: number) => {
  const m = Math.floor(t / 60);
  const s = Math.floor(t % 60);
  const f = Math.round((t % 1) * fps);
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}:${String(Math.min(f, fps - 1)).padStart(2, '0')}`;
};

function Ruler({ duration, fps }: { duration: number; fps: number }) {
  const ref = useRef<HTMLDivElement>(null);
  const time = useAnimation((s) => s.time);
  const scrub = (e: React.PointerEvent) => {
    const el = ref.current!;
    el.setPointerCapture(e.pointerId);
    const to = (x: number) => {
      const r = el.getBoundingClientRect();
      seek(((x - r.left) / r.width) * duration);
    };
    pause();
    to(e.clientX);
    const move = (ev: PointerEvent) => to(ev.clientX);
    const up = () => {
      el.removeEventListener('pointermove', move);
      el.removeEventListener('pointerup', up);
    };
    el.addEventListener('pointermove', move);
    el.addEventListener('pointerup', up);
  };
  const ticks = [];
  const majorEvery = duration > 60 ? 10 : duration > 20 ? 5 : 1;
  for (let s = 0; s <= duration; s += majorEvery) {
    ticks.push(
      <div key={s} className="tick major" style={{ left: `${(s / duration) * 100}%` }}>
        <span>{s}s</span>
      </div>,
    );
  }
  if (duration <= 20) {
    const step = duration <= 5 ? 1 / fps * Math.ceil(fps / 6) : 0.5;
    for (let s = 0; s < duration; s += step) if (Math.abs(s - Math.round(s)) > 1e-6) ticks.push(<div key={`m${s}`} className="tick" style={{ left: `${(s / duration) * 100}%` }} />);
  }
  return (
    <div className="tl-ruler" ref={ref} onPointerDown={scrub}>
      {ticks}
      <div className="playhead" style={{ left: `${(Math.min(time, duration) / duration) * 100}%` }}>
        <span />
      </div>
    </div>
  );
}

function Tracks({ duration }: { duration: number }) {
  const layers = useDocument((s) => s.doc.layerOrder);
  const docLayers = useDocument((s) => s.doc.layers);
  const tracks = useDocument((s) => s.doc.timeline.tracks);
  const time = useAnimation((s) => s.time);
  return (
    <div className="tl-tracks">
      {[...layers].reverse().map((lid) => {
        const l = docLayers[lid];
        const n = tracks.filter((t) => t.targetId === lid || l.objectIds.includes(t.targetId)).length;
        return (
          <div className="tl-track" key={lid}>
            <div className="tl-track-name">
              <Icon name="layers" size={12} /> {l.name}
            </div>
            <div className="tl-track-lane">
              <div className="playhead-line" style={{ left: `${(Math.min(time, duration) / duration) * 100}%` }} />
              {isRevealCover(l) ? <RevealBlocks layer={l} duration={duration} time={time} /> : hasDrawAnim(l) ? <DrawBlocks layer={l} duration={duration} /> : n === 0 && <span className="lane-empty">No keyframes</span>}
              <KeyDiamonds layer={l} duration={duration} />
            </div>
          </div>
        );
      })}
    </div>
  );
}

/** Add/delete keyframe and easing for the selected shapes at the playhead. */
function KeyControls() {
  const ids = useSelection((s) => s.objectIds);
  const time = useAnimation((s) => s.time);
  const doc = useDocument((s) => s.doc);
  const eps = 0.5 / doc.timeline.fps;
  const atKey = doc.timeline.tracks.filter((tr) => ids.includes(tr.targetId)).flatMap((tr) => tr.keyframes.filter((k) => Math.abs(k.time - time) <= eps));
  return (
    <>
      <button type="button" className="btn small" disabled={!ids.length} onClick={cmd.addKeyframe} title="Keyframe the selected shapes' position, size, rotation and opacity at the playhead">
        <Icon name="keyframe" size={13} /> Add keyframe
      </button>
      {atKey.length > 0 && (
        <>
          <Select
            title="Easing from this keyframe to the next"
            value={atKey[0].easing}
            options={[
              { value: 'easeInOut', label: 'Ease in-out' },
              { value: 'easeIn', label: 'Ease in' },
              { value: 'easeOut', label: 'Ease out' },
              { value: 'linear', label: 'Linear' },
              { value: 'step', label: 'Hold' },
            ]}
            onChange={(v) => cmd.setKeyframeEasing(v)}
          />
          <button type="button" className="btn small" onClick={cmd.deleteKeyframe} title="Delete the selected shapes' keyframe at the playhead">
            Delete key
          </button>
        </>
      )}
    </>
  );
}

export function Timeline() {
  const playing = useAnimation((s) => s.playing);
  const time = useAnimation((s) => s.time);
  const speed = useAnimation((s) => s.speed);
  const loop = useAnimation((s) => s.loop);
  const { duration, fps } = useDocument((s) => s.doc.timeline);
  const setTimeline = (patch: Partial<{ duration: number; fps: 24 | 30 | 60 }>) => documentStore.getState().apply('Timeline settings', (d) => ({ ...d, timeline: { ...d.timeline, ...patch } }));
  return (
    <div className="timeline">
      <div className="tl-toolbar">
        <IconButton icon="prev" title="Previous frame (,)" onClick={() => stepFrame(-1)} />
        {playing ? <IconButton icon="pause" title="Pause (Enter)" onClick={pause} /> : <IconButton icon="play" title="Play" onClick={play} />}
        <IconButton icon="stop" title="Stop" onClick={stop} />
        <IconButton icon="next" title="Next frame (.)" onClick={() => stepFrame(1)} />
        <span className="timecode" title="Current time (mm:ss:frame)">
          {fmt(time, fps)}
        </span>
        <span className="muted small">frame {Math.round(time * fps)}</span>
        <div className="tb-spacer" />
        <label className="check small">
          <input type="checkbox" checked={loop} onChange={(e) => animationStore.getState().setLoop(e.target.checked)} /> Loop
        </label>
        <Select
          title="Playback speed"
          value={String(speed) as '0.5' | '1' | '2'}
          options={[
            { value: '0.5', label: '0.5×' },
            { value: '1', label: '1×' },
            { value: '2', label: '2×' },
          ]}
          onChange={(v) => animationStore.getState().setSpeed(Number(v))}
        />
        <Select
          title="Frames per second"
          value={String(fps) as '24' | '30' | '60'}
          options={[
            { value: '24', label: '24 fps' },
            { value: '30', label: '30 fps' },
            { value: '60', label: '60 fps' },
          ]}
          onChange={(v) => setTimeline({ fps: Number(v) as 24 | 30 | 60 })}
        />
        <NumberField label="Duration" value={duration} min={1} max={3600} suffix="s" precision={1} onChange={(v) => setTimeline({ duration: v })} />
        <button type="button" className="btn small" onClick={cmd.fitTimelineToAnimation} title="Set the duration to the end of the animation">
          <Icon name="reveal" size={13} /> Fit to animation
        </button>
        <KeyControls />
        <button type="button" className="btn small primary" onClick={() => cmd.openDialog('export-video')} title="Export the animation as a WebM video (720p, 1080p or 4K)">
          Export video
        </button>
      </div>
      <div className="tl-body">
        <div className="tl-head-spacer" />
        <Ruler duration={duration} fps={fps} />
        <Tracks duration={duration} />
      </div>
    </div>
  );
}
