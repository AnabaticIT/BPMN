import { FilePlus2, Folder, X, ArrowUpRight, CircleHelp } from "lucide-react";
import { useEffect, useRef } from "react";
import { familyLawTemplates } from "../domain/family-law";
export function Dialog({ title, onClose, children }) {
  const root = useRef(null);
  useEffect(() => {
    const previous = document.activeElement;
    function trap(e) {
      if (e.key !== "Tab") return;
      const focusable = [
        ...root.current.querySelectorAll(
          "button:not(:disabled),a[href],input,select,textarea",
        ),
      ];
      const first = focusable[0],
        last = focusable.at(-1);
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last?.focus();
      }
      if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first?.focus();
      }
    }
    root.current.addEventListener("keydown", trap);
    return () => {
      root.current?.removeEventListener("keydown", trap);
      previous?.focus();
    };
  }, []);
  return (
    <div className="dialog-backdrop" onClick={onClose}>
      <section
        ref={root}
        className="dialog"
        role="dialog"
        aria-modal="true"
        aria-label={title}
        onClick={(e) => e.stopPropagation()}
      >
        <header>
          <h2>{title}</h2>
          <button
            className="icon-button"
            onClick={onClose}
            autoFocus
            aria-label="Close dialog"
          >
            <X size={20} />
          </button>
        </header>
        {children}
      </section>
    </div>
  );
}
export function LibraryDialog({ items, onOpen, onClose, onNew }) {
  return (
    <Dialog title="My diagrams" onClose={onClose}>
      <p className="dialog-description">
        Saved in this browser, on this device.
      </p>
      <div className="library-list">
        {items.map((item) => (
          <button
            className="library-row"
            key={item.id}
            onClick={() => onOpen(item)}
          >
            <Folder size={22} />
            <span>
              <strong>{item.title}</strong>
              <small>{new Date(item.updated).toLocaleString()}</small>
            </span>
            <ArrowUpRight size={17} />
          </button>
        ))}
      </div>
      <button className="button primary" onClick={onNew}>
        <FilePlus2 size={17} /> New diagram
      </button>
    </Dialog>
  );
}
export function NewDialog({ onCreate, onClose }) {
  return (
    <Dialog title="New diagram" onClose={onClose}>
      <p className="dialog-description">
        Choose a starting point. Every edit is arranged automatically.
      </p>
      <button
        className="template-option"
        onClick={() => onCreate("Untitled process")}
      >
        <FilePlus2 size={24} />
        <span>
          <strong>Blank process</strong>
          <small>A pool, a lane, and start and end events.</small>
        </span>
        <ArrowUpRight size={18} />
      </button>
      <button
        className="template-option"
        onClick={() => onCreate("Purchase approval")}
      >
        <Folder size={24} />
        <span>
          <strong>Purchase approval</strong>
          <small>Three swimlanes, a decision, and a revision loop.</small>
        </span>
        <ArrowUpRight size={18} />
      </button>
      <h3>Family law workflows</h3>
      <p className="dialog-description">
        Australian family law process drafts for solicitor review. Each workflow
        opens as a separate editable diagram.
      </p>
      {familyLawTemplates.map((item) => (
        <button
          className="template-option"
          key={item.id}
          onClick={() => onCreate(item.id)}
        >
          <Folder size={24} />
          <span>
            <strong>{item.title}</strong>
            <small>{item.purpose}</small>
          </span>
          <ArrowUpRight size={18} />
        </button>
      ))}
    </Dialog>
  );
}
export function HelpDialog({ onClose }) {
  return (
    <Dialog title="A process editor that handles the layout" onClose={onClose}>
      <div className="help-content">
        <p>
          Select a step or a connection, then choose an element from the
          palette. The editor inserts it at that point and arranges the process.
        </p>
        <ol>
          <li>
            <strong>Add a lane</strong> to assign responsibility. Move a step
            between lanes through its properties.
          </li>
          <li>
            <strong>Select a gateway</strong> and use Add branch. Click the
            branch connection to edit its condition or mark a default.
          </li>
          <li>
            <strong>Connect existing steps</strong> through the target list.
            Only valid targets are offered.
          </li>
          <li>
            <strong>Click a subprocess</strong> and add elements to build its
            contents.
          </li>
          <li>
            <strong>Validate and export.</strong> Draft XML is always available;
            validated export requires zero errors.
          </li>
        </ol>
        <p>
          Undo: Ctrl/⌘ Z. Redo: Ctrl/⌘ Shift Z. Pan: drag the canvas. Zoom: use
          the controls or Ctrl + mouse wheel.
        </p>
        <p>
          Diagram files stay on this device. Download BPMN files as backups;
          browser storage can be cleared.
        </p>
        <a
          href="https://www.omg.org/spec/BPMN/2.0.2/About-BPMN/"
          target="_blank"
          rel="noreferrer"
        >
          BPMN 2.0.2 specification <ArrowUpRight size={14} />
        </a>
      </div>
    </Dialog>
  );
}
