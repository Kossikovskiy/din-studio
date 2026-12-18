/* ALPHA8-UX-E · Демонстрационные данные: крупный шкаф автоматики.
   ВЫМЫШЛЕННЫЕ ДАННЫЕ: условные артикулы и параметры, не подтверждённые SKU,
   не являются проверенным электротехническим проектом. */

const Data = (() => {
  'use strict';

  const KINDS = {
    breaker:  { label: 'Автоматический выключатель', short: 'QF',  color: 'var(--kind-breaker)' },
    rcbo:     { label: 'Дифференциальный автомат',   short: 'QFΔ', color: 'var(--kind-rcd)' },
    rcd:      { label: 'УЗО',                        short: 'УЗО', color: 'var(--kind-rcd)' },
    terminal: { label: 'Клемма / шина',              short: 'XT',  color: 'var(--kind-terminal)' },
    psu:      { label: 'Блок питания',               short: 'PSU', color: 'var(--kind-psu)' },
    contact:  { label: 'Реле / контактор',           short: 'KM',  color: 'var(--kind-auto)' },
    timer:    { label: 'Модуль таймера',             short: 'KT',  color: 'var(--kind-auto)' },
    surge:    { label: 'УЗИП',                       short: 'SPD', color: 'var(--kind-auto)' },
    plc:      { label: 'Модуль автоматики (ПЛК)',    short: 'ПЛК', color: 'var(--kind-plc)' },
  };

  // Шины и проводники (условные цвета, демо).
  const WIRE = {
    L1: '#8A4B23', L2: '#5B4A8A', L3: '#2F6B4F',
    N: '#2C63A8', PE: '#4E7A3A',
  };

  // Шкафы. slots — ёмкость рейки в DIN-модулях; mw — ширина аппарата.
  const CABINETS = {
    sha120: {
      id: 'sha120', name: 'ША-120', kind: 'Шкаф автоматики', note: '120 DIN-модулей',
      rails: [
        { id: 'r1', name: 'Рейка 1 · ввод и защита от перенапряжений', slots: 18, wiring: 'bus', devices: [
          { id: 'q01', ref: 'QF1',  kind: 'breaker',  name: 'Вводной выключатель',        params: '4P · C63 · 6 кА (демо)',  mw: 4, pole: 4, circuit: 'c-in' },
          { id: 'q02', ref: 'SPD1', kind: 'surge',    name: 'УЗИП класс I+II, фаза L1',   params: '1P + N · 40 кА (демо)',   mw: 2 },
          { id: 'q03', ref: 'SPD2', kind: 'surge',    name: 'УЗИП класс I+II, фаза L2/L3', params: '2P + N · 40 кА (демо)', mw: 2 },
          { id: 'q04', ref: 'QF2',  kind: 'breaker',  name: 'Ввод цепи управления',       params: '2P · C16 · 6 кА (демо)',  mw: 2, pole: 2, circuit: 'c-ctrl' },
          { id: 'x01', ref: 'XT-N', kind: 'terminal', name: 'Клемма N вводная',           params: 'N-шина · 4 од. (демо)',   mw: 2, bus: 'N' },
          { id: 'x02', ref: 'XT-PE',kind: 'terminal', name: 'Клемма PE вводная',          params: 'PE-шина · 6 од. (демо)',  mw: 2, bus: 'PE' },
        ]},
        { id: 'r2', name: 'Рейка 2 · группы освещения', slots: 24, wiring: 'comb', devices: [
          { id: 'q10', ref: 'QF10', kind: 'breaker', name: 'Г1 · свет, коридор 1 эт.',   params: '1P · C10 · 6 кА (демо)',  mw: 1, pole: 1, circuit: 'g1',  phase: 'L1' },
          { id: 'q11', ref: 'QF11', kind: 'breaker', name: 'Г2 · свет, коридор 2 эт.',   params: '1P · C10 · 6 кА (демо)',  mw: 1, pole: 1, circuit: 'g2',  phase: 'L1' },
          { id: 'q12', ref: 'QF12', kind: 'breaker', name: 'Г3 · свет, офис 1',           params: '1P · C10 · 6 кА (демо)',  mw: 1, pole: 1, circuit: 'g3',  phase: 'L1' },
          { id: 'q13', ref: 'QF13', kind: 'breaker', name: 'Г4 · свет, офис 2',           params: '1P · C10 · 6 кА (демо)',  mw: 1, pole: 1, circuit: 'g4',  phase: 'L1' },
          { id: 'q14', ref: 'QF14', kind: 'breaker', name: 'Г5 · свет, склад',            params: '1P · C10 · 6 кА (демо)',  mw: 1, pole: 1, circuit: 'g5',  phase: 'L1' },
          { id: 'q15', ref: 'QF15', kind: 'breaker', name: 'Г6 · аварийное освещение',   params: '1P · C10 · 6 кА (демо)',  mw: 1, pole: 1, circuit: 'g6',  phase: 'L1' },
          { id: 'q16', ref: 'QF16', kind: 'breaker', name: 'Г7 · наружное освещение',    params: '1P · C10 · 6 кА (демо)',  mw: 1, pole: 1, circuit: 'g7',  phase: 'L2' },
          { id: 'q17', ref: 'QF17', kind: 'breaker', name: 'Г8 · вентиляция',             params: '1P · C10 · 6 кА (демо)',  mw: 1, pole: 1, circuit: 'g8',  phase: 'L2' },
          { id: 'q18', ref: 'QF18', kind: 'breaker', name: 'Г9 · подсветка фасада',       params: '1P · C10 · 6 кА (демо)',  mw: 1, pole: 1, circuit: 'g9',  phase: 'L2' },
          { id: 'q19', ref: 'QF19', kind: 'breaker', name: 'Г10 · резерв',                params: '1P · C10 · 6 кА (демо)',  mw: 1, pole: 1 },
          { id: 'q20', ref: 'QF20', kind: 'breaker', name: 'Г11 · розетки АРМ',           params: '1P+N · C16 · 6 кА (демо)', mw: 2, pole: 2, circuit: 'g11', phase: 'L2' },
          { id: 'q21', ref: 'QF21', kind: 'breaker', name: 'Г12 · розетки серверной',     params: '1P+N · C16 · 6 кА (демо)', mw: 2, pole: 2, circuit: 'g12', phase: 'L3' },
          { id: 'q22', ref: 'QF22', kind: 'breaker', name: 'Г13 · резерв',                params: '1P+N · C16 · 6 кА (демо)', mw: 2, pole: 2 },
          { id: 'q23', ref: 'QF23', kind: 'breaker', name: 'Г14 · резерв',                params: '1P+N · C16 · 6 кА (демо)', mw: 2, pole: 2 },
          { id: 'q24', ref: 'QF24', kind: 'breaker', name: 'Г15 · резерв',                params: '1P+N · C16 · 6 кА (демо)', mw: 2, pole: 2 },
        ]},
        { id: 'r3', name: 'Рейка 3 · силовые группы (УЗО-защищённые)', slots: 24, wiring: 'comb', devices: [
          { id: 'q30', ref: 'QF30', kind: 'rcbo', name: 'Г16 · розетки, кабинет',      params: '2P · C16 · 30 мА (демо)', mw: 2, pole: 2, circuit: 'g16', phase: 'L1' },
          { id: 'q31', ref: 'QF31', kind: 'rcbo', name: 'Г17 · розетки, переговорная', params: '2P · C16 · 30 мА (демо)', mw: 2, pole: 2, circuit: 'g17', phase: 'L1' },
          { id: 'q32', ref: 'QF32', kind: 'rcbo', name: 'Г18 · водонагреватель',       params: '2P · C16 · 30 мА (демо)', mw: 2, pole: 2, circuit: 'g18', phase: 'L1' },
          { id: 'q33', ref: 'QF33', kind: 'rcbo', name: 'Г19 · кухня tech',            params: '2P · C16 · 30 мА (демо)', mw: 2, pole: 2, circuit: 'g19', phase: 'L2' },
          { id: 'q34', ref: 'QF34', kind: 'rcbo', name: 'Г20 · розетки, холл',         params: '2P · C16 · 30 мА (демо)', mw: 2, pole: 2, circuit: 'g20', phase: 'L2' },
          { id: 'q35', ref: 'QF35', kind: 'rcbo', name: 'Г21 · конвекторы',            params: '2P · C25 · 30 мА (демо)', mw: 2, pole: 2, circuit: 'g21', phase: 'L3' },
          { id: 'q36', ref: 'QF36', kind: 'rcbo', name: 'Г22 · насосы',                params: '2P · C16 · 30 мА (демо)', mw: 2, pole: 2, circuit: 'g22', phase: 'L3' },
          { id: 'q37', ref: 'QF37', kind: 'rcbo', name: 'Г23 · запас',                 params: '2P · C16 · 30 мА (демо)', mw: 2, pole: 2 },
          { id: 'q38', ref: 'QF38', kind: 'rcbo', name: 'Г24 · запас',                 params: '2P · C16 · 30 мА (демо)', mw: 2, pole: 2 },
          { id: 'q39', ref: 'QF39', kind: 'rcbo', name: 'Г25 · запас',                 params: '2P · C25 · 30 мА (демо)', mw: 2, pole: 2 },
          { id: 'q40', ref: 'QF40', kind: 'rcbo', name: 'Г26 · запас',                 params: '2P · C25 · 30 мА (демо)', mw: 2, pole: 2 },
          { id: 'q41', ref: 'QF41', kind: 'rcbo', name: 'Г27 · запас',                 params: '2P · C16 · 30 мА (демо)', mw: 2, pole: 2 },
        ]},
        { id: 'r4', name: 'Рейка 4 · групповые УЗО', slots: 12, wiring: 'bus', devices: [
          { id: 'u01', ref: 'QFU1', kind: 'rcd', name: 'УЗО группы L1',   params: '2P · 40 A · 30 мА (демо)', mw: 2, pole: 2, phase: 'L1' },
          { id: 'u02', ref: 'QFU2', kind: 'rcd', name: 'УЗО группы L2',   params: '2P · 40 A · 30 мА (демо)', mw: 2, pole: 2, phase: 'L2' },
          { id: 'u03', ref: 'QFU3', kind: 'rcd', name: 'УЗО группы L3',   params: '2P · 40 A · 30 мА (демо)', mw: 2, pole: 2, phase: 'L3' },
          { id: 'u04', ref: 'QFU4', kind: 'rcd', name: 'УЗО вводное 4P',  params: '4P · 40 A · 100 мА (демо)', mw: 4, pole: 4, phase: 'L' },
        ]},
        { id: 'r5', name: 'Рейка 5 · питание и автоматика', slots: 24, wiring: 'none', devices: [
          { id: 'p01', ref: 'PSU1', kind: 'psu',     name: 'Блок питания 24 В',   params: '120 Вт · DIN (демо)',  mw: 4 },
          { id: 'p02', ref: 'PSU2', kind: 'psu',     name: 'Блок питания 12 В',   params: '60 Вт · DIN (демо)',   mw: 4 },
          { id: 'k01', ref: 'KM1',  kind: 'contact', name: 'Контактор ввода',     params: '3P · 25 A (демо)',     mw: 2, pole: 3 },
          { id: 'k02', ref: 'KM2',  kind: 'contact', name: 'Контактор насоса',    params: '3P · 16 A (демо)',     mw: 2, pole: 3 },
          { id: 'k03', ref: 'KA1',  kind: 'contact', name: 'Реле промежуточное',   params: '2CO · DIN (демо)',     mw: 1 },
          { id: 'k04', ref: 'KA2',  kind: 'contact', name: 'Реле промежуточное',   params: '2CO · DIN (демо)',     mw: 1 },
          { id: 'k05', ref: 'KA3',  kind: 'contact', name: 'Реле контроля сети',   params: '3 фазы (демо)',        mw: 1 },
          { id: 'k06', ref: 'KA4',  kind: 'contact', name: 'Реле аварии',          params: '1CO · DIN (демо)',     mw: 1 },
          { id: 't01', ref: 'KT1',  kind: 'timer',   name: 'Таймер расписания',    params: '7 дней · DIN (демо)',  mw: 1 },
          { id: 'm01', ref: 'CPU',  kind: 'plc',     name: 'Контроллер (ЦПУ)',     params: '16 DI / 12 DO (демо)', mw: 6 },
          { id: 'm02', ref: 'DO16', kind: 'plc',     name: 'Модуль дискретный 16DO', params: '24 В (демо)',        mw: 4 },
        ]},
        { id: 'r6', name: 'Рейка 6 · клеммы и запас', slots: 18, wiring: 'none', devices: [
          { id: 'x10', ref: 'XT-N1', kind: 'terminal', name: 'Шина N группа 1',  params: 'N-шина · 8 од. (демо)',  mw: 2, bus: 'N' },
          { id: 'x11', ref: 'XT-N2', kind: 'terminal', name: 'Шина N группа 2',  params: 'N-шина · 8 од. (демо)',  mw: 2, bus: 'N' },
          { id: 'x12', ref: 'XT-PE1',kind: 'terminal', name: 'Шина PE',          params: 'PE-шина · 12 од. (демо)', mw: 2, bus: 'PE' },
          { id: 'x13', ref: 'XT-C1', kind: 'cross',    name: 'Кросс-модуль 1',   params: '4-полюсный (демо)',       mw: 1, bus: 'N' },
          { id: 'x14', ref: 'XT-C2', kind: 'cross',    name: 'Кросс-модуль 2',   params: '4-полюсный (демо)',       mw: 1, bus: 'N' },
          { id: 'x15', ref: 'XT-C3', kind: 'cross',    name: 'Кросс-модуль 3',   params: '4-полюсный (демо)',       mw: 1, bus: 'PE' },
          { id: 'x16', ref: 'XT-C4', kind: 'cross',    name: 'Кросс-модуль 4',   params: '4-полюсный (демо)',       mw: 1, bus: 'PE' },
          { id: 'q50', ref: 'QF50', kind: 'breaker', name: 'Запас · автомат',    params: '1P · C16 · 6 кА (демо)',  mw: 1, pole: 1 },
          { id: 'q51', ref: 'QF51', kind: 'breaker', name: 'Запас · автомат',    params: '1P · C16 · 6 кА (демо)',  mw: 1, pole: 1 },
          { id: 'q52', ref: 'QF52', kind: 'breaker', name: 'Запас · автомат',    params: '1P · C16 · 6 кА (демо)',  mw: 1, pole: 1 },
          { id: 'q53', ref: 'QF53', kind: 'breaker', name: 'Запас · автомат',    params: '1P · C16 · 6 кА (демо)',  mw: 1, pole: 1 },
        ]},
      ],
    },
    vrul: {
      id: 'vrul', name: 'ВРУ-1', kind: 'Вводно-распределительное устройство', note: '18 DIN-модулей',
      rails: [
        { id: 'vr1', name: 'Рейка 1 · ввод и группы', slots: 18, wiring: 'bus', devices: [
          { id: 'v01', ref: 'QF1',  kind: 'breaker',  name: 'Вводной выключатель', params: '4P · C40 · 6 кА (демо)', mw: 4, pole: 4, circuit: 'v-in' },
          { id: 'v02', ref: 'SPD1', kind: 'surge',    name: 'УЗИП класс II',       params: '2P + N · 40 кА (демо)',  mw: 2 },
          { id: 'v10', ref: 'QF10', kind: 'breaker', name: 'Г1 · щиток этажа',    params: '1P · C16 · 6 кА (демо)',  mw: 1, pole: 1, phase: 'L1' },
          { id: 'v11', ref: 'QF11', kind: 'breaker', name: 'Г2 · щиток этажа',    params: '1P · C16 · 6 кА (демо)',  mw: 1, pole: 1, phase: 'L2' },
          { id: 'v12', ref: 'QF12', kind: 'breaker', name: 'Г3 · щиток этажа',    params: '1P · C16 · 6 кА (демо)',  mw: 1, pole: 1, phase: 'L3' },
          { id: 'v13', ref: 'QF13', kind: 'breaker', name: 'Г4 · резерв',          params: '1P · C16 · 6 кА (демо)',  mw: 1, pole: 1 },
          { id: 'v14', ref: 'XT-N', kind: 'terminal', name: 'Клемма N',            params: 'N-шина · 4 од. (демо)',   mw: 2, bus: 'N' },
          { id: 'v15', ref: 'XT-PE',kind: 'terminal', name: 'Клемма PE',           params: 'PE-шина · 6 од. (демо)',  mw: 2, bus: 'PE' },
        ]},
      ],
    },
  };

  // Линии (шлейфы). Параметры условные, демонстрационные.
  const CIRCUITS = [
    { id: 'c-in',  name: 'Ввод 125 А',            cabinet: 'sha120', fromDev: 'q01', cable: '4×25 (демо)',  len: 6,  load: 27.5, phase: 'L1-L2-L3' },
    { id: 'c-ctrl',name: 'Цепь управления 24 В',  cabinet: 'sha120', fromDev: 'q04', cable: '2×1,5 (демо)', len: 12, load: 0.3, phase: 'L1' },
    { id: 'g1', name: 'Г1 · свет, коридор 1 эт.', cabinet: 'sha120', fromDev: 'q10', points: [], cable: '3×1,5 (демо)', len: 22, load: 0.6, phase: 'L1' },
    { id: 'g2', name: 'Г2 · свет, коридор 2 эт.', cabinet: 'sha120', fromDev: 'q11', points: [], cable: '3×1,5 (демо)', len: 20, load: 0.5, phase: 'L1' },
    { id: 'g3', name: 'Г3 · свет, офис 1',        cabinet: 'sha120', fromDev: 'q12', points: [], cable: '3×1,5 (демо)', len: 18, load: 0.7, phase: 'L1' },
    { id: 'g4', name: 'Г4 · свет, офис 2',        cabinet: 'sha120', fromDev: 'q13', points: [], cable: '3×1,5 (демо)', len: 17, load: 0.6, phase: 'L1' },
    { id: 'g5', name: 'Г5 · свет, склад',         cabinet: 'sha120', fromDev: 'q14', points: [], cable: '3×1,5 (демо)', len: 25, load: 0.9, phase: 'L1' },
    { id: 'g6', name: 'Г6 · аварийное освещение', cabinet: 'sha120', fromDev: 'q15', points: [], cable: '3×1,5 (демо)', len: 14, load: 0.4, phase: 'L1' },
    { id: 'g7', name: 'Г7 · наружное освещение', cabinet: 'sha120', fromDev: 'q16', points: [], cable: '3×1,5 (демо)', len: 30, load: 0.8, phase: 'L2' },
    { id: 'g8', name: 'Г8 · вентиляция',          cabinet: 'sha120', fromDev: 'q17', points: [], cable: '3×1,5 (демо)', len: 16, load: 1.1, phase: 'L2' },
    { id: 'g9', name: 'Г9 · подсветка фасада',    cabinet: 'sha120', fromDev: 'q18', points: [], cable: '3×1,5 (демо)', len: 28, load: 0.5, phase: 'L2' },
    { id: 'g11', name: 'Г11 · розетки АРМ',       cabinet: 'sha120', fromDev: 'q20', points: [], cable: '3×2,5 (демо)', len: 12, load: 1.8, phase: 'L2' },
    { id: 'g12', name: 'Г12 · розетки серверной', cabinet: 'sha120', fromDev: 'q21', points: [], cable: '3×2,5 (демо)', len: 10, load: 2.4, phase: 'L3' },
    { id: 'g16', name: 'Г16 · розетки, кабинет',  cabinet: 'sha120', fromDev: 'q30', points: [], cable: '3×2,5 (демо)', len: 15, load: 1.6, phase: 'L1' },
    { id: 'g17', name: 'Г17 · розетки, переговорная', cabinet: 'sha120', fromDev: 'q31', points: [], cable: '3×2,5 (демо)', len: 13, load: 1.4, phase: 'L1' },
    { id: 'g18', name: 'Г18 · водонагреватель',   cabinet: 'sha120', fromDev: 'q32', points: [], cable: '3×2,5 (демо)', len: 9,  load: 2.8, phase: 'L1' },
    { id: 'g19', name: 'Г19 · кухня tech',        cabinet: 'sha120', fromDev: 'q33', points: [], cable: '3×2,5 (демо)', len: 11, load: 2.2, phase: 'L2' },
    { id: 'g20', name: 'Г20 · розетки, холл',     cabinet: 'sha120', fromDev: 'q34', points: [], cable: '3×2,5 (демо)', len: 19, load: 1.2, phase: 'L2' },
    { id: 'g21', name: 'Г21 · конвекторы',        cabinet: 'sha120', fromDev: 'q35', points: [], cable: '3×4 (демо)',  len: 8,  load: 4.6, phase: 'L3' },
    { id: 'g22', name: 'Г22 · насосы',            cabinet: 'sha120', fromDev: 'q36', points: [], cable: '3×2,5 (демо)', len: 21, load: 1.9, phase: 'L3' },
    { id: 'v-in', name: 'Ввод ВРУ-1',             cabinet: 'vrul',  fromDev: 'v01', cable: '4×16 (демо)',  len: 5,  load: 14.2, phase: 'L1-L2-L3' },
  ];

  // Каталог оборудования: условные позиции с техническими характеристиками (демо).
  const CATALOG_GROUPS = [
    { id: 'all', label: 'Все' },
    { id: 'breaker', label: 'Автоматы', kinds: ['breaker'] },
    { id: 'rcd', label: 'УЗО и дифавтоматы', kinds: ['rcd', 'rcbo'] },
    { id: 'terminal', label: 'Клеммы и кросс-модули', kinds: ['terminal', 'cross'] },
    { id: 'psu', label: 'Питание', kinds: ['psu'] },
    { id: 'auto', label: 'Реле и автоматика', kinds: ['contact', 'timer'] },
    { id: 'plc', label: 'Контроллеры и модули', kinds: ['plc'] },
    { id: 'surge', label: 'Защита от перенапряжений', kinds: ['surge'] },
  ];

  const CATALOG = [
    { id: 'c01', kind: 'breaker',  name: 'Автомат 1P C6–C63',        params: '6 кА · 1 модуль',     specs: { 'Полюсов': '1', 'Отключение': 'C', 'Ток': '6–63 А', 'Отключающая способность': '6 кА', 'Модулей': '1' } },
    { id: 'c02', kind: 'breaker',  name: 'Автомат 1P+N / 2P',        params: '6 кА · 2 модуля',     specs: { 'Полюсов': '2', 'Отключение': 'C', 'Ток': '6–40 А', 'Отключающая способность': '6 кА', 'Модулей': '2' } },
    { id: 'c03', kind: 'breaker',  name: 'Автомат 4P вводной',       params: '6 кА · 4 модуля',     specs: { 'Полюсов': '4', 'Отключение': 'C', 'Ток': '10–63 А', 'Отключающая способность': '6 кА', 'Модулей': '4' } },
    { id: 'c04', kind: 'rcbo',     name: 'Дифавтомат 2P, 30 мА',     params: 'C16–C32 · 2 модуля',  specs: { 'Полюсов': '2', 'Ток': '16–32 А', 'УЗО': '30 мА', 'Отключающая способность': '6 кА', 'Модулей': '2' } },
    { id: 'c05', kind: 'rcd',      name: 'УЗО 2P / 4P',              params: '40–63 А · 30 мА',     specs: { 'Полюсов': '2 или 4', 'Ток': '40–63 А', 'УЗО': '30 / 100 мА', 'Модулей': '2 / 4' } },
    { id: 'c06', kind: 'terminal', name: 'Шина N / PE',              params: '8–12 отверстий',      specs: { 'Исполнение': 'N или PE', 'Отверстий': '8–12', 'Модулей': '2' } },
    { id: 'c07', kind: 'cross',    name: 'Кросс-модуль 4-полюсный',  params: 'припой/винт',         specs: { 'Полюсов': '4', 'Модулей': '1' } },
    { id: 'c08', kind: 'psu',      name: 'Блок питания DIN 12/24 В', params: '60–240 Вт',           specs: { 'Выход': '12 / 24 В', 'Мощность': '60–240 Вт', 'Модулей': '2–6' } },
    { id: 'c09', kind: 'contact',  name: 'Контактор 3P',             params: '9–40 А',              specs: { 'Полюсов': '3', 'Ток': '9–40 А', 'Модулей': '2–4' } },
    { id: 'c10', kind: 'contact',  name: 'Реле промежуточное',        params: '2CO · DIN',           specs: { 'Контактов': '2CO', 'Модулей': '1' } },
    { id: 'c11', kind: 'timer',    name: 'Таймер недельный',          params: '7 дней · DIN',        specs: { 'Программа': '7 дней', 'Модулей': '1' } },
    { id: 'c12', kind: 'plc',      name: 'Контроллер 16DI/12DO',     params: '24 В · демо',         specs: { 'Дискретный вход': '16', 'Дискретный выход': '12', 'Питание': '24 В', 'Модулей': '6' } },
    { id: 'c13', kind: 'plc',      name: 'Модуль расширения 16DO',   params: '24 В · демо',         specs: { 'Дискретный выход': '16', 'Питание': '24 В', 'Модулей': '4' } },
    { id: 'c14', kind: 'surge',    name: 'УЗИП класс I+II',          params: '40 кА · 2–4 модуля',  specs: { 'Класс': 'I+II', 'Ток разряда': '40 кА', 'Модулей': '2–4' } },
  ];

  // Слои рабочего полотна.
  const LAYER_DEFS = [
    { id: 'grid', label: 'Сетка полотна', hint: 'Модульная сетка 17,5 мм (условно)' },
    { id: 'guides', label: 'Направляющие', hint: 'Границы модулей и осей реек' },
    { id: 'rulers', label: 'Линейки', hint: 'Шкала в миллиметрах по краям полотна' },
    { id: 'labels', label: 'Подписи', hint: 'Обозначения аппаратов, наконечники и маркеры' },
    { id: 'wires', label: 'Проводники', hint: 'Гребёнки, шины фаз, N/PE и отходящие линии' },
    { id: 'ducts', label: 'Каналы и короба', hint: 'Проводники сверху и снизу реек' },
  ];

  const state = {
    project: { id: 'demo-auto', name: 'Демо-объект «Промбаза»', note: 'Демонстрационный проект' },
  };

  return { KINDS, WIRE, CABINETS, CIRCUITS, CATALOG_GROUPS, CATALOG, LAYER_DEFS, state };
})();
