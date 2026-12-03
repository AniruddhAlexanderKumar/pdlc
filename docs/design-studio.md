# Design Studio and Product CAD

The main **Design Studio** at `/designs` uses the app's own diagram and simple 3D editors. It stores revisions in PostgreSQL and generates STL files on the server. Journey steps can link native designs or uploaded evidence. The AI Assistant can use the selected design's metadata and links back to the editor. Native XY sketches are available when `CAD_NATIVE_EXPERIMENTAL=true`.

Open **Product → 3D CAD → Open 3D Design Studio** to create or reopen an editable model. Choose a box, cylinder, or triangular prism, set dimensions in millimeters, and rotate or zoom the 3D preview. Optionally choose a Journey project when creating the model to make it available in that project's Design Studio and Assistant.

Save changes to the editable model, then choose **Add version to product STL history** to generate an STL for the product viewer and version history. Older and uploaded STL files can be previewed and downloaded from the product's 3D CAD tab. Imported STL files are mesh snapshots.
