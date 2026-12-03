# Design Studio and legacy Product CAD

The main **Design Studio** at `/designs` uses the app's own diagram and simple 3D editors. It stores revisions in PostgreSQL and generates STL files on the server. Journey steps can link native designs or uploaded evidence. The AI Assistant can use the selected design's metadata and links back to the editor. Native XY sketches are available when `CAD_NATIVE_EXPERIMENTAL=true`.

The older **Product → 3D CAD** panel is a separate integration with CADit. It keeps its existing workspace data and export workflow. The application CSP permits that particular iframe for the legacy panel. Existing files can also be imported or downloaded from the application.

The Journey browser smoke verifies that the main studio can create, revise and export native models, and open the same project or step in Journey and the Assistant, with zero requests to CADit.
