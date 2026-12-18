import {StrictMode} from 'react';
import {createRoot} from 'react-dom/client';
import StripcashApp from './StripcashApp';
import './index.css';

createRoot(document.getElementById('stripcash-root')!).render(
  <StrictMode><StripcashApp /></StrictMode>
);
