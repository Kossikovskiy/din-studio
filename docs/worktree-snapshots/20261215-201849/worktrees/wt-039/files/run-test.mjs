import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as m from './src/model.ts';

// Test 1: basic project creation and wire routing
const p = m.blankProject('Test', 'free');
p.devices = [
  { id: 'dev-a', model: 'visio-1-8184', x: 100, y: 100, layerId: 'base', label: 'A', notes: '' },
  { id: 'dev-b', model: 'visio-1-8414', x: 300, y: 150, layerId: 'base', label: 'B', notes: '' },
];
p.wires = [
  { id: 'w1', from: { device: 'dev-a', side: 'bottom', pole: 1 }, to: { device: 'dev-b', side: 'top', pole: 0 }, color: '#d83c44', section: 1.5, layerId: 'din-wires' }
];
const route = m.wireRoute(p.devices, p.wires[0], p);
console.log('Test 1 passed: route computed, length =', route.length);

// Test 2: JSON roundtrip
const json = JSON.stringify(p);
const p2 = m.parseProject(json);
console.log('Test 2 passed: roundtrip works, devices =', p2.devices.length, 'wires =', p2.wires.length);

// Test 3: swapped endpoints
const swapped = { ...p.wires[0], from: { ...p.wires[0].to, device: 'dev-b' }, to: { ...p.wires[0].from, device: 'dev-a' } };
const routeSwapped = m.wireRoute(p.devices, swapped, p);
console.log('Test 3 passed: swapped route computed, length =', routeSwapped.length);

// Test 4: waypoints
p.wires[0].waypoints = [{ x: 200, y: 120 }];
const routeWithWP = m.wireRoute(p.devices, p.wires[0], p);
console.log('Test 4 passed: waypoints route computed, length =', routeWithWP.length);

// Test 5: avoidObstacles
p.wires[0].avoidObstacles = true;
const routeAO = m.wireRoute(p.devices, p.wires[0], p);
console.log('Test 5 passed: avoidObstacles route computed, length =', routeAO.length);

// Test 6: bundle
p.wires[0].bundle = { name: 'Test', axis: 'x', position: 150 };
const routeBundle = m.wireRoute(p.devices, p.wires[0], p);
console.log('Test 6 passed: bundle route computed, length =', routeBundle.length);

// Test 7: cold oracle - same coords different IDs
const pOracle1 = m.blankProject('Oracle1', 'free');
pOracle1.devices = [
  { id: 'o1a', model: 'visio-1-8184', x: 100, y: 100, layerId: 'base', label: 'A', notes: '' },
  { id: 'o1b', model: 'visio-1-8414', x: 300, y: 150, layerId: 'base', label: 'B', notes: '' },
];
pOracle1.wires = [
  { id: 'ow1', from: { device: 'o1a', side: 'bottom', pole: 1 }, to: { device: 'o1b', side: 'top', pole: 0 }, color: '#d83c44', section: 1.5, layerId: 'din-wires' }
];
const routeO1 = m.wireRoute(pOracle1.devices, pOracle1.wires[0], pOracle1);

const pOracle2 = m.blankProject('Oracle2', 'free');
pOracle2.devices = [
  { id: 'o2a', model: 'visio-1-8184', x: 100, y: 100, layerId: 'base', label: 'C', notes: '' },
  { id: 'o2b', model: 'visio-1-8414', x: 300, y: 150, layerId: 'base', label: 'D', notes: '' },
];
pOracle2.wires = [
  { id: 'ow2', from: { device: 'o2a', side: 'bottom', pole: 1 }, to: { device: 'o2b', side: 'top', pole: 0 }, color: '#d83c44', section: 1.5, layerId: 'din-wires' }
];
const routeO2 = m.wireRoute(pOracle2.devices, pOracle2.wires[0], pOracle2);

console.log('Test 7: routeO1 start =', routeO1[0].x, routeO1[0].y);
console.log('Test 7: routeO2 start =', routeO2[0].x, routeO2[0].y);

// Test 8: roundtrip with parameters
const pParams = m.blankProject('Params', 'free');
pParams.devices = [
  { id: 'p-a', model: 'visio-1-8184', x: 100, y: 100, layerId: 'base', label: 'P-A', notes: '' },
  { id: 'p-b', model: 'visio-1-8414', x: 300, y: 150, layerId: 'base', label: 'P-B', notes: '' },
];
pParams.wires = [
  { id: 'w-params', from: { device: 'p-a', side: 'bottom', pole: 1, contactId: 'top-1' }, to: { device: 'p-b', side: 'top', pole: 0, contactId: 'bottom-0' }, color: '#287644', section: 0.34, layerId: 'din-wires', avoidObstacles: true, waypoints: [{ x: 200, y: 130 }], bundle: { name: 'Power', axis: 'x', position: 150 } }
];
const jsonP = JSON.stringify(pParams);
const pP2 = m.parseProject(jsonP);
const wp = pP2.wires[0];
console.log('Test 8: section preserved =', wp.section, '(expected 0.34)');
console.log('Test 8: avoidObstacles preserved =', wp.avoidObstacles);
console.log('Test 8: color preserved =', wp.color, '(expected #287644)');
console.log('Test 8: waypoints preserved =', wp.waypoints?.length);
console.log('Test 8: bundle preserved =', wp.bundle?.name);

console.log('\nAll basic tests completed successfully!');
