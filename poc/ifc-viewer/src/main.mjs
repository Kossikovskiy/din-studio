import { App } from './app.mjs';
import './styles.css';

const app = new App();

app.loadDefaultModel().catch((err) => {
  console.error(err);
  const el = document.getElementById('status');
  if (el) { el.textContent = 'Ошибка загрузки модели: ' + err.message; el.classList.add('error'); }
  document.body.dataset.ready = 'error';
});

// Для отладки в консоли.
window.__app = app;
