# Design Studio and Product CAD

The main **Design Studio** at `/designs` uses the app's own diagram and simple 3D editors. It stores revisions in PostgreSQL and generates STL files on the server. Journey steps can link native designs or uploaded evidence. The AI Assistant can use the selected design's metadata and links back to the editor. Native XY sketches are available when `CAD_NATIVE_EXPERIMENTAL=true`.

Open **Product → 3D CAD → Open 3D Design Studio** to create or reopen an editable model. Choose a box, cylinder, or triangular prism, set dimensions in millimeters, and rotate or zoom the 3D preview. Optionally choose a Journey project when creating the model to make it available in that project's Design Studio and Assistant.

Save changes to the editable model, then choose **Add version to product STL history** to generate an STL for the product viewer and version history. Older and uploaded STL files can be previewed and downloaded from the product's 3D CAD tab. Imported STL files are mesh snapshots.

## Concept boards and design review

Use **Concept board** to collect references, color swatches, notes and saved design revisions. Move a concept from Ideas to In review as it develops. Workspace owners and admins can move cards to Selected. This board decision is separate from the Journey approval workflow. Concept references are resized in the browser and saved as JPEGs in the project. Project members can review them. A concept stays linked to its chosen design revision when the editor saves another version.

Use **Review version** to open a saved diagram or 3D model. The review link includes its version and requires workspace access. Diagram comments can pin a point on the saved canvas. Model comments apply to the whole saved revision. Compare diagram box and connection counts, or model profile and dimensions, with another version. Where a design is linked to a product, open the product materials and BOM from the review. Owners and admins can open the existing external review workflow from Studio to share approved project material.

**Inspect STL** accepts local STL exports up to 5 MB. Orbit, zoom, read overall bounds and clip along X, Y or Z. Sectioning hides geometry beyond the plane and leaves the underlying model intact. STL lacks units, so this viewer assumes millimetres. This workflow works with CAD tools that can export STL. Live vendor connectors, assembly interference analysis and automated BOM or compliance impact calculations are beyond this workflow.

Migration `049_studio_concepts` adds the concept cards and revision comments. The board, reference image endpoints and revision reviews check the active workspace on the server. The new board and notes preserve the existing Design Studio version history and Journey evidence rules.

## Draw and exchange diagrams

Use the canvas inspector to switch a box to an ellipse or diamond and choose a fill color. Hold Shift to select several boxes, then use **Align left** or **Align top**. **Connect boxes** lets you choose the source and destination directly on the canvas. Shapes and colors are saved in each revision and carried through to reviews and visual exports.

Use SVG or PNG for design-tool handoff and DXF for a 2D drafting handoff. DXF includes the shape outlines, connectors and box labels in unitless drawing coordinates. Open it in a CAD tool and assign units before treating it as a measured drawing. Use STL for 3D model exchange. Saved models and local STL previews also offer Top, Front and Right views. These file workflows are manual.
