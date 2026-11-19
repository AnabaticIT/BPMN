import { useEffect, useRef, useState } from "react";
import { familyLawTemplates } from "./domain/family-law";
const STORAGE_KEY = "bpmn-studio:v1";
function load() {
  try {
    const data = JSON.parse(localStorage.getItem(STORAGE_KEY));
    if (data?.version === 1 && Array.isArray(data.documents)) return data;
  } catch {
    /* A corrupt store is retained until the first successful explicit save. */
  }
  return { version: 1, active: null, documents: [] };
}
export function useWorkspace() {
  const [library, setLibrary] = useState(load);
  const libraryRef = useRef(library);
  const [doc, setDoc] = useState(null);
  const docRef = useRef(null),
    worker = useRef(null),
    pending = useRef(new Map()),
    nextId = useRef(0);
  const history = useRef({ past: [], future: [] });
  const [busy, setBusy] = useState(true),
    [error, setError] = useState(""),
    [saved, setSaved] = useState(true);
  const [selectedId, setSelectedId] = useState(null);
  const [title, setTitle] = useState("Purchase approval");
  const activeId = useRef(library.active || crypto.randomUUID());
  const titleRef = useRef(title);
  const request = (input) =>
    new Promise((resolve, reject) => {
      const requestId = ++nextId.current;
      pending.current.set(requestId, { resolve, reject });
      worker.current.postMessage({ requestId, ...input });
    });
  function persist(result, name = titleRef.current) {
    const row = {
      id: activeId.current,
      title: name,
      xml: result.xml,
      updated: Date.now(),
    };
    const next = {
      version: 1,
      active: row.id,
      documents: [
        row,
        ...libraryRef.current.documents.filter((d) => d.id !== row.id),
      ],
    };
    libraryRef.current = next;
    setLibrary(next);
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
      setSaved(true);
    } catch {
      setSaved(false);
      setError(
        "Browser storage is full or unavailable. Download your BPMN file to keep these changes.",
      );
    }
  }
  function accept(result, name, record = false) {
    if (record && docRef.current) {
      history.current.past.push(docRef.current.xml);
      if (history.current.past.length > 50) history.current.past.shift();
      history.current.future = [];
    }
    docRef.current = result;
    setDoc(result);
    if (name !== undefined) {
      titleRef.current = name;
      setTitle(name);
    }
    if (result.selectedId !== undefined) setSelectedId(result.selectedId);
    persist(result, name);
  }
  useEffect(() => {
    const w = new Worker(
      new URL("./domain/engine.worker.js", import.meta.url),
      { type: "module" },
    );
    worker.current = w;
    w.onmessage = ({ data }) => {
      const promise = pending.current.get(data.requestId);
      if (!promise) return;
      pending.current.delete(data.requestId);
      data.error
        ? promise.reject(new Error(data.error))
        : promise.resolve(data.result);
    };
    w.onerror = () => {
      for (const p of pending.current.values())
        p.reject(
          new Error("The diagram engine could not start. Reload to retry."),
        );
      pending.current.clear();
      setBusy(false);
    };
    const stored = libraryRef.current.documents.find(
      (d) => d.id === activeId.current,
    );
    request(stored ? { xml: stored.xml } : { template: "Purchase approval" })
      .then((result) => {
        accept(result, stored?.title || "Purchase approval");
        setSelectedId(
          result.elements.find((e) => e.name === "Review request")?.id || null,
        );
      })
      .catch((e) => setError(e.message))
      .finally(() => setBusy(false));
    return () => {
      w.terminate();
      pending.current.clear();
    };
  }, []);
  async function run(input, options = {}) {
    if (busy || !worker.current) return;
    setBusy(true);
    setError("");
    try {
      const result = await request(input);
      if (options.newId) activeId.current = options.newId;
      if (options.resetHistory) history.current = { past: [], future: [] };
      accept(result, options.title, options.record);
      if (options.resetHistory)
        setSelectedId(result.elements.find((e) => e.isTask)?.id || null);
      return result;
    } catch (e) {
      setError(e.message);
      return null;
    } finally {
      setBusy(false);
    }
  }
  const edit = (action) =>
    run({ xml: docRef.current.xml, action }, { record: true });
  async function undo(redo = false) {
    const h = history.current,
      from = redo ? h.future : h.past,
      to = redo ? h.past : h.future;
    if (!from.length || busy) return;
    const xml = from.at(-1),
      current = docRef.current.xml;
    const result = await run({ xml });
    if (result) {
      from.pop();
      to.push(current);
      setSelectedId(null);
    }
  }
  function rename(name) {
    titleRef.current = name;
    setTitle(name);
    if (docRef.current) persist(docRef.current, name);
  }
  return {
    doc,
    title,
    rename,
    library: library.documents,
    busy,
    saved,
    error,
    setError,
    selectedId,
    select: setSelectedId,
    edit,
    undo,
    canUndo: history.current.past.length > 0,
    canRedo: history.current.future.length > 0,
    reflow: () => run({ xml: docRef.current.xml }),
    newDiagram: (name) =>
      run(
        { template: name },
        {
          newId: crypto.randomUUID(),
          title: familyLawTemplates.find((t) => t.id === name)?.title || name,
          resetHistory: true,
        },
      ),
    importXML: (xml, name) =>
      run(
        { xml },
        { newId: crypto.randomUUID(), title: name, resetHistory: true },
      ),
    open: (item) =>
      run(
        { xml: item.xml },
        { newId: item.id, title: item.title, resetHistory: true },
      ),
  };
}
