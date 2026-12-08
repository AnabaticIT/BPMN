import {
  forwardRef,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
} from "react";
import Viewer from "bpmn-js/lib/NavigatedViewer";
import SelectionModule from "diagram-js/lib/features/selection";
import { LockKeyhole, Maximize, Minus, Plus, LoaderCircle } from "lucide-react";

// Space, in screen pixels, kept between the fitted diagram and the viewport.
const FIT_MARGIN = 24;

export const DiagramCanvas = forwardRef(function DiagramCanvas(
  { doc, title, selectedId, onSelect, onAdd, busy, onError },
  ref,
) {
  const container = useRef(null),
    viewer = useRef(null),
    onSelectRef = useRef(onSelect),
    onErrorRef = useRef(onError);
  const [zoom, setZoom] = useState(100);
  onSelectRef.current = onSelect;
  onErrorRef.current = onError;
  function fit() {
    if (!viewer.current) return;
    const canvas = viewer.current.get("canvas");
    canvas.resized();
    // diagram-js's own "fit-viewport" leaves no margin, so the pool edge and
    // the rotated lane labels sit flush against the viewport and get clipped.
    // Fit with a screen-space margin instead, never zooming past 100%.
    const { inner, outer } = canvas.viewbox();
    if (!inner.width || !inner.height || !outer.width || !outer.height) return;
    const scale = Math.min(
      1,
      Math.max(0.05, outer.width - 2 * FIT_MARGIN) / inner.width,
      Math.max(0.05, outer.height - 2 * FIT_MARGIN) / inner.height,
    );
    canvas.viewbox({
      x: inner.x + inner.width / 2 - outer.width / scale / 2,
      y: inner.y + inner.height / 2 - outer.height / scale / 2,
      width: outer.width / scale,
      height: outer.height / scale,
    });
    setZoom(Math.round(canvas.zoom() * 100));
  }
  useImperativeHandle(ref, () => ({
    svg: () => viewer.current.saveSVG(),
    focus(id) {
      const v = viewer.current;
      const registry = v?.get("elementRegistry");
      const e =
        registry?.get(id) ||
        registry?.getAll().find((e) => e.businessObject?.processRef?.id === id);
      if (e) {
        v.get("selection").select(e);
        v.get("canvas").scrollToElement(e);
        onSelectRef.current(e.id);
      }
    },
    fit,
  }));
  useEffect(() => {
    const v = new Viewer({
      container: container.current,
      additionalModules: [SelectionModule],
      textRenderer: {
        defaultStyle: {
          fontFamily: "Inter, system-ui, sans-serif",
          fontSize: 16,
        },
        externalStyle: {
          fontFamily: "Inter, system-ui, sans-serif",
          fontSize: 14,
          lineHeight: 1.25,
        },
      },
      bpmnRenderer: {
        defaultStrokeColor: "#334155",
        defaultFillColor: "#ffffff",
        defaultLabelColor: "#1e293b",
      },
    });
    viewer.current = v;
    v.on("element.click", ({ element }) => {
      const e = element.labelTarget || element;
      onSelectRef.current(e.id);
    });
    v.on("canvas.click", () => onSelectRef.current(null));
    v.on("canvas.viewbox.changed", ({ viewbox }) =>
      setZoom(Math.round(viewbox.scale * 100)),
    );
    const observer = new ResizeObserver(() => {
      if (v.get("canvas").getRootElement()?.children?.length) fit();
    });
    observer.observe(container.current);
    return () => {
      observer.disconnect();
      v.destroy();
      viewer.current = null;
    };
  }, []);
  useEffect(() => {
    if (!doc || !viewer.current) return;
    let cancelled = false;
    viewer.current
      .importXML(doc.xml)
      .then(() => {
        if (!cancelled) fit();
      })
      .catch((e) => {
        if (!cancelled)
          onErrorRef.current(`Could not render this diagram: ${e.message}`);
      });
    return () => {
      cancelled = true;
    };
  }, [doc?.xml]);
  useEffect(() => {
    const v = viewer.current;
    if (!v) return;
    const select = () => {
      const e = v.get("elementRegistry").get(selectedId);
      v.get("selection").select(e || []);
      const overlays = v.get("overlays");
      overlays.remove({ type: "insert-step" });
      const info = doc?.elements.find((n) => n.id === selectedId);
      if (
        e &&
        info?.isFlowNode &&
        !["EndEvent", "SubProcess"].includes(info.kind)
      ) {
        const button = document.createElement("button");
        button.className = "insert-step";
        button.textContent = "+";
        button.title = "Insert a task here";
        button.setAttribute("aria-label", "Insert a task here");
        button.disabled = busy;
        button.onclick = (event) => {
          event.stopPropagation();
          onAdd(selectedId);
        };
        const outgoing = e.outgoing?.find(
          (connection) =>
            connection.businessObject?.$type === "bpmn:SequenceFlow",
        );
        const outlet = outgoing?.waypoints?.[0];
        overlays.add(e, "insert-step", {
          position: outlet
            ? { left: outlet.x - e.x, top: outlet.y - e.y }
            : { right: 0, top: e.height / 2 },
          html: button,
          scale: true,
        });
      }
    };
    select();
    v.on("import.done", select);
    return () => v.off("import.done", select);
  }, [selectedId, doc?.xml, busy]);
  function changeZoom(factor) {
    if (!viewer.current || !doc) return;
    const canvas = viewer.current.get("canvas");
    canvas.zoom(Math.min(2, Math.max(0.15, canvas.zoom() * factor)), "auto");
  }
  return (
    <main className="canvas-panel" aria-label="Process diagram">
      <div className="canvas-heading">
        <h1>{title}</h1>
        <p>
          {doc?.counts.lanes || 0} lanes <span>·</span> {doc?.counts.steps || 0}{" "}
          steps
        </p>
      </div>
      <div
        className="diagram-viewport"
        ref={container}
        data-testid="diagram-canvas"
      />
      {!doc && !busy ? (
        <div className="canvas-empty">
          Create a diagram or import a BPMN file to get started.
        </div>
      ) : null}
      <div className="canvas-bottom">
        <div className="zoom-tools">
          <button
            title="Zoom out"
            aria-label="Zoom out"
            onClick={() => changeZoom(0.8)}
          >
            <Minus size={16} />
          </button>
          <span>{zoom}%</span>
          <button
            title="Zoom in"
            aria-label="Zoom in"
            onClick={() => changeZoom(1.25)}
          >
            <Plus size={16} />
          </button>
        </div>
        <button
          className="icon-button fit-button"
          title="Fit diagram"
          aria-label="Fit diagram"
          onClick={fit}
        >
          <Maximize size={17} />
        </button>
        <span className="layout-hint">
          <LockKeyhole size={14} /> Layout managed automatically
        </span>
      </div>
      {busy ? (
        <div className="canvas-loading" role="status">
          <LoaderCircle size={18} className="spin" /> Arranging process…
        </div>
      ) : null}
    </main>
  );
});
