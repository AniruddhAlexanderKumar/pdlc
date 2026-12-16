# Project Design Studio

## Choosing an editor

Start from a Journey design activity to carry its project and step into Design. In the project library check **Link new work to**, enter a design name and choose the editor. Select **Project only** for exploratory work. On a team, only the assigned person can add work directly to a step. The suggested approach comes from the saved product type. A different supported tool remains available.

- **Create diagram** for a system map, assembly, service blueprint or study plan. Expand the documentation section, choose a record type and enter the first two fields. Add a record and box, connect the boxes and label the handoffs. The record stays editable if the box is removed. Use Shift to select several boxes and align them. SVG and PNG show the diagram. The DXF is a limited diagram export. Use SV JSON to retain the structured notes.
- **Create wireframe** for mobile or desktop screens. Add screens, then add a control to the first screen. Set its destination with **Navigate to**. Choose **Play prototype** to try the link. This is a visual prototype. Text inputs do not process or store customer data. Drag to move, use the property fields to resize, change stacking order, or use the zoom slider and scroll the canvas. Undo and redo apply to the active editing session. Select a screen before exporting SVG.
- **Create 3D model** for a box, cylinder or triangular prism. Edit dimensions in millimetres. Expand dimensioned projections to see plan, front and side silhouettes. These show the primitive's extents. Confirm fabrication tolerances and fit independently. Model versions can export STL.
- **Use an external design tool** for work produced elsewhere. Saving a named record opens the revision form. Specify the tool, external version, description and change summary. Add a subsystem and open issues if relevant. Select an original file or enter an HTTPS reference, then choose **Add new revision**. Download the saved original before using it in another application. Never put passwords, private access tokens or signed URLs in shared links.

## Evidence and review

References alone do not meet a Studio requirement. For software and digital interface work upload PDF, PNG, JPEG or a supported static SVG. For mechanical and physical work use a supported CAD exchange file or PDF. Other design steps accept one of those groups. CSV and JSON attachments are supporting documentation only. A mobile or desktop screen set must contain an element to count. Empty image placeholders alone do not qualify. Screen sets cannot replace mechanical, physical or electronics evidence.

A suitable revision makes evidence available for the design task. The user still completes the task, subject to assignment, dependencies and required approvals. A design does not supply a passing test, certify engineering safety or grant a release approval. Adding a link-only revision after a file can change current eligibility. Review prior evidence and restore the appropriate version if needed. The previous version and recorded completion history remain.

Use **Requirements and designs** to record a requirement decision against a specific saved version. This requires an existing requirement and owner or administrator privileges. Later versions flag the link for reconsideration. **Review saved versions** opens per-version comments and comparisons. An editor can submit a version for review. A different owner or administrator can approve or request changes. A resolution records how the feedback was handled. Newly saved content has its own review history. Design review is separate from Journey approval.

**Ask about this design** brings Orbit into the same project. Ask about revisions, decisions, missing evidence or interface work. Saved version summaries are human-provided descriptions. Orbit does not inspect geometry, follow external links or operate third-party applications.

## Recovery

Diagram and screen edits debounce at about two seconds and simple models at five seconds. Save explicitly before switching devices. External files require an explicit upload. The current tab can offer to recover a local draft after refresh. Local recovery depends on storage availability and does not retain the selected external file. Re-select it before submitting. An interrupted request might already have committed. Check version history before retrying. Export a conflicting draft before discarding it. A restore creates another revision. A different user's newer save will cause a conflict instead of being overwritten.

## Format compatibility

The table distinguishes storing the original from reading its content. All external files are served as attachments. Only the saved STL viewer reads an external 3D file for display. The separate concept board handles reference imagery.

| Format | Upload | Original download | Preview | Native editing | Export from native work | Revisions |
|---|---|---|---|---|---|---|
| STL | Yes | Yes | Mesh up to 5 MiB | No | Simple solids | Yes |
| OBJ | Yes | Yes | No | No | No | Yes |
| GLB | Yes | Yes | No | No | No | Yes |
| glTF JSON | Yes | Yes | No | No | No | Yes |
| STEP / STP | Yes | Yes | No | No | No | Yes |
| IGES / IGS | Yes | Yes | No | No | No | Yes |
| DXF | Yes | Yes | No | No | Diagram outlines | Yes |
| Static SVG subset | Yes | Yes | No | No | Diagram or current screen | Yes |
| PNG | Yes | Yes | Small embedded wireframe images only | Placement in a wireframe | Diagram | Yes |
| JPEG / JPG | Yes | Yes | Concept board only | No | No | Yes |
| PDF | Yes | Yes | No | No | No | Yes |
| Simple CSV | Yes | Yes | No | No | No | Yes |
| JSON attachments | Yes | Yes | No | No | No | Yes |
| SV diagram or screen JSON | Import into matching editor | Re-export structured data | Editor | Yes | JSON | Yes after save |
| HTTPS link | Record URL | No | User opens destination | Metadata only | No | Yes |
| Proprietary CAD, archives or unsupported formats | No | No | No | No | No | Use a link or supported export |

Use a plain filename with one extension. Attachments are capped at 10 MiB, JSON, glTF and SVG at 1 MiB. Signature checks reject some valid variants as well as obvious mismatches. External exports may require separate files or a specialist viewer. No dependencies are retrieved. SVG content with scripts, embedded images, style blocks or URL references is outside the accepted subset. Native SVG exports may include markers or embedded images and are not an editable interchange contract. Use SV JSON for editable transfer. Import checks the existing document type and schema before offering to apply the file. Native imports are limited to 195,000 bytes, screen documents to 185,000 serialized bytes, 20 screens and 80 elements per screen. Embedded PNGs are limited to 44,000 bytes and 1024 pixels per side.

Do not rely on file acceptance as comprehensive validation or malware scanning. Use trusted specialist software and local security controls before opening downloaded files. No vendor sign-in, sync, background retrieval or third-party billing is involved.
