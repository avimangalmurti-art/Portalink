# Unified project uploads

New projects use one authoring process: **Files → Project type → File roles → Details & cover → Visitor preview → Publish project**. The author chooses the intended experience; format detection only suggests a type and compatible roles. One publication retains the original attachments and their assigned roles.

| Project type | File roles and resulting visitor experience |
| --- | --- |
| Image project | One image or an ordered gallery; supporting originals stay in Project files. |
| Document reader | PDFs and images form one ordered reading sequence; PDF pages retain their order within the document. Supporting files do not count as reader pages. |
| Audio project | Audio only, still artwork, animated artwork, or a track collection. Animated artwork is muted and requires explicit confirmation; the uploaded audio supplies the sound. Artwork looping is configurable. |
| Video project | Original video sound, or one uploaded replacement soundtrack. The author confirms replacement and chooses its start offset; measured durations must cover the video. One transport controls synchronized playback. |
| 3D project | One GLB/GLTF model plus its uploaded buffers/textures. The author reviews and confirms relative resource paths. Missing, ambiguous, unsafe or uninspected resources block publication. |
| Project package | An overview, optional PDF/image preview, and the original source files together in Project files. Supplied archives remain intact. |
| Case study | Ordered image, video, audio and PDF sections with editable display titles, plus supporting originals. Starting another media section pauses the previous one. |

The catalogue cover remains independent of playback, artwork roles and reading order. Going back to change the project type preserves files, details and order, retains compatible roles, and requires new assignments where needed. Changing playback or resource decisions clears the relevant confirmation.

Desktop uses a persistent step list beside the form. Mobile uses compact progress, touch-sized controls, a scrolling form body and a reachable footer. Both use the existing presentation context and shared validation, upload, persistence and permission services.

Presentation version 1 is stored in existing attachment JSON metadata as `projectPresentation`, with `projectRole`, optional `relativePath`, and inspected `modelResourceUris`. Publication uses the existing atomic RPC; no database migration is required. Retry uses the persisted upload checkpoint with the final authored roles instead of uploading the same bytes again.

Existing published projects without a valid, consistent presentation envelope keep their legacy viewer and citation/page-link behavior. Uncommitted saved drafts retain their files and details and enter the type/role review; committed retries finish their existing publication without publishing again. Source formats without a native preview remain downloadable originals, and browser codec support still governs audio/video playback.

Local verification covers role validation, metadata reading, upload retries, draft recovery, resource resolution, composition, playback lifecycle, page counting and legacy routes. Fictional actual-component browser fixtures exercise all seven types without production services. Live authenticated publication and physical iPhone/Safari/PWA behavior require separate verification. Current release status and exact source are recorded in [the handoff](agent-handoff.md).
