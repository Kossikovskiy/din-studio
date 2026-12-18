/* ALPHA8-UX-C · Демонстрационные данные прототипа.
   ВЫМЫШЛЕННЫЕ ДАННЫЕ: не являются проверенным электротехническим проектом,
   не содержат подтверждённых SKU каталогов производителей.
   Все обозначения и параметры условные. */

const Data = (() => {
  'use strict';

  const KINDS = {
    breaker:  { label: 'Автоматический выключатель', short: 'QF',  color: 'var(--kind-breaker)' },
    rcbo:     { label: 'Дифференциальный автомат',   short: 'QFΔ', color: 'var(--kind-rcd)' },
    rcd:      { label: 'УЗО',                        short: 'УЗО', color: 'var(--kind-rcd)' },
    terminal: { label: 'Клемма',                     short: 'XT',  color: 'var(--kind-terminal)' },
    psu:      { label: 'Блок питания 12 В',          short: 'PSU', color: 'var(--kind-psu)' },
    contact:  { label: 'Модуль реле/контактор',      short: 'KM',  color: 'var(--kind-auto)' },
    timer:    { label: 'Модуль таймера',             short: 'KT',  color: 'var(--kind-auto)' },
    surge:    { label: 'УЗИП',                       short: 'SPD', color: 'var(--kind-auto)' },
  };

  const CATALOG_GROUPS = [
    { id: 'all', label: 'Все' },
    { id: 'breaker', label: 'Автоматы', kinds: ['breaker'] },
    { id: 'rcd', label: 'УЗО и дифавтоматы', kinds: ['rcd', 'rcbo'] },
    { id: 'terminal', label: 'Клеммы', kinds: ['terminal'] },
    { id: 'psu', label: 'Питание', kinds: ['psu'] },
    { id: 'auto', label: 'Автоматика', kinds: ['contact', 'timer', 'surge'] },
  ];

  const FLOORS = {
    f1: {
      id: 'f1', name: 'Этаж 1', short: 'Эт. 1', w: 680, h: 440,
      rooms: [
        { id: 'r11', name: 'Прихожая',        x: 20,  y: 20,  w: 160, h: 150 },
        { id: 'r12', name: 'Кухня-столовая',  x: 180, y: 20,  w: 280, h: 190 },
        { id: 'r13', name: 'Гостиная',        x: 460, y: 20,  w: 200, h: 190 },
        { id: 'r14', name: 'Санузел 1',       x: 20,  y: 170, w: 160, h: 130 },
        { id: 'r15', name: 'Котельная',       x: 20,  y: 300, w: 160, h: 120 },
        { id: 'r16', name: 'Кладовая',        x: 180, y: 210, w: 140, h: 110 },
        { id: 'r17', name: 'Терраса',         x: 460, y: 210, w: 200, h: 210, outdoor: true },
      ],
    },
    f2: {
      id: 'f2', name: 'Этаж 2', short: 'Эт. 2', w: 680, h: 440,
      rooms: [
        { id: 'r21', name: 'Спальня 1', x: 20,  y: 20,  w: 220, h: 190 },
        { id: 'r22', name: 'Спальня 2', x: 240, y: 20,  w: 220, h: 190 },
        { id: 'r23', name: 'Санузел 2', x: 460, y: 20,  w: 200, h: 130 },
        { id: 'r24', name: 'Кладовая',  x: 460, y: 150, w: 200, h: 130 },
        { id: 'r25', name: 'Холл',      x: 20,  y: 210, w: 440, h: 210 },
      ],
    },
    fg: {
      id: 'fg', name: 'Этаж 1 (гостевой)', short: 'Гостевой', w: 680, h: 300,
      rooms: [
        { id: 'rg1', name: 'Гостиная', x: 20,  y: 20,  w: 300, h: 260 },
        { id: 'rg2', name: 'Кухня',    x: 320, y: 20,  w: 200, h: 130 },
        { id: 'rg3', name: 'Санузел',  x: 320, y: 150, w: 200, h: 130 },
        { id: 'rg4', name: 'Спальня',  x: 520, y: 20,  w: 140, h: 260 },
      ],
    },
  };

  const POINTS = [
    { id: 'pt01', name: 'Выключатель S1 · свет прихожей', kind: 'switch', floorId: 'f1', x: 60,  y: 60,  circuit: 'g1' },
    { id: 'pt02', name: 'Лампа L1 · прихожая',            kind: 'lamp',   floorId: 'f1', x: 120, y: 120, circuit: 'g1' },
    { id: 'pt03', name: 'Розетка R1 · кухня',             kind: 'socket', floorId: 'f1', x: 220, y: 60,  circuit: 'g2' },
    { id: 'pt04', name: 'Розетка R2 · кухня',             kind: 'socket', floorId: 'f1', x: 300, y: 60,  circuit: 'g2' },
    { id: 'pt05', name: 'Розетка R3 · столешница',        kind: 'socket', floorId: 'f1', x: 380, y: 60,  circuit: 'g2' },
    { id: 'pt06', name: 'Лампа L2 · кухня-столовая',      kind: 'lamp',   floorId: 'f1', x: 300, y: 150, circuit: 'g1' },
    { id: 'pt07', name: 'Лампа L3 · гостиная',            kind: 'lamp',   floorId: 'f1', x: 560, y: 80,  circuit: 'g1' },
    { id: 'pt08', name: 'Выключатель S2 · свет гостиной', kind: 'switch', floorId: 'f1', x: 490, y: 60,  circuit: 'g1' },
    { id: 'pt09', name: 'Розетка R4 · котельная',         kind: 'socket', floorId: 'f1', x: 80,  y: 350, circuit: 'g5' },
    { id: 'pt10', name: 'Лампа L4 · санузел 1',          kind: 'lamp',   floorId: 'f1', x: 90,  y: 220, circuit: 'g5' },
    { id: 'pt11', name: 'Выключатель S3 · свет этажа 2', kind: 'switch', floorId: 'f2', x: 60,  y: 260, circuit: 'g3' },
    { id: 'pt12', name: 'Лампа L5 · спальня 1',          kind: 'lamp',   floorId: 'f2', x: 120, y: 90,  circuit: 'g3' },
    { id: 'pt13', name: 'Лампа L6 · спальня 2',          kind: 'lamp',   floorId: 'f2', x: 340, y: 90,  circuit: 'g3' },
    { id: 'pt14', name: 'Розетка R5 · спальня 1',        kind: 'socket', floorId: 'f2', x: 200, y: 170, circuit: 'g4' },
    { id: 'pt15', name: 'Розетка R6 · спальня 2',        kind: 'socket', floorId: 'f2', x: 420, y: 170, circuit: 'g4' },
    { id: 'pt16', name: 'Лампа L7 · санузел 2',         kind: 'lamp',   floorId: 'f2', x: 540, y: 70,  circuit: 'g5' },
    { id: 'pt17', name: 'Розетка R7 · гостевая',        kind: 'socket', floorId: 'fg', x: 120, y: 120, circuit: 'gg1' },
    { id: 'pt18', name: 'Лампа L8 · гостевая',          kind: 'lamp',   floorId: 'fg', x: 220, y: 200, circuit: 'gg1' },
  ];

  // Группы (шлейфы). Параметры кабеля — условные, демонстрационные.
  const CIRCUITS = [
    { id: 'g1',  name: 'Г1 · Освещение этажа 1',       panelId: 'p1', fromDev: 'd03', points: ['pt01','pt02','pt06','pt07','pt08'], cable: '3×1,5', len: 24, load: 0.6, phase: 'L1' },
    { id: 'g2',  name: 'Г2 · Розетки кухни',           panelId: 'p1', fromDev: 'd04', points: ['pt03','pt04','pt05'], cable: '3×2,5', len: 18, load: 1.6, phase: 'L1' },
    { id: 'g3',  name: 'Г3 · Освещение этажа 2',       panelId: 'p1', fromDev: 'd05', points: ['pt11','pt12','pt13'], cable: '3×1,5', len: 22, load: 0.5, phase: 'L2' },
    { id: 'g4',  name: 'Г4 · Розетки спален',          panelId: 'p1', fromDev: 'd06', points: ['pt14','pt15'], cable: '—', len: null, load: 1.2, phase: 'L2' },
    { id: 'g5',  name: 'Г5 · Влажные помещения (УЗО)', panelId: 'p1', fromDev: 'd08', points: ['pt09','pt10','pt16'], cable: '3×2,5', len: 12, load: 0.9, phase: 'L3' },
    { id: 'gg1', name: 'ГГ1 · Освещение и розетки',    panelId: 'p3', fromDev: 'dg2', points: ['pt17','pt18'], cable: '3×2,5', len: 14, load: 1.0, phase: 'L1' },
  ];

  // Щиты и DIN-рейки. moduleWidth — в модулях (1 модуль = 17,5 мм условно).
  const PANELS = {
    p1: {
      id: 'p1', name: 'ГРЩ-1', kind: 'Главный распределительный щит', buildingId: 'b1',
      rails: [
        { id: 'pr1', name: 'Рейка 1 · ввод и защита', slots: 18, devices: [
          { id: 'd01', ref: 'SPD1', kind: 'surge',    name: 'УЗИП класс II',        params: '2P · 40 кА (демо)',  mw: 2 },
          { id: 'd02', ref: 'QF1',  kind: 'breaker',  name: 'Вводной выключатель', params: '2P · C40 · 6 кА (демо)', mw: 2 },
          { id: 'd03', ref: 'QF2',  kind: 'breaker',  name: 'Г1 · свет эт.1',       params: '1P · C10 · 6 кА (демо)', mw: 1, circuit: 'g1' },
          { id: 'd04', ref: 'QF3',  kind: 'breaker',  name: 'Г2 · розетки кухни',  params: '1P+N · C16 · 6 кА (демо)', mw: 2, circuit: 'g2' },
          { id: 'd05', ref: 'QF4',  kind: 'breaker',  name: 'Г3 · свет эт.2',      params: '1P · C10 · 6 кА (демо)', mw: 1, circuit: 'g3' },
          { id: 'd06', ref: 'QF5',  kind: 'breaker',  name: 'Г4 · розетки спален', params: '1P+N · C16 · 6 кА (демо)', mw: 2, circuit: 'g4' },
        ]},
        { id: 'pr2', name: 'Рейка 2 · группы и УЗО', slots: 18, devices: [
          { id: 'd07', ref: 'QFD1', kind: 'rcd',      name: 'УЗО групповое',        params: '2P · 40 A · 30 мА (демо)', mw: 2 },
          { id: 'd08', ref: 'QFD2', kind: 'rcbo',     name: 'Г5 · влажные пом.',    params: '2P · C16 · 30 мА (демо)', mw: 2, circuit: 'g5' },
          { id: 'd09', ref: 'QF6',  kind: 'breaker',  name: 'Г6 · котёл',           params: '1P · C10 · 6 кА (демо)', mw: 1 },
          { id: 'd10', ref: 'QF7',  kind: 'breaker',  name: 'Г7 · запас',           params: '1P · C16 · 6 кА (демо)', mw: 1 },
          { id: 'd11', ref: 'XT-N', kind: 'terminal', name: 'Клеммная группа N',    params: 'N-шина · 8 од. (демо)',   mw: 2 },
          { id: 'd12', ref: 'XT-PE',kind: 'terminal', name: 'Клеммная группа PE',   params: 'PE-шина · 8 од. (демо)',  mw: 2 },
        ]},
        { id: 'pr3', name: 'Рейка 3 · слаботочные и автоматика', slots: 12, devices: [
          { id: 'd13', ref: 'PSU1', kind: 'psu',      name: 'Блок питания 12 В',    params: '60 Вт · DIN (демо)',   mw: 2 },
          { id: 'd14', ref: 'K1',   kind: 'contact',  name: 'Реле контура котла',   params: '2NC · DIN (демо)',     mw: 1 },
          { id: 'd15', ref: 'KT1',  kind: 'timer',    name: 'Таймер освещения',     params: '7 дн · DIN (демо)',    mw: 1 },
          { id: 'd16', ref: 'XT1',  kind: 'terminal', name: 'Клеммы связи',         params: '2 од. (демо)',         mw: 1 },
        ]},
      ],
    },
    p2: {
      id: 'p2', name: 'ЩО-2', kind: 'Щит освещения', buildingId: 'b1',
      rails: [
        { id: 'pr4', name: 'Рейка 1 · освещение', slots: 12, devices: [
          { id: 'd21', ref: 'QF8',  kind: 'breaker', name: 'Ввод ЩО-2',      params: '2P · C25 (демо)', mw: 2 },
          { id: 'd22', ref: 'QF9',  kind: 'breaker', name: 'Г8 · свет 1 эт.', params: '1P · C10 (демо)', mw: 1 },
          { id: 'd23', ref: 'QF10', kind: 'breaker', name: 'Г9 · свет 2 эт.', params: '1P · C10 (демо)', mw: 1 },
          { id: 'd24', ref: 'QF11', kind: 'breaker', name: 'Г10 · терраса',   params: '1P · C10 (демо)', mw: 1 },
          { id: 'd25', ref: 'XT2',  kind: 'terminal', name: 'Клеммы N',       params: '4 од. (демо)',    mw: 1 },
        ]},
      ],
    },
    p3: {
      id: 'p3', name: 'ГРЩ-Г1', kind: 'Щит гостевого дома', buildingId: 'b2',
      rails: [
        { id: 'pr5', name: 'Рейка 1', slots: 12, devices: [
          { id: 'dg1', ref: 'QF12', kind: 'breaker',  name: 'Вводной выключатель', params: '2P · C25 (демо)', mw: 2 },
          { id: 'dg2', ref: 'QFD3', kind: 'rcbo',     name: 'ГГ1 · группа',        params: '2P · C16 · 30 мА (демо)', mw: 2, circuit: 'gg1' },
          { id: 'dg3', ref: 'XT3',  kind: 'terminal', name: 'Клеммы N/PE',        params: '4 од. (демо)',    mw: 1 },
        ]},
      ],
    },
  };

  const BUILDINGS = [
    { id: 'b1', name: 'Жилой дом', floors: ['f1', 'f2'], panels: ['p1', 'p2'] },
    { id: 'b2', name: 'Гостевой дом', floors: ['fg'], panels: ['p3'] },
  ];

  // Развёртки стен: зависят от этажа/здания. height — мм от чистого пола (условно).
  const WALLS = {
    f1: { title: 'Этаж 1 · стена кухни-столовой', points: [
      { id: 'pt01', x: 180, height: 900  },
      { id: 'pt03', x: 360, height: 300  },
      { id: 'pt05', x: 440, height: 300  },
      { id: 'pt02', x: 600, height: 2450, ceiling: true },
    ]},
    f2: { title: 'Этаж 2 · стена спальни 1', points: [
      { id: 'pt11', x: 180, height: 900  },
      { id: 'pt14', x: 360, height: 300  },
      { id: 'pt12', x: 560, height: 2450, ceiling: true },
      { id: 'pt16', x: 650, height: 2450, ceiling: true },
    ]},
    fg: { title: 'Гостевой дом · стена гостиной', points: [
      { id: 'pt17', x: 330, height: 300  },
      { id: 'pt18', x: 560, height: 2450, ceiling: true },
    ]},
  };

  // Многопостные рамки подрозетников: зависят от этажа/здания.
  const BOXES = {
    f1: { title: 'Кухня · многопостная рамка', cable: 'Ввод 3×2,5 (демо)', posts: [
      { pointId: 'pt03', label: 'R1' }, { pointId: 'pt04', label: 'R2' }, { pointId: 'pt05', label: 'R3' },
    ]},
    f2: { title: 'Спальни · двухпостная рамка', cable: 'Ввод 3×2,5 (демо)', posts: [
      { pointId: 'pt14', label: 'R5' }, { pointId: 'pt15', label: 'R6' },
    ]},
    fg: { title: 'Гостей · однопостовой подрозетник', cable: 'Ввод 3×2,5 (демо)', posts: [
      { pointId: 'pt17', label: 'R7' },
    ]},
  };

  // Каталог оборудования (демо, без артикулов и производителей).
  const CATALOG = [
    { id: 'c01', kind: 'breaker',  name: 'Автоматический выключатель 1P',        params: 'C6–C63 · 6 кА · условно' },
    { id: 'c02', kind: 'breaker',  name: 'Автоматический выключатель 1P+N',      params: 'C6–C40 · 6 кА · условно' },
    { id: 'c03', kind: 'rcbo',     name: 'Дифавтомат 2P',                        params: 'C16–C32 · 30 мА · условно' },
    { id: 'c04', kind: 'rcd',      name: 'УЗО 2P',                               params: '40 A · 30 мА · условно' },
    { id: 'c05', kind: 'terminal', name: 'Клемма изолированная',                 params: '2,5 мм² · условно' },
    { id: 'c06', kind: 'terminal', name: 'Ножной клеммный зажим',                params: '4 мм² · условно' },
    { id: 'c07', kind: 'psu',      name: 'Блок питания DIN 12 В',                params: '30–120 Вт · условно' },
    { id: 'c08', kind: 'contact',  name: 'Модуль реле DIN',                      params: '16 A · условно' },
    { id: 'c09', kind: 'timer',    name: 'Модуль таймера DIN',                   params: '7 дн · условно' },
    { id: 'c10', kind: 'surge',    name: 'Устройство защиты от перенапряжений', params: 'класс II · условно' },
  ];

  // Демонстрационные замечания интерфейса (не электрический расчёт и не проверка безопасности).
  const ISSUES = [
    { id: 'iss1', sev: 'error', title: 'Г4 · не задано сечение кабеля (демо)',
      detail: 'Демонстрационное замечание: в реестре линии отсутствуют данные о кабеле. Не является электрическим расчётом.',
      module: 'routing', routeView: 'plan', sel: { kind: 'circuit', id: 'g4' } },
    { id: 'iss2', sev: 'warn', title: 'ЩО-2 · не назначены группы потребителей (демо)',
      detail: 'Демонстрационное замечание: у аппаратов ЩО-2 не заполнены связи с группами.',
      module: 'panel', sel: { kind: 'panel', id: 'p2' } },
    { id: 'iss3', sev: 'warn', title: 'Розетка R3 · высота установки не подтверждена (демо)',
      detail: 'Демонстрационное замечание: высота 300 мм показана условно и требует проверки по заданию.',
      module: 'points', subview: 'wall', floorId: 'f1', sel: { kind: 'point', id: 'pt05' } },
    { id: 'iss4', sev: 'warn', title: '3D-модель · упрощённая геометрия (демо)',
      detail: 'Изометрическая схема не является BIM-моделью и не содержит полной геометрии здания.',
      module: 'model3d', sel: { kind: 'floor', id: 'f1' } },
  ];

  const LAYER_DEFS = [
    { id: 'labels', label: 'Подписи и обозначения', hint: 'Названия помещений, точек, аппаратов и линий' },
    { id: 'dimensions', label: 'Размерные привязки', hint: 'Высоты и габариты (условные, демо)' },
    { id: 'wires', label: 'Проводники и расключение', hint: 'L / N / PE на щите, развёртке и в подрозетнике' },
    { id: 'routes', label: 'Трассы на плане', hint: 'Условные линии групп на плане этажа' },
    { id: 'issues', label: 'Маркеры замечаний', hint: 'Точки демонстрационных ошибок и предупреждений' },
  ];

  const state = {
    project: { id: 'demo-house', name: 'Загородный дом «Сосны»', note: 'Демонстрационный проект' },
  };

  return { KINDS, CATALOG_GROUPS, FLOORS, POINTS, CIRCUITS, PANELS, BUILDINGS, WALLS, BOXES, CATALOG, ISSUES, LAYER_DEFS, state };
})();
