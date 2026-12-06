import { is } from "../src/domain/model";
const inter = (a, b, pad = 0) =>
  a.x < b.x + b.width + pad &&
  b.x < a.x + a.width + pad &&
  a.y < b.y + b.height + pad &&
  b.y < a.y + a.height + pad;
const segs = (pts) => pts.slice(1).map((p, i) => [pts[i], p]);
function segHitsRect([a, b], r) {
  const x1 = Math.min(a.x, b.x),
    x2 = Math.max(a.x, b.x),
    y1 = Math.min(a.y, b.y),
    y2 = Math.max(a.y, b.y);
  return (
    x1 < r.x + r.width - 1 &&
    x2 > r.x + 1 &&
    y1 < r.y + r.height - 1 &&
    y2 > r.y + 1
  );
}
function cross([a, b], [c, d]) {
  const h1 = a.y === b.y,
    h2 = c.y === d.y;
  if (h1 === h2) return false;
  const [h, v] = h1
    ? [
        [a, b],
        [c, d],
      ]
    : [
        [c, d],
        [a, b],
      ];
  const hx1 = Math.min(h[0].x, h[1].x),
    hx2 = Math.max(h[0].x, h[1].x);
  const vy1 = Math.min(v[0].y, v[1].y),
    vy2 = Math.max(v[0].y, v[1].y);
  return v[0].x > hx1 && v[0].x < hx2 && h[0].y > vy1 && h[0].y < vy2;
}
function overlapColinear([a, b], [c, d]) {
  if (a.y === b.y && c.y === d.y && a.y === c.y) {
    const lo = Math.max(Math.min(a.x, b.x), Math.min(c.x, d.x)),
      hi = Math.min(Math.max(a.x, b.x), Math.max(c.x, d.x));
    return hi - lo > 0;
  }
  if (a.x === b.x && c.x === d.x && a.x === c.x) {
    const lo = Math.max(Math.min(a.y, b.y), Math.min(c.y, d.y)),
      hi = Math.min(Math.max(a.y, b.y), Math.max(c.y, d.y));
    return hi - lo > 0;
  }
  return false;
}
export function metrics(g) {
  const out = {
    overlaps: [],
    labelHits: [],
    edgeThroughShape: [],
    nonOrthogonal: 0,
    crossings: 0,
    colinear: 0,
    bends: 0,
  };
  const nodes = g.shapes
    .filter((s) => !is(s.element, "Group"))
    .filter(
      (s) =>
        is(s.element, "FlowNode") ||
        is(s.element, "Artifact") ||
        is(s.element, "DataObjectReference") ||
        is(s.element, "DataStoreReference"),
    );
  const flowish = nodes.filter(
    (s) => !is(s.element, "SubProcess") || !s.element.flowElements?.length,
  );
  for (let i = 0; i < flowish.length; i++)
    for (let j = i + 1; j < flowish.length; j++) {
      const a = flowish[i],
        b = flowish[j];
      if (
        a.element.attachedToRef === b.element ||
        b.element.attachedToRef === a.element
      )
        continue;
      if (inter(a, b)) out.overlaps.push([a.element.id, b.element.id]);
    }
  const labels = [
    ...g.shapes
      .filter((s) => s.label)
      .map((s) => ({ id: s.element.id, r: s.label })),
    ...g.connections
      .filter((c) => c.label)
      .map((c) => ({ id: c.element.id, r: c.label })),
  ];
  for (const l of labels) {
    for (const s of flowish)
      if (s.element.id !== l.id && inter(l.r, s))
        out.labelHits.push([l.id, s.element.id]);
    for (const m of labels)
      if (m.id < l.id && inter(l.r, m.r)) out.labelHits.push([l.id, m.id]);
  }
  for (const c of g.connections) {
    const src = c.element.sourceRef,
      tgt = c.element.targetRef;
    out.bends += Math.max(0, c.points.length - 2);
    for (const s of segs(c.points)) {
      if (s[0].x !== s[1].x && s[0].y !== s[1].y) out.nonOrthogonal++;
      for (const n of flowish) {
        if (n.element === src || n.element === tgt) continue;
        if (
          n.element === src?.attachedToRef ||
          n.element === tgt?.attachedToRef
        )
          continue;
        if (
          is(c.element, "MessageFlow") &&
          (n.element.$parent === src || n.element.$parent === tgt)
        )
          continue;
        if (segHitsRect(s, n))
          out.edgeThroughShape.push([c.element.id, n.element.id]);
      }
    }
  }
  const allSegs = g.connections.flatMap((c) =>
    segs(c.points).map((s) => ({ s, c })),
  );
  for (let i = 0; i < allSegs.length; i++)
    for (let j = i + 1; j < allSegs.length; j++) {
      if (allSegs[i].c === allSegs[j].c) continue;
      const e1 = allSegs[i].c.element,
        e2 = allSegs[j].c.element;
      const shared =
        e1.sourceRef === e2.sourceRef || e1.targetRef === e2.targetRef;
      if (cross(allSegs[i].s, allSegs[j].s)) out.crossings++;
      if (!shared && overlapColinear(allSegs[i].s, allSegs[j].s))
        out.colinear++;
    }
  // Space: canvas bounds vs object area
  const all = g.shapes;
  const minX = Math.min(...all.map((s) => s.x)),
    minY = Math.min(...all.map((s) => s.y));
  const maxX = Math.max(...all.map((s) => s.x + s.width)),
    maxY = Math.max(...all.map((s) => s.y + s.height));
  const area = flowish.reduce((a, s) => a + s.width * s.height, 0);
  out.width = maxX - minX;
  out.height = maxY - minY;
  out.density = +(area / ((maxX - minX) * (maxY - minY))).toFixed(3);
  // Empty rows/columns: gaps in x-projection larger than 140 inside a scope (per lane)
  out.emptyBands = emptyBands(g);
  return out;
}
function emptyBands(g) {
  // For each lane/pool shape, find horizontal gaps between consecutive node intervals within it
  const res = [];
  const containers = g.shapes.filter(
    (s) =>
      is(s.element, "Lane") ||
      (is(s.element, "Participant") && !s.element.processRef?.laneSets?.length),
  );
  const nodes = g.shapes.filter(
    (s) => is(s.element, "FlowNode") && !is(s.element, "BoundaryEvent"),
  );
  for (const c of containers) {
    const inside = nodes.filter(
      (n) =>
        n.y >= c.y &&
        n.y + n.height <= c.y + c.height &&
        n.x >= c.x &&
        n.x + n.width <= c.x + c.width &&
        !nodes.some(
          (m) =>
            m !== n &&
            is(m.element, "SubProcess") &&
            m.element.flowElements?.length &&
            n.x > m.x &&
            n.x + n.width < m.x + m.width &&
            n.y > m.y &&
            n.y + n.height < m.y + m.height,
        ),
    );
    if (!inside.length) continue;
    const top = Math.min(...inside.map((n) => n.y - (n.label ? 0 : 0)));
    const bottom = Math.max(
      ...inside.map((n) =>
        Math.max(n.y + n.height, n.label ? n.label.y + n.label.height : 0),
      ),
    );
    const slackV = c.height - (bottom - top);
    if (slackV > 120)
      res.push({ id: c.element.id, kind: "verticalSlack", px: slackV });
  }
  return res;
}
export function score(m) {
  return (
    m.overlaps.length * 100 +
    m.labelHits.length * 20 +
    m.edgeThroughShape.length * 50 +
    m.nonOrthogonal * 50 +
    m.crossings * 2 +
    m.colinear * 10
  );
}
