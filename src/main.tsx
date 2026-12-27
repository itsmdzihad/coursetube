import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import './index.css';

// Default to dark mode before first paint so there is never a light flash
const savedTheme = localStorage.getItem('coursetube-theme') || 'dark';
document.documentElement.classList.remove('dark', 'light');
document.documentElement.classList.add(savedTheme);

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
