# Editor parity and regression tests

For each editor change, verify the user-visible behavior in a real browser without starting Pioneer. Follow explicit user instructions about what may run.

- Use the attached Sheets app for the parity tracker. If it is missing, ask the user to attach Sheets. Never open Sheets through Computer Use.
- For a Sheets batch, read each selected row and its acceptance scenario in column H. Preserve the row, ID, decision and user comments. Keep the same ID in the Playwright test title so it can be selected with `--grep`.
- Add or extend a permanent scenario in `tests/browser/*.browser.ts` with the change. Use the editor API to prepare data or inspect a result. Exercise the interaction under test through the UI. Check undo, reopening, permissions or error states when the scenario calls for them.
- Run the relevant scenarios during development and the complete `bun run test:browser` suite before closing a batch. Fix failures, rerun the scenario and report any remaining failures or skipped checks. Keep type checking, lint, unit tests and the Pioneer build checks in the verification pass.
- Run Chromium by default. Use WebKit as a second engine for platform-sensitive input, fonts, file handling and clipboard behavior. Keep test data isolated from local credentials, user documents and the system clipboard.
- Record what actually ran and the observed outcome in Sheets. Mark a row «Готово» only after the functional check passes. Record the commit and completion date. Leave unverified rows «На проверке» with the missing check and no completion date, including any scenario that requires the installed host. Document browser fixtures and simulated permissions. If Sheets is unavailable, give the user the same status by ID and leave the sheet unchanged.
- Browser results cover the standalone editor. Verify native permissions, host integration and OS-specific behavior in Pioneer when those are acceptance criteria. State which environments were tested.
