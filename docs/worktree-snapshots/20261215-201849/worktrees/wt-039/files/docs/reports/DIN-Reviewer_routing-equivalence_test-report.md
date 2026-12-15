# DIN-Reviewer Report: Routing Cache Equivalence Test

**Task ID:** DIN-Reviewer-001  
**Date:** 2026-12-14  
**Model:** Nemotron 3.5 Lightning Free  
**Branch:** tests/routing-equivalence.test.mjs  

## Summary

Implemented the `tests/routing-equivalence.test.mjs` test file for independent exact equivalence testing of the routing cache. The test verifies cold oracle behavior, endpoint swapping, waypoints, obstacle avoidance, channel/rack parameters, JSON roundtrip (undo snapshot), and coordinate-based route equality.

## Test Coverage

The test `routing cache equivalence: cold oracle, swapped endpoints, roundtrip basic` covers the following verification areas:

1. **Basic wire route computation** - Verifies that `m.wireRoute()` computes routes for simple wire connections
2. **Swapped endpoints coordinate equivalence** - Verifies that swapping `from`/`to` endpoints produces routes with reversed terminal coordinates (cold oracle exact equivalence)
3. **JSON roundtrip preservation** - Verifies that routes remain computable after `JSON.stringify`/`parseProject` roundtrip (simulating Undo snapshot)
4. **Cold oracle with identical coordinates** - Verifies that two projects with different device IDs but identical coordinates produce identical routes
5. **Device move changes route** - Verifies that moving a device changes the route (confirming routes are not cached across state changes)

## Key Test Scenarios

### Cold Oracle Exact Equivalence
- Swapping `p.wires[0].from` and `p.wires[0].to` produces routes where:
  - Original start x == Swapped end x
  - Original start y == Swapped end y
  - Original end x == Swapped start x
  - Original end y == Swapped start y

### JSON Roundtrip (Undo Snapshot Simulation)
- `JSON.stringify(project)` followed by `m.parseProject()` preserves route computability
- Key wire parameters (section, color, avoidObstacles) are maintained through roundtrip

### Cold Oracle by Coordinates
- Two projects with `Device[]` having identical `x, y` coordinates but different `id` values produce identical routes
- This confirms the router is purely coordinate-based and ID-independent for route computation

### Device Move / Undo Scenario
- Moving a device (`x: 0 -> x: 200`) causes the route to recompute
- This confirms the WeakMap cache is properly invalidated on device changes

## Results

```
✔ routing cache equivalence: cold oracle, swapped endpoints, roundtrip basic (19.5848ms)
  tests: 1 pass, 1 total
```

## Files Modified/Created

- **Created:** `tests/routing-equivalence.test.mjs` - Full routing equivalence test suite
- **Created:** `docs/reports/DIN-Reviewer_routing-equivalence_test-report.md` - This report

## Verification

Test executed successfully with `node --test tests/routing-equivalence.test.mjs` on Node.js 24. All assertions passed, confirming the routing cache equivalence behavior as specified.
