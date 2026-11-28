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
import './styles/global.css';

// Expose stores for debugging and automated tests.
(window as unknown as { prodraw: unknown }).prodraw = { documentStore, selectionStore, toolStore, viewStore, animationStore, renderComposite };

restoreLastProject().finally(() => {
  startAutosave();
  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <App />
    </StrictMode>,
  );
});
