/* All coordinates are integers on a 0–10000 board, shared across image sizes. */
(function (root) {
  "use strict";
  const SIZE = 10000;
  const keyOf = (r) => [r.x0, r.y0, r.x1, r.y1].join(":");
  const unique = (values) => [...new Set(values)].sort((a, b) => a - b);
  const clamp = (n, min = 0, max = SIZE) => Math.min(max, Math.max(min, Math.round(n)));

  function grid(vertical, horizontal) {
    return [["v", vertical], ["h", horizontal]].flatMap(([axis, count]) =>
      Array.from({ length: count }, (_, i) => ({
        axis, p: Math.round((i + 1) * SIZE / (count + 1)), a: 0, b: SIZE
      }))
    );
  }

  function edgesAt(lines, axis, p) {
    return unique([0, SIZE, ...lines.filter((s) => s.axis !== axis && s.a <= p && p <= s.b).map((s) => s.p)]);
  }

  function nearestEdge(edges, along, tolerance) {
    let best = null;
    for (const edge of edges) {
      if (Math.abs(edge - along) <= tolerance && (best === null || Math.abs(edge - along) < Math.abs(best - along))) best = edge;
    }
    return best;
  }

  function snap(lines, axis, p, along, tolerance) {
    return nearestEdge(edgesAt(lines, axis, p), along, tolerance);
  }

  function draw(lines, axis, p, start, end, tolerance) {
    if (p <= 0 || p >= SIZE || Math.abs(end - start) < Math.max(12, tolerance * 0.4)) return null;
    const edges = edgesAt(lines, axis, p);
    const low = Math.min(start, end);
    const high = Math.max(start, end);
    const a = nearestEdge(edges, low, tolerance) ?? edges.findLast((edge) => edge < low);
    const b = nearestEdge(edges, high, tolerance) ?? edges.find((edge) => edge > high);
    return a < b ? { axis, p, a, b } : null;
  }

  function canInsert(lines, line) {
    if (!line || line.p <= 0 || line.p >= SIZE || line.b - line.a < 12) return false;
    if (snap(lines, line.axis, line.p, line.a, 0) === null || snap(lines, line.axis, line.p, line.b, 0) === null) return false;
    return !lines.some((s) => s.axis === line.axis && s.p === line.p && s.a < line.b && line.a < s.b);
  }

  function layoutSelection(lines, indices) {
    const selected = [...new Set(indices)];
    const axis = lines[selected[0]]?.axis;
    if (!axis || selected.some((i) => lines[i]?.axis !== axis)) return null;
    selected.sort((i, j) => lines[i].p - lines[j].p);
    const selectedSet = new Set(selected);
    const positions = selected.map((i) => lines[i].p);
    if (unique(positions).length !== positions.length) return null;

    const parallel = new Map();
    lines.forEach((s, i) => {
      if (s.axis !== axis) return;
      if (!parallel.has(s.p)) parallel.set(s.p, []);
      parallel.get(s.p).push(i);
    });
    const attached = (p, along) => {
      const owners = (parallel.get(p) || []).filter((i) => lines[i].a <= along && along <= lines[i].b);
      return owners.length > 0 && owners.every((i) => selectedSet.has(i)) ? owners[0] : undefined;
    };
    const fixed = [0, SIZE];
    const joints = new Map();
    lines.forEach((s, i) => {
      if (s.axis === axis) {
        if (!selectedSet.has(i)) fixed.push(s.p);
        return;
      }
      const a = attached(s.a, s.p), b = attached(s.b, s.p);
      if (a === undefined) fixed.push(s.a);
      if (b === undefined) fixed.push(s.b);
      if (a !== undefined || b !== undefined) joints.set(i, { a, b });
    });
    return { selected, positions, fixed: unique(fixed), joints };
  }

  function reposition(lines, layout, positions) {
    const changes = new Map();
    for (let i = 0; i < positions.length; i++) {
      const old = layout.positions[i], next = positions[i];
      if (next <= 0 || next >= SIZE || (i && next <= positions[i - 1])) return null;
      if (layout.fixed.some((p) => p !== old && Math.sign(p - old) !== Math.sign(p - next))) return null;
      if (next !== old) changes.set(layout.selected[i], next);
    }
    if (!changes.size) return lines;
    const next = lines.map((s, i) => {
      if (changes.has(i)) return { ...s, p: changes.get(i) };
      const joint = layout.joints.get(i);
      return joint ? { ...s, a: changes.get(joint.a) ?? s.a, b: changes.get(joint.b) ?? s.b } : s;
    });
    const connected = next.every((s) => s.a < s.b
      && snap(next, s.axis, s.p, s.a, 0) !== null
      && snap(next, s.axis, s.p, s.b, 0) !== null);
    return connected ? next : null;
  }

  function moveGroup(lines, indices, delta) {
    const layout = layoutSelection(lines, indices);
    if (!layout) return lines;
    let min = -SIZE, max = SIZE;
    for (const p of layout.positions) {
      min = Math.max(min, layout.fixed.findLast((n) => n < p) + 1 - p);
      max = Math.min(max, layout.fixed.find((n) => n > p) - 1 - p);
    }
    const shift = clamp(delta, min, max);
    return reposition(lines, layout, layout.positions.map((p) => p + shift)) ?? lines;
  }

  function distribute(lines, indices) {
    const layout = layoutSelection(lines, indices);
    if (!layout || layout.selected.length < 3) return null;
    const length = layout.selected.length - 1;
    const first = layout.positions[0], last = layout.positions[length];
    return reposition(lines, layout, layout.positions.map((_, i) =>
      Math.round(first + (last - first) * i / length)));
  }

  function center(position, tolerance) {
    return Math.abs(position - SIZE / 2) <= tolerance
      ? { p: SIZE / 2, snapped: true } : { p: position, snapped: false };
  }

  function regions(lines) {
    const xs = unique([0, SIZE, ...lines.flatMap((s) => s.axis === "v" ? [s.p] : [s.a, s.b])]);
    const ys = unique([0, SIZE, ...lines.flatMap((s) => s.axis === "h" ? [s.p] : [s.a, s.b])]);
    const vertical = new Map(), horizontal = new Map();
    for (const s of lines) {
      const map = s.axis === "v" ? vertical : horizontal;
      if (!map.has(s.p)) map.set(s.p, []);
      map.get(s.p).push(s);
    }
    const blocked = (map, edge, a, b) => map.get(edge)?.some((s) => s.a <= a && s.b >= b);
    const cols = xs.length - 1, rows = ys.length - 1;
    const seen = new Uint8Array(cols * rows), result = [];
    for (let start = 0; start < seen.length; start++) {
      if (seen[start]) continue;
      seen[start] = 1;
      const stack = [start];
      let left = cols, top = rows, right = 0, bottom = 0, cells = 0;
      while (stack.length) {
        const i = stack.pop(), x = i % cols, y = Math.floor(i / cols);
        cells++;
        left = Math.min(left, x); right = Math.max(right, x);
        top = Math.min(top, y); bottom = Math.max(bottom, y);
        const add = (next) => { if (!seen[next]) { seen[next] = 1; stack.push(next); } };
        if (x > 0 && !blocked(vertical, xs[x], ys[y], ys[y + 1])) add(i - 1);
        if (x < cols - 1 && !blocked(vertical, xs[x + 1], ys[y], ys[y + 1])) add(i + 1);
        if (y > 0 && !blocked(horizontal, ys[y], xs[x], xs[x + 1])) add(i - cols);
        if (y < rows - 1 && !blocked(horizontal, ys[y + 1], xs[x], xs[x + 1])) add(i + cols);
      }
      if (cells !== (right - left + 1) * (bottom - top + 1)) return null;
      const rect = { x0: xs[left], y0: ys[top], x1: xs[right + 1], y1: ys[bottom + 1] };
      result.push({ ...rect, key: keyOf(rect) });
    }
    return result;
  }

  function pixels(rect, width, height) {
    const x = Math.round(rect.x0 * width / SIZE), y = Math.round(rect.y0 * height / SIZE);
    return { x, y, w: Math.round(rect.x1 * width / SIZE) - x, h: Math.round(rect.y1 * height / SIZE) - y };
  }

  const api = { SIZE, clamp, grid, snap, draw, canInsert, center, moveGroup, distribute, regions, pixels };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.SliceGeometry = api;
})(globalThis);
