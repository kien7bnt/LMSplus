import React from 'react';
import ReactDOM from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import '../../theme/tokens.css';
import 'katex/dist/katex.min.css';
import './index.css';
import './styles/trenning-saas.css';
import { App } from './App';
import { ToastProvider } from './teaching/ui';

ReactDOM.createRoot(document.getElementById('root') as HTMLElement).render(
  <React.StrictMode>
    <BrowserRouter>
      <ToastProvider>
        <App />
      </ToastProvider>
    </BrowserRouter>
  </React.StrictMode>
);
