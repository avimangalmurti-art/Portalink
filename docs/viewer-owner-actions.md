# Private viewer owner actions

Step 7 inventory, made before implementation against Step 6 commit `b3c83851`. These are existing capabilities, not permission to change stored data or the public reader.

| Existing action | Reachable location after Step 7 |
| --- | --- |
| Open own profile | My Portals heading and creator avatar |
| Add portal or sub-portal | Existing sidebar add/menu controls |
| Rename portal, change icon, hide/show, capability-checked delete | Portal more menu; deletion keeps its confirmation |
| Reorder portals | Existing drag and keyboard controls |
| Add project, copy portal link | Project-list header |
| Reorder projects | Existing drag; keyboard Alt+arrows or Move up/down within the same group |
| Pin/unpin, hide/show, choose project typeface | Existing project-row more menu |
| Edit project | Pencil in the details header, project-row menu and Project options |
| Add/edit description | Same editor; empty-description prompt focuses its description field |
| Edit project details, add/rename/reorder/remove files, choose/reposition cover | Existing project editor; save/retry/cancel/discard retained |
| Feature in Portals | Project options in About |
| Reads, Start here, Then / Now | Project options; existing destinations retained |
| Export project | Existing project-row menu and Project options |
| Copy project citation | Existing project-row menu |
| Cite/share whole project | Details header |
| Retry media processing | Existing processing/error surfaces |
| Open page, page comments, cite/share page | Existing page grid and opened-page pill |
| Copy own-page citation | More page actions in the opened-page pill; existing context registration retained |
| Project comments/replies and permitted deletion | Same comments components and confirmation |
| Page comments and permitted deletion | Same page comments panel and confirmation |
| Edit/remove external references, remove citations | Existing reference sections |
| Remove historical self-saves | Existing Saved list; viewer no longer offers owner Save |

Private owner controls require the existing owner role and a settled authenticated profile. Retained account IDs during initialization/sign-out do not expose owner actions. Visitors keep search and ordinary engagement, with no owner menus or mutations. Public shared readers remain view-only. Existing Supabase ownership/RLS, guarded service/RPC writes and worker comment authorization remain authoritative; no schema, migration or data rewrite is part of this step.

The existing D1 page-comment store has no persisted reply parent, so page replies remain unavailable; existing project replies are retained. No missing page relationship is inferred and no stored comment or save is removed.
