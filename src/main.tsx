import { popupStart } from './engine/theme/fun';
import { uiStore } from './stores/uiStore';
import { animationStore } from '@/stores/animationStore';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './app/App';
import { restoreLastProject, startAutosave } from './app/commands';
import { documentStore } from './stores/documentStore';
import { selectionStore } from './stores/selectionStore';
import { toolStore } from './stores/toolStore';
import { viewStore } from './stores/viewStore';
import { renderComposite } from './engine/rendering/composite';
import { drawSchedule, objectRings, pointAlong, scribbleFor, scribbleIn } from './engine/animation/drawAnim';
import { audibleClips } from './engine/audio/audioMix';
import './styles/global.css';

// Expose stores for debugging and automated tests.
(window as unknown as { prodraw: unknown }).prodraw = { documentStore, selectionStore, toolStore, uiStore, viewStore, animationStore, renderComposite, drawAnim: { drawSchedule, pointAlong, scribbleFor, scribbleIn, objectRings }, audioMix: () => import('./services/video/audioTrack').then((m) => m.renderMix), audibleClips, popupStart, popup3d: () => import('./services/popup3d'), painter: () => import('./services/painter') };

restoreLastProject().finally(() => {
  startAutosave();
  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <App />
    </StrictMode>,
  );
});

// Offline support + "Add to Home screen" (production builds only).
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js').catch(() => {
      /* offline mode is optional */
    });
  });
}
