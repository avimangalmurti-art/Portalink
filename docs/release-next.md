# Unpublished desktop updates

Publication of both updates is now authorized. Release preparation corrected one
older `web-project-workspace` fixture: supply the real header's presentation seam
and assert closed-panel openers instead of the previous always-present toggles.
Its focused 10/10 checks pass; no runtime/configuration change follows reviewed
anchorad0e9b0c. The superseded local broad run stopped after949 passes and is
incomplete, not a passing full suite. Final-source broad validation and publication
receipts follow in the handoff.

- Shared-catalogue desktop sidebar now says Portalink, without creator identity,
  and opens the canonical home page with a full-document link. In the shared
  project viewer, the expanded header shows only the creator name; the compact
  avatar and name link return to the catalogue.
- Each expanded desktop sidebar owns its toggle. Closed sidebar openers appear
  beside the project title, in sidebar-then-project-list order. The app project
  viewer uses the same positions and matched 18px titles, retaining My Portals.
  Portalink branding is 20px. Light/dark and MOBILE behavior are preserved.
  WEB controls hand keyboard focus to the equivalent control when it moves.
- This step continues newest desktop source5062d6bb, derived from published
  source9456f54d; next-release remains untouched. Only related checks are run;
  184 focused checks and typecheck pass. Targeted lint has no errors (21
  pre-existing warnings). Actual-source preview confirms both desktop views,
  keyboard handoff, light/dark and MOBILE420x912 preservation. Home navigation
  reaches an explicit isolated destination marker; production home UI is outside
  the fixture. Final evidence and limits are recorded in the current handoff.

- Main-platform desktop profile: extend the existing shared-catalogue WEB rule
  so the scrolled header reaches the top edge, removing the exposed 10px strip.
  Expanded spacing remains 18px; shared catalogue and MOBILE are preserved.
- Verification: 68 focused header/scroll/resize checks pass. Actual-source local
  preview confirms main light/dark compact top 0px and height 60px, with system
  glass retained; shared compact top remains 0px. MOBILE 420 x 912 retains its
  existing header and has no matches for the desktop rule. Preview integrity
  and diff checks pass. No screenshots or physical-phone testing.
- Saved locally on `codex/desktop-portals-header-surface-20261230`; not pushed,
  published or deployed. Live production remains Sites42/source9456f54d.

# Previous desktop release published

Latest correction is live in Sites42: About is on the LEFT and Close on the
RIGHT in the desktop shared catalogue. Source9456f54dab5aa41649c8e7a185748122c7a2fb52
is in PR285. Main/MOBILE unchanged;35 focused checks, configured build,20 archive
gates and430 live HTTP checks pass. Light/dark and live placement/Close verified.
No unpublished edit remains from this correction.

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
