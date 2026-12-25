# Mobile Feed E2E — VITAMIN.LIVE

## Current UI baseline

The current public catalog is a two-column 6:9 portrait card grid, not yet a full-screen TikTok-style vertical video player. The test suite below verifies real vertical document scrolling, touch gestures, mobile viewport overflow, feed continuity and basic responsiveness. It does not claim to validate a full-screen snap-to-video player that has not been implemented.

## Run locally

```bash
npm ci --legacy-peer-deps
npm install --no-save --package-lock=false @playwright/test
npx playwright install chromium
npm run dev -- --host 127.0.0.1
```

In another terminal:

```bash
npx playwright test --config=playwright.config.ts
```

The tests mock catalog APIs and do not require production credentials or a live video source.

## Coverage

- iPhone-sized 390×844 viewport and touch-enabled context.
- Mocked 36-item catalog for deterministic long-feed coverage.
- Vertical touch swipe advances document scroll.
- Scroll reaches the final cards without losing content.
- No horizontal page overflow at mobile width.
- Scroll completion and frame timing are measured as a diagnostic, not a strict device benchmark.
- Feed cards remain visible and actionable after repeated scrolling.

## Performance interpretation

Desktop CI emulates a mobile viewport; it cannot certify physical-device GPU smoothness. Before release, run the same scenarios on representative iOS Safari and Android Chrome devices, record median and p95 frame time, dropped frames, memory, network bytes and video-start latency. Use a real-device farm or manual device pass for final performance acceptance.
