import React from 'react';
import { createRoot } from 'react-dom/client';
import App from './App.jsx';
import { applyTheme, readTheme } from './Visual.jsx';
import './styles.css';

// Apply the saved theme before the first paint, so the app never flashes the wrong colors.
applyTheme(readTheme());
createRoot(document.getElementById('root')).render(<App />);
