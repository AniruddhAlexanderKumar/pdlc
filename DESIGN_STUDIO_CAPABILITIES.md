# Design Studio capability inventory

Read alongside [acceptance evidence](DESIGN_STUDIO_ACCEPTANCE.md) and [file compatibility](docs/design-studio/03-project-artifacts.md). The saved category determines the creation menu. Existing documents continue to open by document type. Advanced never substitutes a different category or grants an entitlement.

## Editor selection

Each row includes the diagram editor, concept board and external workflow. The first column after the category gives the recommended starting point. The editor codes below specify measurements, component operations and interchange for every row. All saved Studio documents use project-scoped revisions and the same evidence rules at every level.

| Saved category | Start here | Native editors | Editable linked starter | Boundary |
|---|---|---|---|---|
| Physical | Model | M D | Product layout | Fit requires independent validation |
| Mechanical | Model | M D | Assembly plan | No mates or interference check |
| Electronics | Functional diagram | D M | Functional blocks | M for enclosure concepts only, no electrical analysis |
| Software | Wireframe | W D | User flow | No executable application |
| Digital | Data flow or wireframe | D W | Data flow | No model inference or deployment |
| Service | Diagram | D | Service blueprint | No live operational simulation |
| Marketplace | Diagram and wireframe | D W | Matching flow | No payment processing |
| Research | Diagram | D | Study plan | No statistical computation |
| Hybrid | Interface diagram | D M W | Interface map | Subsystem relationships documented manually |
| Other | Concept diagram | D M W | Concept map | No assumed specialization |

- **D** supports movable boxes, labeled connections, multi-selection, alignment and structured records. Coordinates are for layout. There are no physical measurements. Import matching SV JSON. Export JSON, PNG, SVG or limited diagram DXF. Starters provide three editable steps. A deleted box can leave a record for review.
- **W** supports 20 screens with up to 80 controls each, constrained by the overall serialized limit. Custom frames span 160–4096 pixels. Edit position, size, typography, colors, radius and stacking order. Duplicate and copy controls between screens in a session, align and play navigation. Import matching SV JSON. Export JSON or the selected screen as SVG. Copies are independent.
- **M** supports a primary part and up to 31 extra parts, with selection, duplicate, rename, removal, isolation, group labels, materials, notes and intended tolerances. Refer to existing Journey cost records separately. Export model JSON, selected drawing SVG and saved STL. Server import validation does not imply a model import button. STL inspection is separate from editable model creation.
- **External** retains a versioned supported attachment or HTTPS reference, tool, revision description and optional subsystem. Download originals by revision. A link alone cannot supply required file evidence. No vendor authentication or synchronization. See the linked format table for individual restrictions.

## CAD boundaries

| Capability | Status and meaning |
|---|---|
| Concept geometry | Box, circular cylinder and triangular prism. Preview and binary STL can contain separate overlapping shells. |
| Dimension-driven modelling | Lengths 0.1–2000 mm. Display mm, cm, m or inches without rescaling. Cylinder width is diameter. Local Z rotation up to ±360 degrees precedes XYZ translation up to ±10,000 mm per axis. Origin distances are reference measurements. |
| Documentation | Local top, front and side projections derive from the selected part. SVG carries dimension values, unit, version or draft, placement and notes. Scaled to fit. No independent drawing history, section views or production drawing approval. |
| Sketching | [Restricted XY editor](docs/cad-native/04-sketch-editor.md) with solver-backed dimensions and limited constraints. Experimental flag only, unavailable in production. |
| Verified exact geometry | No newly accepted exact CAD kernel. Tested primitive coordinates are numerical checks. Cylinders use 64 segments for the mesh. |
| Experimental geometry | Existing experimental work remains gated. No promotion to supported modelling through a level change. |
| Mesh inspection | Existing local STL viewer. Viewing a mesh does not recover analytic geometry or design history. |
| Unsupported | No solid union, general feature history, editable STEP round-trip, structural or electrical simulation, fabrication, compliance or safety verification. |

## Guidance and access

On first authenticated project entry, “How would you like to design?” offers Beginner, Intermediate, Advanced or Skip for now. Skipping saves Beginner. With no preference the editor uses Beginner. Change Design level in the library or editor. Expand a section individually without switching. Diagram tools share a toolbar across levels.

| Level | Model | Screen | Diagram records |
|---|---|---|---|
| Beginner | Shape, dimensions and guidance | Guided controls and playback | Two fields expanded with explanation |
| Intermediate | Parts and materials expanded | Frame, size, properties and layers expanded | Four fields expanded and record counts |
| Advanced | Placement and component detail expanded | Reuse and spacing expanded | Five fields expanded and detached record count |

Orbit uses the requesting user's level and selected project context. Summaries include primary dimensions and part count or screen count and first frame size when available. A stored value is a user record. Orbit cannot establish the actual shape of an external file, manufacturing suitability or a passing review. No level changes access, assignment, quotas, review, certification or evidence policy.
