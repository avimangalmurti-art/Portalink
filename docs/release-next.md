# Desktop release published

Authorised follow-up awaiting publication: reverse the desktop shared About
header to put About on the left and Close on the right. Main and MOBILE retain
their current layout. This is a scoped visual correction to version41.
Verified35 existing checks, light/dark About-left/Close-right placement, Close
dismissal, main/MOBILE preservation and the configured production build.

All eleven edits in this batch are live in Sites version41 at
https://portalinknetworks.com. Deployed source336205869a83fd0fb1210657d82845e9754326c3
is recorded in open PR285. All five exact-source Quality jobs,44 archive audit
gates and430 live HTTP checks pass. No database/backend change is included.

The isolated release checkout is `logs/desktop-portals-header-surface-20261230`
on `codex/desktop-portals-header-surface-20261230`. The handoff records source,
deployment and verification receipts. No unpublished product edit remains from
this batch; later documentation receipts do not require republishing.

Changes included in version41:

- Portals sidebar header matches the sidebar material in both desktop views.
- Standalone Portals sidebar toggle matches adjacent icon size and stroke.
- Images/pages inside projects pack without grey gutters in both desktop views.
- Opened shared-desktop image dialog has no outer accent outline.
- Shared-desktop images open with a mouse/trackpad double-click.
- Zoomed shared-desktop images release header/footer space, retaining Close.
- Shared-desktop compact profile header reaches the top, removing its 10px gap.
- Desktop profile trackpad correction responds to gentler wheel pinches, native
  scale/two-touch pinches and exposed profile canvas in both desktop catalogues.
- Desktop pinch fluidity keeps the same image/card nodes, previews fractional
  layouts once per animation frame, and commits one row count at gesture end.
- Shared-desktop About header keeps Close at the left and aligns About at the
  right edge. Main-platform and MOBILE headers retain their current layout.
- Desktop shared opening hands over at animation end to the catalogue or its
  loading/error screen, with bounded playback and a pre-mount loading message.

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

The fluidity update isolates its preview to the two desktop catalogue grids.
Metadata/title/thumbnail/hover measurements pause during the preview and resume
afterwards; default MOBILE/reorder and other wall paths retain their behavior.
The selected range remains3–13/default5. Resize, data changes and new scroll or
keyboard/pointer input cancel or settle preview work before taking control.
Related tests pass157/157, typecheck and changed-file lint pass, and the frozen
actual-source preview verifies323 inputs. Controlled foreground samples in both
desktop views retain16/16 image/card nodes, make one final density commit and
record16.8–16.9ms frame-p95 timing. Both3/13 limits and native scrolling pass;
420x912 previews retain the existing main/shared MOBILE paths. Synthetic-art
timing is not a physical-trackpad or general frame-rate claim.

The About header alignment passes35 existing sheet/profile-bio checks. The
actual-source preview confirms the leading44px Close target, right-aligned title
and unchanged72px header in shared desktop light/dark. Main and MOBILE do not
match the new rule; their existing hidden reading titles keep start alignment.

The shared opening no longer holds its final frame for content readiness.
Its full clip hands over to the existing loading/content/error screen; a
desktop-only HTML status covers a delayed first React mount. Native playback
keeps a bounded watchdog and terminal-timeupdate fallback. Related checks
pass130/130; typecheck, lint and the production client/worker build pass, including
both configured-backend bundle checks. Native browser playback confirms ready
and delayed handoff in light/dark, then the existing MOBILE opening at420x912.

Release review also refreshes six existing renderer/import and return-focus test
fixtures for the completed desktop changes; these repairs do not alter product
code. Focused composition/gesture/mobile checks pass130/130 and return-focus1/1.

All runtime changes and the three new bento/image-entry/image-zoom test files
are committed in the published source. The earlier double-click-to-fit
observation in both desktop previews remains separate; its existing handler
is unchanged and is not claimed as fixed by this batch.

This batch is complete. Future edits start a separate review/check/publication
cycle under the existing environment, bundle and Sites safeguards. No SQL,
backend or worker-source change is part of this release.
See `docs/agent-handoff.md` for evidence and verification limits.
