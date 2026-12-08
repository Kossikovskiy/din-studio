# Реальные визуалы DIN-клемм: локальный пилот 06.12.2026

## Источники и покрытие

- DKC: [VPR-1.5-GY](https://www.dkc.ru/ru/support/drawings/3000362/), [Nuputuk, пружинные клеммы](https://www.dkc.ru/ru/support/drawings/2248831/), [TUR-4R](https://www.dkc.ru/ru/support/drawings/3000382/), [TUR-2.5R-BU](https://www.dkc.ru/ru/support/drawings/3000378/), [аксессуары](https://www.dkc.ru/ru/support/drawings/2248835/). Источники дают STEP, ZIP-архивы и привязку к артикулам.
- EKF: [JXB-ST 2.5 3 вывода](https://ekfgroup.com/ru/catalog/products/kolodka-klemmnaya-samozazhimnaya-jxb-st-2-5-31a-3-vyvoda-seraya-ekf-proxima), [двухуровневая 2.5](https://ekfgroup.com/ru/catalog/products/kolodka-klemmnaya-samozazhimnaya-dvojnaya-jxb-st-2-5-24a-seraya-ekf-proxima), [4 вывода](https://ekfgroup.com/ru/catalog/products/kolodka-klemmnaya-samozazhimnaya-jxb-st-2-5-31a-4-vyvoda-seraya-ekf-proxima), [4 вывода PE](https://ekfgroup.com/ru/catalog/products/kolodka-klemmnaya-pruzhinnaya-jxb-st-2-5-31a-4-vyvoda-zemlya-ekf-proxima), [1.5 PE](https://ekfgroup.com/ru/catalog/products/kolodka-klemmnaya-samozazhimnaya-jxb-st-1-5-zemlya-ekf-proxima).

Скачаны для локального проектирования, не распространяются с репозиторием. Права на распространение CAD и производных графических материалов не подтверждены.

| Результат | Количество |
| --- | ---: |
| Сопоставлено с каталогом STEP-моделей для проверки | 58 |
| Принято DKC (36 клемм, 5 аксессуаров) | 41 |
| Принято EKF JXB-ST | 5 |
| Исключено из-за расхождения размеров | 12 |

Отдельные карточки EKF UT/PIT, проверенные в этом пилоте, не имели доступного STEP; не утверждается отсутствие моделей у производителя в целом. Не заменять условной графикой с пометкой CAD. 
Пример исключения: UK-E — 9,576×45,36 мм CAD при 9,5×50,5 мм каталога. IPR-4-MT: длина 53,562 мм CAD против 69 мм каталога. Не масштабировать значительно несовпадающую геометрию. 

## Метод

1. Сопоставить SKU по официальной карточке/пакету и фактическому имени CAD. Измерить bounding box в мм.
2. Выбрать оси W/L по размерам производителя, проверить обе стороны вдоль нормали. Принять только при отличии ширины ≤ max(0,5 мм; 2%) и длины ≤ max(0,8 мм; 1,5%). У аксессуаров с условным контуром использован существующий монтажный envelope.
3. Офлайн tessellation OCCT, ортографическая проекция с z-буфером; скрытые поверхности не рисуются. Контуры видимых областей векторизованы в безопасный SVG, разрешение выборки 22 px/мм. Материалы CAD могут иметь техническую окраску, поэтому оттенки условные.
4. Оба ракурса просмотрены, выбран контактный/лицевой вид. SVG растрированы для визуальной перепроверки. Небольшая разница физических bounds центрируется/вписывается, но габариты существующей модели не меняются. Контакты в этом шаге прежние, точные координаты отверстий требуют отдельной верификации.

## Локальное использование

Инструменты не являются частью runtime и не добавляют зависимости к основному редактору:
- tools/terminal-cad/tessellate.cjs — Node + отдельно установленный/распакованный occt-import-js 0.0.23 (LGPL-2.1), путь к JS через OCCT_IMPORT_JS.
- tools/terminal-cad/project.py — Python + numpy, Pillow, opencv-python-headless. Сначала режим review, затем явный JSON ориентаций по каждому SKU, затем pack.
- tools/embed-terminal-visuals.mjs — встраивает только указанный локальный файл DIN_STUDIO_TERMINAL_VISUALS. При отсутствии переменной ничего не меняет.

Manifest для tessellate: массив {brand,code,file,source}, file относительно manifest. Команды:

    node tools/terminal-cad/tessellate.cjs /local/manifest.json /local/meshes
    python tools/terminal-cad/project.py review src/terminal-catalog.json /local/meshes /local/review
    python tools/terminal-cad/project.py pack src/terminal-catalog.json /local/meshes /local/review /local/orientation.json

orientation.json — объект вида {"DKC:VPR-1.5-GY":"plus"}; не указанные позиции не попадают в пакет. Итог terminal-visuals.local.json. Перед сборкой выставить переменную окружения на этот файл, собирать HTML локально. Не включать CAD, исходные mesh, SVG-пакеты и сборки с ними в Git/общий выпуск, пока не проверены права. Сохранять официальные ссылки на SKU и отчёт по исключённым позициям.

## Приёмка

Проверены 46 SVG; регистрация пакета сохраняет все ID, размеры и точки контактов 46 моделей. Неизвестный SKU, повтор, небезопасный SVG, несовпадение viewBox/габаритов — отклонение всего пакета без частичных изменений. Старый проект владельца (эталонный щит пилота) загружается с расширенной библиотекой (196 фигур, 79 проводов).
