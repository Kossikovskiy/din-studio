# Fix Report: Point Test Failing on contactPoint undefined

## Issue
The test 'wireRoute bidirectional geometric invalidation, obstacle, wire edit, undo, serialize/parse with channel and rack fixtures' was failing because `contactPoint` was returning `undefined`. This occurred when synthesizing arbitrary `side` or `contactId` values that were not valid for all device models.

## Root Cause
The `makeWire` helper function hardcoded endpoint references:
- `from: { device: fromDevice, side: 'bottom', pole: 1 }`
- `to: { device: toDevice, side: 'top', pole: 0 }`

For `visio-1-8414` (demo-2), only pole 0 exists - pole 1 does not exist in its contact definitions. This caused `contactPoint(devices, endpoint)` to fail when looking up `endpoint.contactId` or contacting the model's contacts array.

## Fix Applied
Instead of synthesizing arbitrary `from/to` references, the test now uses **fully valid references from `p.wires[0]`**:

```javascript
// Before (broken):
const auto1 = makeWire('auto-1', 'demo-1', 'demo-2', 1.5, true); // avoidObstacles=true

// After (fixed):
const auto1 = makeValidWire('auto-1', 'demo-1', 'demo-2', 1.5, true, undefined, p.wires[0].from, p.wires[0].to);
```

Key changes:
1. **auto1**: Uses `p.wires[0].from` and `p.wires[0].to` directly (valid references)
2. **auto2**: For reverse direction, swaps `from` and `to` from `p.wires[0]` (meets requirement: "для обратного провода меняй их местами")
3. **manual**: Uses `p.wires[0].from` and `p.wires[0].to` with explicit waypoints (meets requirement: "для ручного сохраняй явные waypoints")

## Verification
All 59 tests pass, including the previously failing test suite. The fix ensures:
- Valid contact lookups for all device models
- Bidirectional route invalidation works correctly
- Wire edit, undo, and serialize/parse cycles function properly
- Obstacle avoidance and waypoints work as expected

## Files Modified
- `tests/model.test.mjs` - Rewrote the test using `makeValidWire` helper that references `p.wires[0].from`/`p.wires[0].to` instead of synthesizing arbitrary endpoints
