# Unpublished desktop edits

Continue `codex/desktop-portals-header-surface-20261230` in the isolated
`logs/desktop-portals-header-surface-20261230` checkout. Do not publish until the
user requests it. The handoff records source commits and verification details.

Completed changes awaiting publication:

- Portals sidebar header matches the sidebar material in both desktop views.
- Standalone Portals sidebar toggle matches adjacent icon size and stroke.
- Images/pages inside projects pack without grey gutters in both desktop views.
- Opened shared-desktop image dialog has no outer accent outline.
- Shared-desktop images open with a mouse/trackpad double-click.
- Zoomed shared-desktop images release header/footer space, retaining Close.
- Shared-desktop compact profile header reaches the top, removing its 10px gap.
- Desktop profile trackpad correction responds to gentler wheel pinches, native
  scale/two-touch pinches and exposed profile canvas in both desktop catalogues.

The latest gap fix preserves the expanded 18px inset and closes it smoothly as
the header collapses. Main and MOBILE keep their previous header positioning.
Its existing header/scroll/resize checks pass 68/68; a fictional actual-source
preview confirms compact top0 in light/dark, system glass preserved, expanded
top18, and no targeted desktop header on MOBILE at420x912.

The trackpad correction retains3–13/default5, leaves ordinary scrolling native,
and suspends for reordering, inactive/hidden profiles and dialogs. Duplicate
pinch representations share one owner. Desktop-only guards keep the existing
MOBILE density paths; no preference/backend persistence was added. Focused
gesture/boundary/density/presentation checks pass54/54, with clean typecheck/lint.
Controlled actual-source browser checks demonstrate main5→4→5, canvas5→4→5,
shared5→6→5, native/touch spread-contract,3/13 limits, and native scrolling.
Shared MOBILE at420x912 retains its existing2-column state and density control.
These event simulations do not establish physical trackpad/phone behavior;
confirm the user's actual trackpad after publication.

Earlier accumulated changes remain uncommitted unless separately recorded in
the handoff. Preserve and include the three new bento/image-entry/image-zoom
test files when preparing the reviewed release source. The previous zoom task
also records an unresolved double-click-to-fit observation in both desktop
previews; it is separate from the gap correction.

Before publishing, review the complete accumulated diff, perform the required
release checks, create GitHub source traceability, and follow the existing
environment, bundle and Sites safeguards. No SQL/backend/worker change is part
of these desktop edits. See `docs/agent-handoff.md` for evidence and limits.
