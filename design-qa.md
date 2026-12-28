# Project viewer header design QA

Final result: pass for the requested desktop controls; no unresolved P0/P1/P2 findings.

Source visual: C:/Users/avima/AppData/Local/Temp/codex-clipboard-9eedcb51-6650-4b73-ba2c-b6ab28091be7.png (1980 × 1930 source board, open above/closed below).

Implementation comparison: logs/viewer-headers/qa/dist/current/assets/comparison.html, served at http://127.0.0.1:5242/current/assets/comparison.html. A final full-page screenshot of this combined source/implementation canvas was emitted in the in-app-browser verification in this turn. That capture is transcript evidence, not a separately saved screenshot file. The canvas embeds actual1920 ×864 CSS-pixel viewers at half-scale beside the unchanged supplied board; effective density1. Header/control details were separately inspected at actual1280 ×800,640 ×800 and800 ×800 CSS pixels. MOBILE baseline/current were both verified at420 ×912. The comparison canvas viewport was1280 ×800 before full-page capture; no source image editing or artwork reconstruction was performed.

## Findings and corrections

- Initial comparison: a keyboard focus ring on the expand button inherited pink. Corrected only the viewer structural controls' focus token to the existing neutral navigation foreground. Final computed foreground rgb(245,245,243) and focusRing#F5F5F3 match; final combined capture shows neutral controls.
- Initial narrow preview: the QA fixture omitted the application's screenTransitions.css, causing zero-height frame ancestors. Added the actual existing stylesheet only to the ignored fixture, then repeated the narrow checks. Product source needed no frame fix.

## Fidelity surfaces

- Typography: existing app font, title/row styles and truncation are retained; new header title and slider use existing interface sizes. Full titles remain available through title labels. Exact reference text/names/artwork are data, not replacement product assets.
- Spacing: all four header regions measure64px; closed rails measure64px. Avatar/back stay in the first row, sidebar/list expanders below, Details expander at top. Page controls remain together and fit the232px work column in the640px desktop sample. Divider reaches each region edge. Saved expanded widths and existing page-grid spacing are retained as requested.
- Colors: existing dark/light navigation tokens; selected rows use pink, structural controls and slider remain neutral including focus. Existing four-control Public Catalogue footer and its appearance behavior are preserved.
- Images: product assets/renderer behavior unchanged. QA uses clearly labeled fictional page artwork and avatar through an isolated seam; it validates controls and geometry, not the supplied project's artwork. Supplied image remains unchanged on the comparison canvas.
- Copy: current creator/portal/project names remain dynamic; requested Details, Pages per row, Collapse/Expand sidebar/project list/details labels are present. Desktop Info removed; mobile Info remains. Pending count uses confirmed total with an unresolved-current marker.

## Interaction evidence

Expanded/closed panels, counter advancing1/6→2/6 in focused view, persistent focused bar, keyboard density updates, actual owner save callback, Add menu, Comments disclosure with Details remaining visible, pending bar, neutral focus and existing footer callbacks pass. MOBILE current/baseline stage, all3rendered-PDF page rectangles and control geometry are identical at420 ×912; no desktop bar/footer there. Final console/fixture errors0.

## Limits

Fictional services/Auth/engagement and image/rendered-PDF artwork; no live Auth/backend/data writes, original PDF parsing or physical phone/trackpad/Safari/PWA testing. Real App/VisitorApp entry wiring is checked by source/tests/typecheck rather than authenticated full-app browser entry. Existing immersive focused behavior can hide side panels; its new page bar stays visible. A native browser tooltip's appearance was not pixel-compared; exact labels/title attributes and keyboard controls are verified.


## Main platform follow-up

The user explicitly requested the same completed redesign on the main platform. Its runtime wiring was already present. No application source change was needed. The new ignored main-platform.html comparison uses actual main Sidebar/ProfileCategoryPage for owner and signed-in visitor roles on canonical /p/... routes, with distinct fictional account/creator IDs. Browser inspection of all four open/closed states confirms64px headers,64px closed rails, persistent page bar, no desktop Info, correct creator identity link and owner-only actions. Owner1280x800 dark/light expand/collapse controls and original Settings/theme footer pass; console errors0. Full-page screenshot emitted in the verification turn. Main platform preview: http://127.0.0.1:5242/current/assets/main-platform.html. Product source unchanged; previous mobile/footer tests and geometry evidence remain valid. Live authenticated App entry and physical devices remain unverified.

## Shared desktop catalogue reusable header and dial - 2026-12-28

Implemented only in VisitorProfileGrid with reusable header/link overflow/dial/grid components. In-app and sidebar/footer are unchanged. 185 focused tests, typecheck, lint and final configured production build pass. Actual-component browser checks cover1280dark/light, HC/banner/Translucency,640longname, keyboard/drag/metadata/Timeline/links/project opening; consoleerrors0. Loaded420x912mobileall20cardgeometry exactly matches publishedsource. Optionalbannerdisplayonly; no image/schema/upload invented. Exact128avatar plus18opticalspacing produces129.8375pxcapstack; dialbottom1.8375pxlower, documented in handoff. Physical devices/trackpad/frame-rate/liveauthoring unverified. Full evidence in ignored logs/catalogue-header-qa/browser-report.json. Local/unpublished.

## Both profile catalogues - 2026-12-28

The same reusable WEB components now compose in-app and public profiles. Owner actions/save queue/reordering remain in-app; shared remains view-only. Mobile and nested readers are preserved. Actual owner menu, keyboard reorder save and density callback checks pass, loaded20-cardphonegeometry matches published e3d exactly; final CI/package/live release checks pending.
