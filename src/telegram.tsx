import {StrictMode} from 'react';
import {createRoot} from 'react-dom/client';
import TelegramSourceApp from './TelegramSourceApp';
import './index.css';

createRoot(document.getElementById('telegram-root')!).render(
  <StrictMode><TelegramSourceApp /></StrictMode>
);
