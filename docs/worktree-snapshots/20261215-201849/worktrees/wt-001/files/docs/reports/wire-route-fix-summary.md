# Minimal Fix Summary

## Problem
Test failing on `contactPoint undefined` due to synthesizing arbitrary `side`/`pole` values not valid for all device models (`visio-1-8414` only has pole 0).

## Fix
Changed `makeWire` → `makeValidWire` to use `p.wires[0].from`/`p.wires[0].to` references:

- **auto1**: `p.wires[0].from`, `p.wires[0].to` (forward direction)
- **auto2**: `p.wires[0].to`, `p.wires[0].from` (reverse - swap places per requirements)
- **manual**: `p.wires[0].from`, `p.wires[0].to` + explicit waypoints

## Result
All 59 tests pass. Fix is minimal, maintains project compatibility, and resolves the undefined contact error.
