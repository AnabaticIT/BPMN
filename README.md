# BPMN Studio

A local-first BPMN 2.0 process and collaboration editor. Users edit the process; the app owns its geometry. There is no free placement, resizing, or connector-bendpoint editing.

## Run

Use Node.js 22.12+ (Node 24 recommended).

```sh
npm ci
npm run dev
```

Open the URL Vite prints, normally `http://localhost:5173`. No server, account, API key, or external service is needed. Fonts are bundled locally. A production build is static:

```sh
npm run build
npm run preview
```

## GitHub Pages hosting

The workflow in `.github/workflows/pages.yml` tests and builds the app on pushes to `main`, then deploys `dist` to GitHub Pages. It can also be run manually from the Actions tab. The Pages build sets `VITE_BASE_PATH=./`, so assets resolve on both standard project URLs and private Pages domains hosted at `/`; local development continues to use `/`.

To activate it, open repository **Settings → Pages → Build and deployment → Source → GitHub Actions**, then run **Actions → Deploy BPMN Studio to GitHub Pages → Run workflow** if the initial push ran before Pages was enabled. Use the URL shown in Settings → Pages or the deployment environment. Standard Pages uses `https://anabaticit.github.io/bpmn/`; private Pages may redirect to a generated `pages.github.io` domain and require GitHub sign-in.

This private repository requires a GitHub plan that supports Pages for private repositories. Site availability is controlled through GitHub's Pages settings; the source repository does not need to be made public. The editor still stores each visitor's diagrams locally in their browser.

Reference: [Vite's GitHub Pages deployment guide](https://vite.dev/guide/static-deploy.html#github-pages).

## Model a process

Nine Australian family law workflows are available under **New diagram → Family law workflows**. Each opens as a separate editable diagram with automatic layout and swimlanes. The [BPMN files and process notes](examples/family-law/README.md) cover enquiry through filing, service, disclosure, court events and closure.

1. Start with the purchase-approval example or choose **New diagram → Blank process**.
2. Select a step, then choose a palette element or use its blue **+**. Selecting a sequence flow inserts the new step into that connection. Selecting an end event inserts a step before it.
3. Select a gateway and choose **Add branch**. Edit branch conditions or the default branch through the connection's properties.
4. Add pools and swimlanes. Assign steps to lanes in **Properties → Lane**. The app positions them and routes their connections automatically.
5. Select a subprocess and add an element to edit its internal process. Select an activity before adding a boundary event.
6. Use **Connect to an element** to choose a legal sequence-flow or cross-pool message-flow target. Return connections form loops.
7. Open **Validation** to navigate to errors and modeling suggestions. Export draft BPMN at any time; **Validated BPMN** is enabled by the supported profile checks passing. SVG and PNG downloads are also available.

Every semantic edit runs through the layout worker. Undo and redo restore the entire BPMN document, including its automatically generated layout. Dragging pans the viewport; it never repositions an object.

## Saving

Named diagrams autosave in this browser's `localStorage`. **My diagrams** opens the local library. Export `.bpmn` files for backups and transfer between browsers/devices. Clearing browser data removes local diagrams. Storage failures are shown with an instruction to download the current document.

Imports automatically replace coordinates with the editor's managed layout. Failed imports and failed edits leave the current document intact. Files with unresolved references, unknown extensions, unsupported shapes, entity declarations, or excessive size are rejected with an explanation.

## Supported profile

- Process and collaboration diagrams with pools, horizontal swimlanes, nested process scopes, and expanded subprocesses.
- Standard task variants; start/end, intermediate catch/throw, and attached boundary events; exclusive, parallel, inclusive and event-based gateways.
- Sequence flows, cross-pool message flows, annotations, data objects and documentation associations.
- Event definitions for messages, timers, signals, conditional catches, error/escalation events in compatible contexts, and terminate end events. New message/signal/error/escalation events create the corresponding standard root definition.
- Conditions, default branches, names, documentation, lane assignments, XML + BPMN DI import/export, SVG/PNG export, and 50-edit undo/redo.

This is a **modeling profile**, not a certification of the entire BPMN standard or an execution engine. Choreography/conversation diagrams and groups are outside the profile. Advanced imported event structures are checked where supported; creating compensation handlers and paired link-event structures is deferred. Data input/output mapping, engine-specific extensions, executable expressions, simulation and formal soundness verification are not provided. The validation panel distinguishes structural/profile errors from best-practice suggestions; passing it does not prove that a business process terminates or runs on a particular workflow engine.

Automatic layout uses deterministic graph ranking, lane-aware packing, object/label geometry and obstacle-aware orthogonal routing. It retries with more spacing when necessary. If a safe route cannot be found within its bounded search, the edit is rejected and the previous document remains. Limits: 5 MB per import, 1,500 semantic elements per document, 250 objects per process scope, and two boundary events per activity. See [architecture](docs/architecture.md) and [BPMN research](docs/bpmn-rules.md).

## Checks

```sh
npm test
npx playwright install chromium  # if a Chromium browser is not already installed
npm run test:e2e
npm run build
```

The browser suite uses system Chromium when available, otherwise Playwright's installed Chromium. Override with `CHROMIUM_PATH=/path/to/chromium`. Tests cover insertion, branching, reference integrity, loops, lanes, subprocesses, boundary events, route obstacles, imports, undo/redo, persistence, exports, locked placement, and narrow-screen overflow.

The `predev`, `prebuild`, and `pretest` scripts generate the browser-safe bpmnlint rule bundle. Do not edit `src/generated`.

## Implementation

React + Vite, bpmn-js's navigated viewer, bpmn-moddle for standard XML, Dagre for graph ranking, a dedicated layout/routing worker, and bpmnlint plus profile checks. No arbitrary modeler movement module is loaded. BPMN XML with Diagram Interchange is the canonical document, rather than a proprietary JSON graph.

[Design specification and verification](docs/design.md) · [Third-party notices](NOTICE.md)
