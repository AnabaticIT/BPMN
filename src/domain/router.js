const GRID = 10;
const pointKey = (x, y) => `${x},${y}`;
class Heap {
  data = [];
  push(item) {
    const a = this.data;
    a.push(item);
    let i = a.length - 1;
    while (i) {
      const p = (i - 1) >> 1;
      if (a[p].f <= item.f) break;
      a[i] = a[p];
      i = p;
    }
    a[i] = item;
  }
  pop() {
    const a = this.data,
      first = a[0],
      last = a.pop();
    if (a.length) {
      let i = 0;
      while (true) {
        let c = i * 2 + 1;
        if (c >= a.length) break;
        if (c + 1 < a.length && a[c + 1].f < a[c].f) c++;
        if (a[c].f >= last.f) break;
        a[i] = a[c];
        i = c;
      }
      a[i] = last;
    }
    return first;
  }
}
export const intersects = (a, b, padding = 0) =>
  a.x < b.x + b.width + padding &&
  a.x + a.width + padding > b.x &&
  a.y < b.y + b.height + padding &&
  a.y + a.height + padding > b.y;
export function compact(points) {
  const out = [];
  for (const p of points) {
    if (out.length && out.at(-1).x === p.x && out.at(-1).y === p.y) continue;
    while (
      out.length > 1 &&
      ((out.at(-2).x === out.at(-1).x && out.at(-1).x === p.x) ||
        (out.at(-2).y === out.at(-1).y && out.at(-1).y === p.y))
    )
      out.pop();
    out.push(p);
  }
  return out;
}
export function makeRouter(obstacles, bounds) {
  const blocked = new Set(),
    used = new Map();
  const snap = (value) => Math.round(value / GRID);
  for (const r of obstacles) {
    for (
      let x = Math.floor((r.x - 10) / GRID);
      x <= Math.ceil((r.x + r.width + 10) / GRID);
      x++
    ) {
      for (
        let y = Math.floor((r.y - 10) / GRID);
        y <= Math.ceil((r.y + r.height + 10) / GRID);
        y++
      )
        blocked.add(pointKey(x, y));
    }
  }
  const minX = Math.floor(bounds.x / GRID),
    minY = Math.floor(bounds.y / GRID),
    maxX = Math.ceil((bounds.x + bounds.width) / GRID),
    maxY = Math.ceil((bounds.y + bounds.height) / GRID);
  return function route(source, target) {
    const boundary = source.element?.$type === "bpmn:BoundaryEvent";
    const ports = [
      boundary
        ? { x: source.x + source.width / 2, y: source.y + source.height }
        : { x: source.x + source.width, y: source.y + source.height / 2 },
      { x: target.x, y: target.y + target.height / 2 },
    ];
    const start = {
      x: snap(ports[0].x) + (boundary ? 0 : 3),
      y: snap(ports[0].y) + (boundary ? 3 : 0),
      dir: boundary ? 1 : 0,
      g: 0,
    };
    const end = { x: snap(ports[1].x) - 3, y: snap(ports[1].y) };
    const open = new Heap(),
      costs = new Map();
    const heuristic = (x, y) => Math.abs(x - end.x) + Math.abs(y - end.y);
    start.f = heuristic(start.x, start.y);
    open.push(start);
    let finish,
      count = 0;
    const dirs = [
      [1, 0],
      [0, 1],
      [-1, 0],
      [0, -1],
    ];
    while (open.data.length && count++ < 250000) {
      const n = open.pop(),
        nk = `${n.x},${n.y},${n.dir}`;
      if ((costs.get(nk) ?? Infinity) < n.g) continue;
      if (n.x === end.x && n.y === end.y) {
        finish = n;
        break;
      }
      for (let dir = 0; dir < 4; dir++) {
        const x = n.x + dirs[dir][0],
          y = n.y + dirs[dir][1],
          pk = pointKey(x, y),
          key = `${pk},${dir}`;
        if (x < minX || y < minY || x > maxX || y > maxY || blocked.has(pk))
          continue;
        const g = n.g + 1 + (dir !== n.dir ? 3 : 0) + (used.get(pk) || 0) * 3;
        if ((costs.get(key) ?? Infinity) <= g) continue;
        costs.set(key, g);
        open.push({ x, y, dir, g, f: g + heuristic(x, y), prev: n });
      }
    }
    if (!finish) {
      const error = new Error("Automatic routing needs more space.");
      error.code = "LAYOUT_SPACE";
      throw error;
    }
    const path = [];
    for (let n = finish; n; n = n.prev) {
      path.push({ x: n.x * GRID, y: n.y * GRID });
      const key = pointKey(n.x, n.y);
      used.set(key, (used.get(key) || 0) + 1);
    }
    return compact([ports[0], ...path.reverse(), ports[1]]);
  };
}
