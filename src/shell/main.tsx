// Alpha 8 · пакет C: изолированная точка запуска оболочки.
// Основной редактор (src/main.tsx) не импортирует этот модуль.
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App.tsx';
import './shell.css';

const root = document.getElementById('root');
if (!root) throw new Error('Не найден контейнер #root для оболочки DIN Studio');
createRoot(root).render(<StrictMode><App /></StrictMode>);
