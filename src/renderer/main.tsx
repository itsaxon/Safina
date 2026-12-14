import React from 'react';
import { createRoot } from 'react-dom/client';
import '@fontsource-variable/inter';
import '@fontsource-variable/playfair-display';
import '@fontsource-variable/jetbrains-mono';
import App from './App';
import { applyInitialTheme } from './theme';
import './styles/base.css';
import './styles/home-transcript.css';
import './styles/timeline-composer.css';
import './styles/settings.css';
import './styles/features.css';
import './styles/redesign-sidebar.css';
import './styles/home-projects-viewer.css';

applyInitialTheme();

createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
