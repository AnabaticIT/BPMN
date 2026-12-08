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
export function makeRouter(
  obstacles,
  bounds,
  plannedEdges = [],
  existingRoutes = [],
  separators = [],
) {
  const blocked = new Set(),
    used = new Map(),
    ends = new Map();
  // Lines that share a source or a target may share a trunk without cost.
  const mark = (key, source, target) => {
    used.set(key, (used.get(key) || 0) + 1);
    if (!ends.has(key)) ends.set(key, []);
    ends.get(key).push([source, target]);
  };
  const sameEnd = (key, source, target) =>
    (ends.get(key) || []).filter(([a, b]) => a === source || b === target)
      .length;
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
  const alongSeparator = (x, y, dir) =>
    (dir === 0 || dir === 2) &&
    separators.some(
      (s) =>
        Math.abs(y * GRID - s.y) <= GRID &&
        x * GRID >= s.x &&
        x * GRID <= s.x + s.width,
    );
  const vectors = [
    [1, 0],
    [0, 1],
    [-1, 0],
    [0, -1],
  ];
  const port = (r, side) => ({
    x: r.x + (side === 0 ? r.width : side === 2 ? 0 : r.width / 2),
    y: r.y + (side === 1 ? r.height : side === 3 ? 0 : r.height / 2),
  });
  const clearFace = (node, s) =>
    [2, 3].every((n) => {
      const p = port(node, s);
      return !blocked.has(
        pointKey(snap(p.x) + vectors[s][0] * n, snap(p.y) + vectors[s][1] * n),
      );
    });
  function preferred(source, target) {
    const boundary = source.element?.$type === "bpmn:BoundaryEvent";
    const backward = target.x + target.width / 2 < source.x + source.width / 2;
    const returning = plannedEdges.some(
      (e) => e.source === source && e.target === target && e.returning,
    );
    const targetOut = plannedEdges.filter((e) => e.source === target);
    let sourceSide = boundary ? 1 : backward ? 2 : 0;
    let targetSide = backward ? 0 : 2;
    if (
      !boundary &&
      source.x + source.width / 2 === target.x + target.width / 2
    ) {
      const down = target.y > source.y,
        side = down ? 1 : 3,
        other = down ? 3 : 1;
      const a = port(source, side),
        b = port(target, other);
      const clear = (p, direction) =>
        [2, 3].every(
          (n) =>
            !blocked.has(
              pointKey(
                snap(p.x) + vectors[direction][0] * n,
                snap(p.y) + vectors[direction][1] * n,
              ),
            ),
        );
      if (clear(a, side) && clear(b, other)) {
        sourceSide = side;
        targetSide = other;
      }
    }
    // Compaction can put a short forward path's split slightly left of the
    // return run. Its branch still approaches the run from the right; using
    // raw x coordinates here would take the returning task's left outlet.
    if (
      !boundary &&
      returning &&
      targetOut.length &&
      targetOut.every((e) => e.returning) &&
      source.y + source.height / 2 !== target.y + target.height / 2
    ) {
      sourceSide = source.y < target.y ? 1 : 3;
      targetSide = 0;
    }
    // A loop leaves and re-enters on the same vertical side, so its line runs
    // in the gap above or below the row instead of wrapping around it.
    if (
      !boundary &&
      returning &&
      backward &&
      !(targetOut.length && targetOut.every((e) => e.returning))
    ) {
      const sy = source.y + source.height / 2,
        ty = target.y + target.height / 2;
      const side = ty > sy ? 1 : 3;
      const free = (node, s) =>
        [2, 3].every((n) => {
          const p = port(node, s);
          return !blocked.has(
            pointKey(
              snap(p.x) + vectors[s][0] * n,
              snap(p.y) + vectors[s][1] * n,
            ),
          );
        });
      if (sy === ty) {
        const pick = [3, 1].find((s) => free(source, s) && free(target, s));
        if (pick !== undefined) return [pick, pick];
      } else {
        // A return to a step on another row comes around into the step's
        // right face, unless a line along its row already leaves there.
        const rightUsed = plannedEdges.some(
          (e) =>
            (e.source === target || e.target === target) &&
            e.source !== source &&
            (e.source === target ? e.target : e.source).x > target.x &&
            (e.source === target ? e.target : e.source).y <
              target.y + target.height &&
            (e.source === target ? e.target : e.source).y +
              (e.source === target ? e.target : e.source).height >
              target.y,
        );
        if (!rightUsed && free(source, side) && free(target, 0))
          return [side, 0];
        if (free(source, side) && free(target, (side + 2) % 4))
          return [side, (side + 2) % 4];
      }
    }
    // A gateway's branch to another row leaves the face toward that row,
    // and a merge from another row enters its gateway from that side, so
    // the straight path keeps the horizontal faces to itself.
    if (!returning && !backward && !boundary) {
      const sy = source.y + source.height / 2,
        ty = target.y + target.height / 2;
      if (sy !== ty && source.element?.$type?.endsWith("Gateway")) {
        const side = ty > sy ? 1 : 3;
        if (clearFace(source, side)) sourceSide = side;
      } else if (sy !== ty && target.element?.$type?.endsWith("Gateway")) {
        const side = sy > ty ? 1 : 3;
        if (clearFace(target, side)) targetSide = side;
      }
    }
    // A gateway's second branch to a later step on the same row cannot run
    // straight through the steps between; it leaves over the top, so the
    // straight branch keeps the right face to itself.
    if (
      !returning &&
      !backward &&
      !boundary &&
      source.y + source.height / 2 === target.y + target.height / 2 &&
      source.element?.$type?.endsWith("Gateway")
    ) {
      const mine = plannedEdges.find(
        (e) => e.source === source && e.target === target,
      );
      const siblings = plannedEdges.filter(
        (e) => e.source === source && e !== mine,
      );
      if (
        mine &&
        !mine.straight &&
        siblings.some(
          (e) =>
            e.straight &&
            e.target.y + e.target.height / 2 === source.y + source.height / 2,
        ) &&
        clearFace(source, 3)
      ) {
        sourceSide = 3;
        if (clearFace(target, 3)) targetSide = 3;
      }
    }
    // A returning branch leaves the top of its gateway, away from the
    // forward incoming line on the left. Task return entries stay at the
    // face center; orthogonal routing handles separation in the canvas.
    if (
      source.element?.$type?.endsWith("Gateway") &&
      target.y + target.height / 2 < source.y &&
      sourceSide === 2
    ) {
      const north = port(source, 3);
      if (
        ![2, 3].some((n) =>
          blocked.has(pointKey(snap(north.x), snap(north.y) - n)),
        )
      )
        sourceSide = 3;
    }
    return [sourceSide, targetSide];
  }
  function attempt(source, target, sourceSide, targetSide) {
    const ports = [port(source, sourceSide), port(target, targetSide)];
    const start = {
      x: snap(ports[0].x) + vectors[sourceSide][0] * 2,
      y: snap(ports[0].y) + vectors[sourceSide][1] * 2,
      dir: sourceSide,
      g: 0,
    };
    const end = {
      x: snap(ports[1].x) + vectors[targetSide][0] * 2,
      y: snap(ports[1].y) + vectors[targetSide][1] * 2,
    };
    const arrival = (targetSide + 2) % 4;
    const dx = vectors[sourceSide][0],
      dy = vectors[sourceSide][1];
    // Preserve a clear horizontal or vertical line instead of inventing bends.
    if (
      sourceSide === arrival &&
      (dx
        ? start.y === end.y && (end.x - start.x) * dx >= 0
        : start.x === end.x && (end.y - start.y) * dy >= 0)
    ) {
      const length = Math.abs(end.x - start.x) + Math.abs(end.y - start.y);
      const cells = Array.from({ length: length + 1 }, (_, i) =>
        pointKey(start.x + dx * i, start.y + dy * i),
      );
      if (
        cells.every(
          (key, i) =>
            !blocked.has(key) &&
            !alongSeparator(start.x + dx * i, start.y + dy * i, sourceSide) &&
            !reservedStub(key, source, target, sourceSide, targetSide) &&
            !travel.has(
              `${start.x + dx * i},${start.y + dy * i},${(sourceSide + 2) % 4}`,
            ) &&
            (i === 0 || i === length || !used.has(key)),
        )
      ) {
        cells.forEach((key) => mark(key, source, target));
        return ports;
      }
    }
    // Expanded subprocesses can be thousands of grid cells wide. Try their
    // visibility gutters before a cell-by-cell search; each candidate still
    // observes the same body, port-corridor and direction reservations.
    if (Math.abs(start.x - end.x) + Math.abs(start.y - end.y) > 200) {
      const candidates = [
        [start, { x: start.x, y: end.y }, end],
        [start, { x: end.x, y: start.y }, end],
      ];
      const ys = new Set([minY, maxY]),
        xs = new Set([minX, maxX]);
      for (const r of obstacles) {
        ys.add(Math.floor((r.y - 40) / GRID));
        ys.add(Math.ceil((r.y + r.height + 40) / GRID));
        xs.add(Math.floor((r.x - 40) / GRID));
        xs.add(Math.ceil((r.x + r.width + 40) / GRID));
      }
      for (const y of ys)
        if (y >= minY && y <= maxY)
          candidates.push([start, { x: start.x, y }, { x: end.x, y }, end]);
      for (const x of xs)
        if (x >= minX && x <= maxX)
          candidates.push([start, { x, y: start.y }, { x, y: end.y }, end]);
      const length = (path) =>
        path
          .slice(1)
          .reduce(
            (n, p, i) =>
              n + Math.abs(p.x - path[i].x) + Math.abs(p.y - path[i].y),
            0,
          );
      candidates.sort((a, b) => length(a) - length(b));
      for (const candidate of candidates) {
        const path = candidate.filter(
          (p, i) =>
            !i || p.x !== candidate[i - 1].x || p.y !== candidate[i - 1].y,
        );
        const cells = [];
        let previous = sourceSide,
          valid = true;
        for (let i = 1; i < path.length && valid; i++) {
          const a = path[i - 1],
            b = path[i];
          const dir = b.x > a.x ? 0 : b.y > a.y ? 1 : b.x < a.x ? 2 : 3;
          if (dir === (previous + 2) % 4) {
            valid = false;
            break;
          }
          previous = dir;
          let x = a.x,
            y = a.y;
          while (true) {
            const key = pointKey(x, y);
            if (
              x < minX ||
              x > maxX ||
              y < minY ||
              y > maxY ||
              blocked.has(key) ||
              alongSeparator(x, y, dir) ||
              reservedStub(key, source, target, sourceSide, targetSide) ||
              travel.has(`${x},${y},${(dir + 2) % 4}`)
            ) {
              valid = false;
              break;
            }
            cells.push(key);
            if (x === b.x && y === b.y) break;
            x += vectors[dir][0];
            y += vectors[dir][1];
          }
        }
        if (!valid || previous !== arrival) continue;
        cells.forEach((key) => mark(key, source, target));
        return compact([
          ports[0],
          ...path.map((p) => ({ x: p.x * GRID, y: p.y * GRID })),
          ports[1],
        ]);
      }
    }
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
      // The last cell is two cells out from the face; a line may turn
      // into it there, as a line may turn right after leaving its source.
      if (n.x === end.x && n.y === end.y && n.dir !== (arrival + 2) % 4) {
        finish = n;
        break;
      }
      for (let dir = 0; dir < 4; dir++) {
        if (dir === (n.dir + 2) % 4) continue;
        const x = n.x + dirs[dir][0],
          y = n.y + dirs[dir][1],
          pk = pointKey(x, y),
          key = `${pk},${dir}`;
        if (
          x < minX ||
          y < minY ||
          x > maxX ||
          y > maxY ||
          blocked.has(pk) ||
          alongSeparator(x, y, dir) ||
          reservedStub(pk, source, target, sourceSide, targetSide) ||
          travel.has(`${x},${y},${(dir + 2) % 4}`)
        )
          continue;
        // Neighbouring parallel lines read as one bundle; keep them a cell apart.
        const side =
          dir === 0 || dir === 2
            ? (used.get(pointKey(x, y - 1)) || 0) +
              (used.get(pointKey(x, y + 1)) || 0)
            : (used.get(pointKey(x - 1, y)) || 0) +
              (used.get(pointKey(x + 1, y)) || 0);
        const g =
          n.g +
          1 +
          (dir !== n.dir ? 4 : 0) +
          ((used.get(pk) || 0) - sameEnd(pk, source, target)) * 3 +
          side * 2;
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
      mark(pointKey(n.x, n.y), source, target);
    }
    return compact([ports[0], ...path.reverse(), ports[1]]);
  }
  const claims = new Map(),
    plans = new Map(),
    planned = new Map(),
    incidences = new Map(),
    travel = new Set();
  const claim = (node) => {
    if (!claims.has(node))
      claims.set(node, { incoming: new Set(), outgoing: new Set() });
    return claims.get(node);
  };
  function clear(node, side, outgoing) {
    if (outgoing && node.element?.$type === "bpmn:BoundaryEvent" && side !== 1)
      return false;
    const p = port(node, side),
      [dx, dy] = vectors[side];
    return [2, 3].every((n) => {
      const x = snap(p.x) + dx * n,
        y = snap(p.y) + dy * n;
      return (
        x >= minX &&
        x <= maxX &&
        y >= minY &&
        y <= maxY &&
        !blocked.has(pointKey(x, y))
      );
    });
  }
  for (const edge of existingRoutes) {
    for (const [node, p, outgoing] of [
      [edge.source, edge.points[0], true],
      [edge.target, edge.points.at(-1), false],
    ]) {
      const side = [0, 1, 2, 3].find((side) => {
        const q = port(node, side);
        return q.x === p.x && q.y === p.y;
      });
      if (side !== undefined)
        claim(node)[outgoing ? "outgoing" : "incoming"].add(side);
    }
    remember(edge.points, true);
  }
  const sideCost = (side, preferred) =>
    side === preferred ? 0 : side === (preferred + 2) % 4 ? 80 : 40;
  // Allocate face roles for all incident flows before routing. This prevents an
  // early return from taking the only face needed by the main forward flow.
  for (const edge of plannedEdges) {
    const sides = preferred(edge.source, edge.target),
      weight = edge.returning ? 1 : 4;
    for (const [node, outgoing, side] of [
      [edge.source, true, sides[0]],
      [edge.target, false, sides[1]],
    ]) {
      if (!incidences.has(node)) incidences.set(node, []);
      incidences
        .get(node)
        .push({ outgoing, side, weight, straight: edge.straight });
    }
  }
  for (const [node, incident] of incidences) {
    let best, bestScore;
    for (let mask = 0; mask < 16; mask++) {
      const fixed = claim(node);
      if (
        [...fixed.outgoing].some((side) => !(mask & (1 << side))) ||
        [...fixed.incoming].some((side) => mask & (1 << side))
      )
        continue;
      let cost = 0,
        straightCost = 0,
        flexibility = 0;
      for (const item of incident) {
        const choices = [0, 1, 2, 3].filter(
          (side) =>
            Boolean(mask & (1 << side)) === item.outgoing &&
            clear(node, side, item.outgoing),
        );
        const penalty = choices.length
          ? Math.min(...choices.map((side) => sideCost(side, item.side)))
          : Infinity;
        cost += penalty * item.weight;
        if (item.straight) straightCost += penalty;
        flexibility += choices.length ? 1 / choices.length : Infinity;
      }
      // Preserve feasible straight runs before balancing other directions.
      // Flexibility breaks exact ties; it must not outweigh direction costs
      // when a gateway has many branches.
      const score = [straightCost, cost, flexibility];
      const better =
        !bestScore ||
        score.some(
          (value, i) =>
            value < bestScore[i] &&
            score.slice(0, i).every((v, j) => v === bestScore[j]),
        );
      if (Number.isFinite(cost) && better) {
        bestScore = score;
        best = mask;
      }
    }
    if (best !== undefined) {
      plans.set(node, best);
      // Remember the faces the plan actually expects to use; only those
      // reserve their approach corridors.
      const faces = new Set();
      for (const item of incident) {
        const choices = [0, 1, 2, 3].filter(
          (side) =>
            Boolean(best & (1 << side)) === item.outgoing &&
            clear(node, side, item.outgoing),
        );
        if (choices.length)
          faces.add(
            choices.reduce((a, b) =>
              sideCost(b, item.side) < sideCost(a, item.side) ? b : a,
            ),
          );
      }
      planned.set(node, faces);
    }
  }
  // Keep future endpoint approaches clear of unrelated connections, even if
  // those connections are routed first in the imported XML.
  const stubOwners = new Map();
  for (const node of incidences.keys())
    for (let side = 0; side < 4; side++) {
      if (!clear(node, side, false)) continue;
      if (planned.has(node) && !planned.get(node).has(side)) continue;
      const p = port(node, side),
        [dx, dy] = vectors[side];
      for (const n of [2, 3]) {
        const key = pointKey(snap(p.x) + dx * n, snap(p.y) + dy * n);
        if (!stubOwners.has(key)) stubOwners.set(key, []);
        stubOwners.get(key).push({ node, side });
      }
    }
  function reservedStub(key, source, target, sourceSide, targetSide) {
    return (stubOwners.get(key) || []).some(({ node, side }) =>
      node === source
        ? side !== sourceSide
        : node === target
          ? side !== targetSide
          : true,
    );
  }
  function stubConflict(node, side, outgoing) {
    const p = port(node, side),
      [dx, dy] = vectors[side];
    let x = snap(p.x) + (outgoing ? 0 : dx * 3),
      y = snap(p.y) + (outgoing ? 0 : dy * 3);
    const dir = outgoing ? side : (side + 2) % 4;
    for (let n = 0; n < 3; n++) {
      const nx = x + vectors[dir][0],
        ny = y + vectors[dir][1];
      if (travel.has(`${nx},${ny},${(dir + 2) % 4}`)) return true;
      x = nx;
      y = ny;
    }
    return false;
  }
  function remember(points, seed = false) {
    for (let i = 1; i < points.length; i++) {
      let x = snap(points[i - 1].x),
        y = snap(points[i - 1].y);
      const tx = snap(points[i].x),
        ty = snap(points[i].y);
      if (x !== tx && y !== ty)
        throw new Error("Only orthogonal connections may be reserved.");
      const dir = tx > x ? 0 : ty > y ? 1 : tx < x ? 2 : 3;
      while (x !== tx || y !== ty) {
        travel.add(`${x},${y},${dir}`);
        if (seed) used.set(pointKey(x, y), (used.get(pointKey(x, y)) || 0) + 1);
        x += vectors[dir][0];
        y += vectors[dir][1];
      }
    }
  }
  return function route(source, target) {
    const primary = preferred(source, target);
    // The planned faces are tried first. If they leave no feasible route
    // (a flow returning to its own activity, for example), any free face
    // that keeps incoming and outgoing apart is accepted.
    for (const strict of [true, false]) {
      const candidates = [];
      for (let a = 0; a < 4; a++)
        for (let b = 0; b < 4; b++) {
          if (!clear(source, a, true) || !clear(target, b, false)) continue;
          if (strict && plans.has(source) && !(plans.get(source) & (1 << a)))
            continue;
          if (strict && plans.has(target) && plans.get(target) & (1 << b))
            continue;
          if (claim(source).incoming.has(a) || claim(target).outgoing.has(b))
            continue;
          const p = port(source, a),
            q = port(target, b);
          candidates.push({
            a,
            b,
            cost:
              sideCost(a, primary[0]) +
              sideCost(b, primary[1]) +
              (Math.abs(p.x - q.x) + Math.abs(p.y - q.y)) / 1000,
          });
        }
      candidates.sort((a, b) => a.cost - b.cost);
      for (const c of candidates) {
        if (
          strict &&
          (stubConflict(source, c.a, true) || stubConflict(target, c.b, false))
        )
          continue;
        try {
          const points = attempt(source, target, c.a, c.b);
          claim(source).outgoing.add(c.a);
          claim(target).incoming.add(c.b);
          remember(points);
          return points;
        } catch (error) {
          if (error.code !== "LAYOUT_SPACE") throw error;
        }
      }
    }
    const error = new Error(
      "Automatic routing needs more space for distinct incoming and outgoing faces.",
    );
    error.detail = `${source.element?.id} -> ${target.element?.id}`;
    error.code = "LAYOUT_SPACE";
    throw error;
  };
}
