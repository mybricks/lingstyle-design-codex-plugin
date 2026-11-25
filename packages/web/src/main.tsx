import React, { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { HashRouter, Route, Routes } from 'react-router-dom';
import App from './pages/App';
import Home from './pages/Home';
import { McpProvider } from './hooks/mcp';
import './global.less';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <HashRouter>
      <McpProvider>
        <Routes>
          <Route path="/" element={<Home />} />
          <Route path="/app" element={<App />} />
        </Routes>
      </McpProvider>
    </HashRouter>
  </StrictMode>,
);
