# Независимое ревью — DIN-0022

## Метаданные

| Поле | Значение |
| --- | --- |
| ID задачи | DIN-0022 |
| Дата | 2026-12-12 |
| Роль агента | независимый ревьюер (исходный код не изменял) |
| Использованная модель | Hy4 Flash (Polza) |
| Режим | запись только в docs/reviews/REV-DIN-0022.md |
| Ветка и коммит на ревью | fix/DIN-0022-workspace-ui @ 5edd4d63 |
| База | 5edd4d63ecbe6a0b0183e3a50d6edf3073138d3f |
| Статус | BLOCK (блокировано до исправлений) |

## Область ревью

Рассмотрены только рабочие изменения относительно 5edd4d6 (финального коммита нет):

- src/main.tsx (git hash-object: f53d46601c69242c3171072a01fcfc622e8e2e36)
- src/styles.css (bd746c008f122fdf3788cb480acf52ea6504cc6c)
- poc/desktop/src-tauri/tauri.conf.json (ef825aca396f7629c060eb2f14ad2bcc0e437f62)
- tools/workspace-layout-smoke.mjs (неотслеживаемый, 9ce492ac03818b6a2a1e3ca647dd69e70fd56575)

git status --short: M poc/desktop/src-tauri/tauri.conf.json, M src/main.tsx, M src/styles.css, ?? tools/workspace-layout-smoke.mjs.
git diff --stat 5edd4d6: 3 tracked files changed, 16 insertions(+), 8 deletions(-) (смоук-скрипт в stat не входит).

Не рассматривались: production-сборка и нативная сборка (её параллельно выполняет DIN-Developer), vault, ветки, тесты проекта, приватные исходники. npm test и npm run build по заданию не запускались. Зонд выполнялся на уже существующем dist/index.html (mtime 22:13:49 позже исходников 22:13:18/22:13:32; в dist найдены file-more-wrap, toolbar-pins, "Другие действия с файлом"), то есть сборка соответствует ревьюируемому diff.

## Подтверждённые дефекты

| ID | Серьёзность | Файл/строка | Суть | Точечное решение |
| --- | --- | --- | --- | --- |
| R1 | High | src/main.tsx:152, :153, :691 | Стартовая координата ресайза берётся из сохранённого предпочтения (leftWidth/rightWidth = 470), а не из фактически видимой ширины min(470px,26vw). При 1366 px видно 355 px, при 1024 px — 266 px. Первое перетаскивание на 60 px влево оставляет видимую ширину неизменной (355->355, 266->266), хотя leftWidth в localStorage меняется (470->410 и 470->348). Возникает мёртвая зона 115 px / 204 px: разделитель не следует за курсором. | В beginPaneResize инициализировать width из реального DOM-элемента панели: const isLibrary = (side === "left") !== swapped; const pane = document.querySelector(isLibrary ? ".library" : ".inspector"); paneDrag.current = { side, x: e.clientX, width: Math.round(pane.getBoundingClientRect().width) }. Для консистентности можно ограничить максимум видимым пределом window.innerWidth * 0.26, иначе рост предпочтения выше 26vw по-прежнему не даёт визуального эффекта. |
| R2 | High | src/main.tsx:584, :674-:675 | Escape из раскрытого меню Ещё попадает в общий обработчик и вместе с закрытием меню выполняет clearDrawing() и setSelection(null). В зонде: до открытия меню выделение присутствовало (Описание группы), после Escape меню закрылось, но выделение исчезло (group=false, one=false). Теряется пользовательское состояние выделения и черновика. | До ветки clearDrawing() добавить ранний возврат: if (fileMenu || newMenu) { setFileMenu(false); setNewMenu(false); return; }. Закрывать только меню при Escape, не затрагивая выделение. Та же проблема уже была у меню Создать (newMenu). |
| R3 | Low | src/main.tsx:674-:675 | У меню нет role="menu" / role="menuitem", у триггера нет aria-haspopup="menu" / aria-controls. После открытия Enter/Space фокус остаётся на кнопке Ещё, ArrowDown ничего не делает; Tab всё же переводит фокус в первый пункт (Открыть DINPROJ): базовая клавиатурная доступность есть, но семантика и навигация неполные. | Добавить ARIA-атрибуты и при открытии переводить фокус на первый пункт; обработать ArrowUp/Down/Enter/Escape локально с stopPropagation(), чтобы R2 не мог повториться. |
| R4 | Low | tools/workspace-layout-smoke.mjs:14, :57-:58, :76-:77 | Смоук не покрывает зафиксированные дефекты: нет проверки 900 px, нет drag разделителя, нет проверки сохранения выделения после Escape, закреплённые кнопки тулбара проверяются до скролла. Скрипт не подключён к package.json (test:smoke указывает на panel-interaction-smoke.mjs, smoke — на smoke-browser.mjs) и остаётся неотслеживаемым. | Добавить в смоук drag при сохранённых 470/470 на 1366 и 1024 с ожиданием изменения видимой ширины, сценарий выделение → открыть Ещё → Escape → выделение сохранено, проверку пинов после scrollLeft, вьюпорт 900; подключить скрипт в package.json и добавить в Git. |

## Проверки ревьюера (фактический вывод)

| Команда/действие | Фактический результат |
| --- | --- |
| git rev-parse HEAD, git rev-parse 5edd4d6 | оба — 5edd4d63ecbe6a0b0183e3a50d6edf3073138d3f |
| git status --short, git diff --stat 5edd4d6 | рабочий diff без коммита: 3 modified + 1 untracked; 16 insertions(+), 8 deletions(-) |
| git hash-object <4 файла> | f53d466…, bd746c0…, ef825ac…, 9ce492a… (полные значения выше) |
| grep по dist/index.html | найдены file-more-wrap, toolbar-pins, aria-label="Другие действия с файлом"; сборка свежее исходников |
| Браузерный зонд (Edge headless, dist/index.html, синтетический пример) | LAYOUT 1366: docW=1366, 4 кнопки файлов h=29, printRight=1356, toolbarScroll=false, пины ok; LAYOUT 1024: docW=1024, toolbarScroll=true (sw=623/cw=512), пины ok после scrollLeft=300; LAYOUT 900: docW=900, toolbarScroll=true (sw=623/cw=420), пины ok. Горизонтальной прокрутки документа нет, кнопки печати и файлов в пределах вьюпорта. |
| Зонд ресайза | RESIZE 1366: before vis=355/saved=470, после drag -60 px vis=355/saved.leftWidth=410; RESIZE 1024: before vis=266/saved=470, после drag -60 px vis=266/saved.leftWidth=348 — видимая ширина не изменилась. |
| Зонд меню | MENU: выделение до открытия group=true; после Enter на Ещё menu=1, role=null, фокус на триггере; ArrowDown — без перехода; Tab — фокус в первом пункте меню; Escape — menu=0, но group=false, one=false (выделение очищено). |
| Доступные имена и действия | Сохранены: Открыть DINPROJ и Сохранить DINPROJ перенесены в меню с теми же текстовыми именами; Сохранить как присутствует в коде только при nativeFiles. Два скрытых file input имеют aria-label (Файл проекта, Файл проекта DINPROJ) и tabIndex=-1, т.е. не становятся лишними tab-стопами. Триггер Ещё имеет aria-label и aria-expanded. |
| tools/workspace-layout-smoke.mjs | Не запускался: пользователем разрешён только короткий зонд; вместо него выполнен inline-зонд выше. npm test и npm run build не запускались по заданию. |

## Подтверждённые факты по конфигурации и предположения

- maximized: true в poc/desktop/src-tauri/tauri.conf.json — допустимое поле WindowConfig Tauri 2 (проверено через Context7, /tauri-apps/tauri-docs; это Information). Поведение при сохранённом пользователем размере окна и на нескольких мониторах не проверялось.
- Предположение (не дефект): высота компактных кнопок 26–29 px меньше рекомендуемых 44 px, но соответствует существующему стилю компактного рабочего стола и не является новым регрессом.
- Ограничение: нативный режим (nativeFiles, пункт Сохранить как, нативные file controls) в автономной HTML-сборке недоступен; проверен только браузерный путь. Нативную сборку выполняет DIN-Developer — её результаты в этом отчёте не использованы.

- Предположение: на 900 px меню Ещё появляется по правилу @media(max-width:1400px), что подтверждено зондом (4 видимых действия, без горизонтального скролла документа).

## Вывод

BLOCK. Два воспроизводимых пользовательских дефекта (R1, R2) затрагивают прямо заявленные критерии DIN-0022: разделитель должен стартовать от видимой ширины, а Escape из меню не должен очищать выделение. После точечных исправлений в src/main.tsx и усиления смоука (R3/R4) требуется повторное короткое ревью; интеграция до этого не рекомендуется.

Подпись: независимый ревьюер, Hy4 Flash (Polza), 2026-12-12.
