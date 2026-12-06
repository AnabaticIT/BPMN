import { useEffect, useRef, useState } from "react";
import { version } from "../package.json";
import {
  CheckCircle2,
  ChevronDown,
  Download,
  Upload,
  Workflow,
  Undo2,
  Redo2,
  LockKeyhole,
  ShieldCheck,
  CircleHelp,
  PanelRight,
  X,
  AlertCircle,
} from "lucide-react";
import { useWorkspace } from "./useWorkspace";
import { DiagramCanvas } from "./components/DiagramCanvas";
import { Palette } from "./components/Palette";
import { Inspector } from "./components/Inspector";
import { ValidationPanel } from "./components/ValidationPanel";
import { HelpDialog, LibraryDialog, NewDialog } from "./components/Dialogs";
import { download, pngFromSVG } from "./download";

export default function App() {
  const workspace = useWorkspace();
  const [dialog, setDialog] = useState(null),
    [exportOpen, setExportOpen] = useState(false),
    [validationOpen, setValidationOpen] = useState(false),
    [inspectorOpen, setInspectorOpen] = useState(
      () => !window.matchMedia?.("(max-width: 850px)").matches,
    );
  const canvas = useRef(null),
    file = useRef(null),
    menu = useRef(null);
  const selected = workspace.doc?.elements.find(
    (e) => e.id === workspace.selectedId,
  );
  const errors =
    workspace.doc?.issues.filter((i) => i.severity === "error").length || 0;
  useEffect(() => {
    const handler = (e) => {
      if (e.key === "Escape") {
        setDialog(null);
        setExportOpen(false);
      }
      if (
        (e.ctrlKey || e.metaKey) &&
        e.key.toLowerCase() === "z" &&
        !["INPUT", "TEXTAREA", "SELECT"].includes(e.target.tagName)
      ) {
        e.preventDefault();
        workspace.undo(e.shiftKey);
      }
    };
    document.addEventListener("keydown", handler);
    return () => document.removeEventListener("keydown", handler);
  });
  useEffect(() => {
    const handler = (e) => {
      if (!menu.current?.contains(e.target)) setExportOpen(false);
    };
    document.addEventListener("pointerdown", handler);
    return () => document.removeEventListener("pointerdown", handler);
  }, []);
  async function importFile(event) {
    const item = event.target.files?.[0];
    event.target.value = "";
    if (!item) return;
    if (item.size > 5_000_000) {
      workspace.setError("Choose a BPMN file smaller than 5 MB.");
      return;
    }
    await workspace.importXML(
      await item.text(),
      item.name.replace(/\.(bpmn|xml)$/i, ""),
    );
  }
  function select(id) {
    workspace.select(id);
    if (id) setInspectorOpen(true);
  }
  function focus(id) {
    canvas.current?.focus(id);
    if (id) setInspectorOpen(true);
  }
  async function exportFile(format) {
    setExportOpen(false);
    const filename =
      workspace.title
        .replace(/[^\p{L}\p{N}_-]+/gu, "-")
        .replace(/^-|-$/g, "") || "process";
    try {
      if (format === "validated" && errors) {
        setValidationOpen(true);
        workspace.setError(
          "Resolve the validation errors before downloading a validated BPMN file. Draft XML is still available.",
        );
        return;
      }
      if (format === "draft" || format === "validated")
        download(
          workspace.doc.xml,
          `${filename}${format === "draft" ? "-draft" : ""}.bpmn`,
          "application/xml",
        );
      else {
        const { svg } = await canvas.current.svg();
        if (format === "svg") download(svg, `${filename}.svg`, "image/svg+xml");
        else download(await pngFromSVG(svg), `${filename}.png`, "image/png");
      }
    } catch (e) {
      workspace.setError(e.message);
    }
  }
  return (
    <div className="app-shell">
      <header className="app-header">
        <a
          className="brand"
          href="#"
          onClick={(e) => e.preventDefault()}
          aria-label="BPMN Studio"
        >
          <Workflow size={31} />
          <span>BPMN Studio</span>
        </a>
        <span className="header-divider" />
        <input
          className="document-title"
          aria-label="Diagram name"
          value={workspace.title}
          onChange={(e) => workspace.rename(e.target.value)}
          maxLength={100}
        />
        <div className="header-actions">
          <span
            className={`save-status ${workspace.saved ? "" : "error-color"}`}
          >
            <CheckCircle2 size={16} />
            {workspace.saved ? "Saved locally" : "Not saved"}
          </span>
          <input
            ref={file}
            type="file"
            accept=".bpmn,.xml,application/xml,text/xml"
            hidden
            onChange={importFile}
          />
          <button
            className="button import-button"
            disabled={workspace.busy}
            onClick={() => file.current.click()}
          >
            <Upload size={17} />
            <span>Import</span>
          </button>
          <div className="export-container" ref={menu}>
            <button
              className="button primary"
              disabled={!workspace.doc || workspace.busy}
              onClick={() => setExportOpen((v) => !v)}
              aria-expanded={exportOpen}
            >
              <Download size={17} /> Export <ChevronDown size={15} />
            </button>
            {exportOpen ? (
              <div className="export-menu">
                <button onClick={() => exportFile("validated")}>
                  <ShieldCheck size={16} />
                  <span>
                    Validated BPMN
                    <small>
                      {errors
                        ? `${errors} errors to resolve`
                        : "BPMN XML + diagram layout"}
                    </small>
                  </span>
                </button>
                <button onClick={() => exportFile("draft")}>
                  <Download size={16} />
                  <span>
                    Draft BPMN<small>Includes unfinished work</small>
                  </span>
                </button>
                <hr />
                <button onClick={() => exportFile("svg")}>SVG image</button>
                <button onClick={() => exportFile("png")}>PNG image</button>
              </div>
            ) : null}
          </div>
        </div>
      </header>
      <nav className="workspace-toolbar" aria-label="Diagram tools">
        <div className="breadcrumb">
          <button onClick={() => setDialog("library")}>Workspace</button>
          <span>/</span>
          <strong>{workspace.title}</strong>
        </div>
        <div className="edit-tools">
          <button
            className="icon-button"
            disabled={!workspace.canUndo || workspace.busy}
            onClick={() => workspace.undo()}
            aria-label="Undo"
            title="Undo (Ctrl/⌘ Z)"
          >
            <Undo2 size={19} />
          </button>
          <button
            className="icon-button"
            disabled={!workspace.canRedo || workspace.busy}
            onClick={() => workspace.undo(true)}
            aria-label="Redo"
            title="Redo (Ctrl/⌘ Shift Z)"
          >
            <Redo2 size={19} />
          </button>
          <span className="toolbar-divider" />
          <span className="auto-layout-status">
            <LockKeyhole size={17} /> Automatic layout
          </span>
        </div>
        <div className="toolbar-actions">
          <button
            className="button validate-button"
            onClick={() => setValidationOpen((v) => !v)}
            disabled={!workspace.doc}
          >
            <ShieldCheck size={17} /> Validate
          </button>
          <button
            className="icon-button"
            title="Toggle properties"
            aria-label="Toggle properties"
            onClick={() => setInspectorOpen((v) => !v)}
          >
            <PanelRight size={19} />
          </button>
          <button
            className="icon-button"
            title="Help"
            aria-label="Help"
            onClick={() => setDialog("help")}
          >
            <CircleHelp size={19} />
          </button>
        </div>
      </nav>
      {workspace.error ? (
        <div className="error-banner" role="alert">
          <AlertCircle size={17} />
          <span>{workspace.error}</span>
          <button
            className="icon-button"
            aria-label="Dismiss message"
            onClick={() => workspace.setError("")}
          >
            <X size={16} />
          </button>
        </div>
      ) : null}
      <div className={`editor ${inspectorOpen ? "" : "inspector-hidden"}`}>
        <Palette
          selected={selected}
          busy={workspace.busy}
          onAdd={(kind) =>
            workspace.edit({ type: "add", kind, id: workspace.selectedId })
          }
          onLibrary={() => setDialog("library")}
          onNew={() => setDialog("new")}
        />
        <DiagramCanvas
          ref={canvas}
          doc={workspace.doc}
          title={workspace.title}
          selectedId={workspace.selectedId}
          onSelect={select}
          onAdd={(id) => workspace.edit({ type: "add", kind: "Task", id })}
          busy={workspace.busy}
          onError={workspace.setError}
        />
        {inspectorOpen ? (
          <Inspector
            selected={selected}
            busy={workspace.busy}
            onEdit={workspace.edit}
            onClose={() => setInspectorOpen(false)}
            onFocus={focus}
          />
        ) : null}
      </div>
      <ValidationPanel
        issues={workspace.doc?.issues || []}
        expanded={validationOpen}
        onToggle={() => setValidationOpen((v) => !v)}
        onFocus={focus}
        selectedId={workspace.selectedId}
      />
      <footer className="app-footer">
        <span>BPMN Studio {version} · BPMN 2.0</span>
        <span>
          {workspace.saved
            ? "All changes saved on this device"
            : "Download your file to keep changes"}
        </span>
      </footer>
      {dialog === "library" ? (
        <LibraryDialog
          items={workspace.library}
          onClose={() => setDialog(null)}
          onOpen={(item) => {
            workspace.open(item);
            setDialog(null);
          }}
          onNew={() => setDialog("new")}
        />
      ) : null}
      {dialog === "new" ? (
        <NewDialog
          onClose={() => setDialog(null)}
          onCreate={(name) => {
            workspace.newDiagram(name);
            setDialog(null);
          }}
        />
      ) : null}
      {dialog === "help" ? (
        <HelpDialog onClose={() => setDialog(null)} />
      ) : null}
    </div>
  );
}
