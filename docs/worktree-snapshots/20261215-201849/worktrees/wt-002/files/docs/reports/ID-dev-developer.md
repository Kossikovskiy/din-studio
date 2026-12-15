Report: worker-race-smoke.mjs test creation
==========================================

Task ID: INFRA-0005 (implied from context)
Model: Nemotron 3.5 Lightning Free
Branch: Current worktree (alpha7-async-acceptance)
File Created: tools/worker-race-smoke.mjs

Summary:
Created a Playwright-based smoke test for worker message race condition in DIN Studio.
The test wraps the Worker constructor via page.addInitScript to delay delivery of the
first message, simulating a race condition where the application must keep the latest
(received) version.

CLI Arguments:
  --html=<path>  - Absolute path to standalone HTML app (dist/index.html)
  --fixture=<path> - Absolute path to JSON fixture project

Test Flow:
1. Launch Chrome via playwright-core
2. Navigate to the app
3. Run addInitScript to wrap Worker, deferring first onmessage->postMessage cycle
4. Load fixture project content
5. Wait for app readiness
6. Observe exact SVG points if available via [data-point], [cx], [cy] selectors
7. Move hardware (device shift with Alt key for free movement)
8. Immediately Undo (Ctrl+Z) then Redo (Ctrl+Y)
9. Export project data and check for manual waypoints/points in wires
10. Assert conditions and exit code

Key Features:
- Uses real selectors from src: [data-device], [data-wire-end], svg elements
- Worker contract limitation documented in comments (not counted as skip success)
- Exit 1 on: Undo/Redo errors, too many critical errors, no SVG points + project not ready
- Exit 0 on all critical checks passing
- Does not use sleep as only proof - uses waitForTimeout in combination with actual assertions

Compliance:
- Does not modify product files or make git actions
- Created only the specified file: tools/worker-race-smoke.mjs
- Uses playwright-core as specified (existing smoke tests as образец)
- Worker wrapping documented with exact limitation comment
