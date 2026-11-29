---
id: REQ-200
title: Pages look as approved
status: in-scope
journey: Login, Register, Contact
---

## Acceptance criteria (EARS)
- **AC1:** THE SYSTEM SHALL render the Login, Register and Contact pages so that each matches its approved screenshot at a 1280×720 viewport.
- **AC2:** WHEN the look of a page changes THE SYSTEM SHALL NOT have its approved screenshot replaced unless the change is approved by the project owner (the `visual-approved` label on the pull request).

## Notes
- "Match" means within Playwright's default screenshot tolerance, with animations disabled and the clock fixed. The chat and live-activity widgets are masked: they are third-party style overlays, not part of the page.
- Approved screenshots are taken on the Linux CI runner by the `visual-baselines` workflow. Visual checks run only there (`PW_VISUAL=1`).
