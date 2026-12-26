# EV3D

Turn a floor plan into a furnished 3D home you can walk through, right in the browser.

Upload an image, PDF, CAD or BIM file, check the result on a 2D correction screen, then explore and furnish the house in 3D. Plans are analysed on your own machine, with no paid API.

![Home page: the sample home built from its drawing](docs/images/home.png)

![Furnished sample home in the dollhouse view](docs/images/dollhouse.png)

> The interface is in Turkish and English: use the **EN** button at the top right, or open `/?lang=en`. Most of the project documentation is in Turkish. Code and commit messages are in English.

## Features

**Import**

- Images (listings, scans, photos, hand drawings), PDF, DXF, DWG, SVG, IFC and GLB
- Detects walls, doors, windows, room names, areas, scale and drawn furniture in images
- Every detected plan opens in a 2D editor first, so mistakes can be fixed before going 3D

**Explore**

- Dollhouse, top-down and first-person views, with touch controls on phones
- Walls facing the camera lower as you turn the dollhouse
- Doors open as you approach
- Animated build-up of the house and an automatic tour, both exportable as video
- Time of day, quality profiles and a path-traced photo mode

**Furnish**

- Catalog of 61 items, with snapping, collision checks and material options
- One-click furnishing of empty rooms, and four decor styles
- Projects are saved in the browser; export to GLB or a project file

## Getting started

You need Node.js 22 or later and [pnpm](https://pnpm.io).

```bash
git clone https://github.com/fatihmbnn/ev3d.git
cd ev3d
pnpm install
pnpm ocr:data   # downloads the text recognition data
pnpm dev
```

Open <http://localhost:5173> and upload a plan or open the sample home. To try an import, use one of the drawings in [`tests/fixtures/plans`](tests/fixtures/plans).

### Optional components

The app runs without these.

| Component                                                | What it adds                              | Without it                                         |
| -------------------------------------------------------- | ----------------------------------------- | -------------------------------------------------- |
| [Ollama](https://ollama.com) with `qwen3-vl:4b-instruct` | Reads small labels in CAD drawings        | Tesseract reads the text and may miss small labels |
| [Wall segmentation model](tools/ml/README.md)            | A second opinion on which lines are walls | Classic image processing finds the walls           |
| [LibreDWG](tools/dwg/README.md)                          | DWG import                                | Export the drawing as DXF or PDF instead           |

Ollama and LibreDWG are used through the local API server, which `pnpm dev` starts alongside the web app.

## How it works

```text
image / PDF / DXF / DWG / SVG / IFC  ->  PlanJSON  ->  2D correction  ->  3D home
```

Every plan importer produces the same format, PlanJSON, and the 3D house is generated only from that. Units are metres and +Y is up. GLB files, and IFC files opened as a model, are shown directly in 3D.

| Path                 | Contents                                                  |
| -------------------- | --------------------------------------------------------- |
| `apps/web`           | React app: import, 2D editor, 3D viewer and furniture     |
| `apps/api`           | Local Hono server for DWG conversion and the vision model |
| `packages/plan-core` | PlanJSON schema, geometry and furnishing rules            |
| `packages/importers` | Importers and image analysis                              |
| `tools`              | Asset pipeline, test plan generators and model export     |
| `e2e`, `tests`       | Browser tests, test plans and visual references           |

Built with React, Three.js (React Three Fiber), Konva, ONNX Runtime Web, Tesseract.js, pdf.js and web-ifc.

## Development

| Command          | Purpose                                                           |
| ---------------- | ----------------------------------------------------------------- |
| `pnpm dev`       | Start the web app and the API                                     |
| `pnpm test`      | Unit tests                                                        |
| `pnpm e2e`       | Browser tests (first run `pnpm exec playwright install chromium`) |
| `pnpm lint`      | ESLint and Prettier                                               |
| `pnpm typecheck` | TypeScript checks                                                 |
| `pnpm build`     | Production build                                                  |

## Limitations

- Recognition has mostly been measured on synthetic plans, plus one real CAD drawing. Expect to correct some results.
- Curved walls, stairs and lifts are not modelled from drawings.
- The 2D editor works on one storey at a time.
- Reading a plan with the vision model takes a few minutes.

## Licence

The code is released under the [MIT License](LICENSE). Third-party parts keep their own licences:

- Furniture models, textures and the sky come from [Poly Haven](https://polyhaven.com) (CC0) or were made for this project with Blender scripts.
- The interface uses [Sofia Sans](https://github.com/lettersoup/Sofia-Sans) (SIL Open Font License 1.1).
- The `emil-design-eng` skill in `.claude/skills` is by Emil Kowalski (MIT).
- The optional wall segmentation model is for **non-commercial use only** and is not included. See [its notes](tools/ml/README.md).
- LibreDWG (GPL-3.0) is not included and runs as a separate program.
