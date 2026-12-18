/* ALPHA8-UX-B · Демонстрационные данные прототипа.
   ВЫМОШЛЕННЫЕ ДАННЫЕ: не являются проверенным электротехническим проектом,
   не содержат подтверждённых SKU каталогов производителей.
   Все обозначения условные. */

const Data = (() => {
  'use strict';

  // Типы оборудования (условные обозначения, без артикулов)
  const KINDS = {
    breaker:  { label: 'Автоматический выключатель', short: 'QF',  color: 'var(--kind-breaker)' },
    rcbo:     { label: 'Дифференциальный автомат',   short: 'QFΔ', color: 'var(--kind-rcd)' },
    rcd:      { label: 'УЗО',                        short: 'УЗО', color: 'var(--kind-rcd)' },
    terminal: { label: 'Клемма',                     short: 'TK',  color: 'var(--kind-terminal)' },
    psu:      { label: 'Блок питания 12 В',          short: 'PSU', color: 'var(--kind-psu)' },
    contact:  { label: 'Модуль реле/контактор',      short: 'KM',  color: 'var(--kind-auto)' },
    timer:    { label: 'Модуль таймера',             short: 'TS',  color: 'var(--kind-auto)' },
    surge:    { label: 'УЗИП',                       short: 'UZIP', color: 'var(--kind-auto)' },
  };

  // Помещения этажей (координаты в системе SVG-планов, умовные)
  const FLOORS = {
    f1: {
      id: 'f1', name: 'Этаж 1', w: 680, h: 440,
      rooms: [
        { id: 'r11', name: 'Прихожая',       x: 20,  y: 20,  w: 160, h: 150 },
        { id: 'r12', name: 'Кухня-столовая', x: 180, y: 20,  w: 280, h: 190 },
        { id: 'r13', name: 'Гостиная',       x: 460, y: 20,  w: 200, h: 190 },
        { id: 'r14', name: 'Санузел 1',      x: 20,  y: 170, w: 160, h: 130 },
        { id: 'r15', name: 'Котельная',      x: 20,  y: 300, w: 160, h: 120 },
        { id: 'r16', name: 'Кладовая',       x: 180, y: 210, w: 140, h: 110 },
        { id: 'r17', name: 'Терраса',        x: 460, y: 210, w: 200, h: 210, outdoor: true },
      ],
    },
    f2: {
      id: 'f2', name: 'Этаж 2', w: 680, h: 440,
      rooms: [
        { id: 'r21', name: 'Спальня 1',  x: 20,  y: 20,  w: 220, h: 190 },
        { id: 'r22', name: 'Спальня 2',  x: 240, y: 20,  w: 220, h: 190 },
        { id: 'r23', name: 'Санузел 2',  x: 460, y: 20,  w: 200, h: 130 },
        { id: 'r24', name: 'Кладовая',   x: 460, y: 150, w: 200, h: 130 },
        { id: 'r25', name: 'Холл',       x: 20,  y: 210, w: 440, h: 210 },
      ],
    },
    fg: {
      id: 'fg', name: 'Этаж 1 (гостевой)', w: 680, h: 300,
      rooms: [
        { id: 'rg1', name: 'Гостиная',   x: 20,  y: 20, w: 300, h: 260 },
        { id: 'rg2', name: 'Кухня',      x: 320, y: 20, w: 200, h: 130 },
        { id: 'rg3', name: 'Санузел',    x: 320, y: 150, w: 200, h: 130 },
        { id: 'rg4', name: 'Спальня',    x: 520, y: 20, w: 140, h: 260 },
      ],
    },
  };

  // Электроточки (уместные координаты внутри помещений)
  const POINTS = [
    { id: 'pt01', name: 'Выключатель S1 · свет прихожей', kind: 'switch', floorId: 'f1', x: 60,  y: 60,  circuit: 'g1' },
    { id: 'pt02', name: 'Лампа L1 · прихожая',            kind: 'lamp',   floorId: 'f1', x: 120, y: 120, circuit: 'g1' },
    { id: 'pt03', name: 'Розетка R1 · кухня',             kind: 'socket', floorId: 'f1', x: 220, y: 60,  circuit: 'g2' },
    { id: 'pt04', name: 'Розетка R2 · кухня',             kind: 'socket', floorId: 'f1', x: 300, y: 60,  circuit: 'g2' },
    { id: 'pt05', name: 'Розетка R3 · столешница',        kind: 'socket', floorId: 'f1', x: 380, y: 60,  circuit: 'g2' },
    { id: 'pt06', name: 'Лампа L2 · кухня-столовая',      kind: 'lamp',   floorId: 'f1', x: 300, y: 150, circuit: 'g1' },
    { id: 'pt07', name: 'Лампа L3 · гостиная',            kind: 'lamp',   floorId: 'f1', x: 560, y: 80,  circuit: 'g1' },
    { id: 'pt08', name: 'Выключатель S2 · свет гостиной', kind: 'switch', floorId: 'f1', x: 490, y: 60, circuit: 'g1' },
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

  // Группы (шлейфы)
  const CIRCUITS = [
    { id: 'g1',  name: 'Г1 · Освещение этажа 1',        panelId: 'p1', fromDev: 'd03', points: ['pt01','pt02','pt06','pt07','pt08'] },
    { id: 'g2',  name: 'Г2 · Розетки кухни',            panelId: 'p1', fromDev: 'd04', points: ['pt03','pt04','pt05'] },
    { id: 'g3',  name: 'Г3 · Освещение этажа 2',        panelId: 'p1', fromDev: 'd05', points: ['pt11','pt12','pt13'] },
    { id: 'g4',  name: 'Г4 · Розетки спален',           panelId: 'p1', fromDev: 'd06', points: ['pt14','pt15'] },
    { id: 'g5',  name: 'Г5 · Влажные помещения (УЗО)',  panelId: 'p1', fromDev: 'd08', points: ['pt09','pt10','pt16'] },
    { id: 'gg1', name: 'ГГ1 · Освещение и розетки',     panelId: 'p3', fromDev: 'dg2', points: ['pt17','pt18'] },
  ];

  // Щиты и DIN-рейки. moduleWidth — в модулях (1 модуль = 17,5 мм условно)
  const PANELS = {
    p1: {
      id: 'p1', name: 'ГРЩ-1', kind: 'Главный распределительный щит', buildingId: 'b1',
      rails: [
        { id: 'pr1', name: 'Рейка 1 · ввод и защита', slots: 18, devices: [
          { id: 'd01', kind: 'surge',    name: 'УЗИП класс II',        params: '2P · 40 кА (демо)',  mw: 2 },
          { id: 'd02', kind: 'breaker',  name: 'Вводной выключатель', params: '2P · C40 · 6 кА (демо)', mw: 2 },
          { id: 'd03', kind: 'breaker',  name: 'Г1 · свет эт.1',       params: '1P · C10 · 6 кА (демо)', mw: 1, circuit: 'g1' },
          { id: 'd04', kind: 'breaker',  name: 'Г2 · розетки кухни',  params: '1P+N · C16 · 6 кА (демо)', mw: 2, circuit: 'g2' },
          { id: 'd05', kind: 'breaker',  name: 'Г3 · свет эт.2',      params: '1P · C10 · 6 кА (демо)', mw: 1, circuit: 'g3' },
          { id: 'd06', kind: 'breaker',  name: 'Г4 · розетки спален', params: '1P+N · C16 · 6 кА (демо)', mw: 2, circuit: 'g4' },
        ]},
        { id: 'pr2', name: 'Рейка 2 · группы и УЗО', slots: 18, devices: [
          { id: 'd07', kind: 'rcd',      name: 'УЗО групповое',        params: '2P · 40 A · 30 мА (демо)', mw: 2 },
          { id: 'd08', kind: 'rcbo',     name: 'Г5 · влажные пом.',    params: '2P · C16 · 30 мА (демо)', mw: 2, circuit: 'g5' },
          { id: 'd09', kind: 'breaker',  name: 'Г6 · котёл',           params: '1P · C10 · 6 кА (демо)', mw: 1 },
          { id: 'd10', kind: 'breaker',  name: 'Г7 · запас',           params: '1P · C16 · 6 кА (демо)', mw: 1 },
          { id: 'd11', kind: 'terminal', name: 'Клеммная группа N',    params: 'N-шина · 8 од. (демо)',   mw: 2 },
          { id: 'd12', kind: 'terminal', name: 'Клеммная группа PE',   params: 'PE-шина · 8 од. (демо)',  mw: 2 },
        ]},
        { id: 'pr3', name: 'Рейка 3 · слаботочные и автоматика', slots: 12, devices: [
          { id: 'd13', kind: 'psu',      name: 'Блок питания 12 В',    params: '60 Вт · DIN (демо)',   mw: 2 },
          { id: 'd14', kind: 'contact',  name: 'Реле контура котла',   params: '2NC · DIN (демо)',     mw: 1 },
          { id: 'd15', kind: 'timer',    name: 'Таймер освещения',     params: '7 дн · DIN (демо)',    mw: 1 },
          { id: 'd16', kind: 'terminal', name: 'Клеммы связи',         params: '2 од. (демо)',         mw: 1 },
        ]},
      ],
    },
    p2: {
      id: 'p2', name: 'ЩО-2', kind: 'Щит освещения', buildingId: 'b1',
      rails: [
        { id: 'pr4', name: 'Рейка 1 · освещение', slots: 12, devices: [
          { id: 'd21', kind: 'breaker', name: 'Ввод ЩО-2',      params: '2P · C25 (демо)', mw: 2 },
          { id: 'd22', kind: 'breaker', name: 'Г8 · свет 1 эт.', params: '1P · C10 (демо)', mw: 1 },
          { id: 'd23', kind: 'breaker', name: 'Г9 · свет 2 эт.', params: '1P · C10 (демо)', mw: 1 },
          { id: 'd24', kind: 'breaker', name: 'Г10 · терраса',   params: '1P · C10 (демо)', mw: 1 },
          { id: 'd25', kind: 'terminal', name: 'Клеммы N',       params: '4 од. (демо)',    mw: 1 },
        ]},
      ],
    },
    p3: {
      id: 'p3', name: 'ГРЩ-Г1', kind: 'Щит гостевого дома', buildingId: 'b2',
      rails: [
        { id: 'pr5', name: 'Рейка 1', slots: 12, devices: [
          { id: 'dg1', kind: 'breaker', name: 'Вводной выключатель', params: '2P · C25 (демо)', mw: 2 },
          { id: 'dg2', kind: 'rcbo',    name: 'ГГ1 · группа',        params: '2P · C16 · 30 мА (демо)', mw: 2, circuit: 'gg1' },
          { id: 'dg3', kind: 'terminal', name: 'Клеммы N/PE',        params: '4 од. (демо)',    mw: 1 },
        ]},
      ],
    },
  };

  const BUILDINGS = [
    { id: 'b1', name: 'Жилой дом', floors: ['f1', 'f2'], panels: ['p1', 'p2'] },
    { id: 'b2', name: 'Гостевой дом', floors: ['fg'], panels: ['p3'] },
  ];

  // Каталог оборудования (демо, без артикулов)
  const CATALOG = [
    { id: 'c01', kind: 'breaker',  name: 'Автоматический выключатель 1P',      params: 'C6–C63 · 6 кА · условно' },
    { id: 'c02', kind: 'breaker',  name: 'Автоматический выключатель 1P+N',   params: 'C6–C40 · 6 кА · условно' },
    { id: 'c03', kind: 'rcbo',     name: 'Дифавтомат 2P',                     params: 'C16–C32 · 30 мА · условно' },
    { id: 'c04', kind: 'rcd',      name: 'УЗО 2P',                            params: '40 A · 30 мА · условно' },
    { id: 'c05', kind: 'terminal', name: 'Клемма изолированная',              params: '2,5 мм² · условно' },
    { id: 'c06', kind: 'terminal', name: 'Ножной клеммный зажим',             params: '4 мм² · условно' },
    { id: 'c07', kind: 'psu',      name: 'Блок питания DIN 12 В',             params: '30–120 Вт · условно' },
    { id: 'c08', kind: 'contact',  name: 'Модуль реле DIN',                   params: '16 A · условно' },
    { id: 'c09', kind: 'timer',    name: 'Модуль таймера DIN',                params: '7 дн · условно' },
    { id: 'c10', kind: 'surge',    name: 'Устройство защиты от перенапряжений', params: 'класс II · условно' },
  ];

  // Пример трассировки: от ГРЩ-1 к точкам этажа 1 (уморная схема)
  const ROUTE = {
    id: 'rt1', name: 'Трасса ГРЩ-1 → розетки кухни',
    segments: [
      { from: 'ГРЩ-1', to: 'КЖ-1 (кухня)', cable: 'Кабель 3×2,5 мм² (демо)', kind: 'power' },
      { from: 'КЖ-1', to: 'Розетка R1', cable: 'Кабель 3×2,5 мм² (демо)', kind: 'power' },
      { from: 'КЖ-1', to: 'Розетка R2', cable: 'Кабель 3×2,5 мм² (демо)', kind: 'power' },
      { from: 'КЖ-1', to: 'Розетка R3', cable: 'Кабель 3×2,5 мм² (демо)', kind: 'power' },
    ],
  };

  const state = {
    project: { id: 'demo-house', name: 'Загородный дом «Сосны»', note: 'Демонстрационный проект' },
  };

  return { KINDS, FLOORS, POINTS, CIRCUITS, PANELS, BUILDINGS, CATALOG, ROUTE, state };
})();