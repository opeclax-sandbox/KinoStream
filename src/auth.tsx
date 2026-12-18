import {StrictMode} from 'react';
import {createRoot} from 'react-dom/client';
import AuthApp from './AuthApp';
import './index.css';

createRoot(document.getElementById('auth-root')!).render(
  <StrictMode>
    <AuthApp />
  </StrictMode>
);
