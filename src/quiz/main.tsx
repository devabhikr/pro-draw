import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { QuizApp } from './QuizApp';
import './quiz.css';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <QuizApp />
  </StrictMode>,
);

// Same offline support as the drawing editor (production builds only).
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js').catch(() => {
      /* offline mode is optional */
    });
  });
}
