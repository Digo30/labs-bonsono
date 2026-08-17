import {StrictMode} from 'react';
import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import './index.css';
import {installAuthFetch, clearStoredToken} from './lib/authFetch';

// Install the auth-aware fetch wrapper before the app renders, so every
// /api/* call made anywhere in the app is authenticated automatically.
installAuthFetch(() => {
  clearStoredToken();
  localStorage.removeItem('bonsono_user');
  window.location.reload();
});

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
