// @ts-check
// Recovers the node/edge graph behind a rendered diagram SVG so the preview can trace
// upstream/downstream relations and Visual Diff can compare two versions. Supports Mermaid
// (flowchart, class, ER, state), DOT (built-in renderer and Graphviz), D2, draw.io and PlantUML
// output. The id parsing, traversal and comparison are DOM-free and covered by unit tests.
(function (root) {
  /**
   * @typedef {'forward' | 'back' | 'both'} EdgeDirection
   * @typedef {{ from: string, to: string }} EdgeLink
   * @typedef {{ key: string, label: string, text: string, el: SVGGraphicsElement, cluster: boolean }} GraphNode
   * @typedef {EdgeLink & { els: Element[] }} GraphEdge
   * @typedef {GraphEdge & { direction: EdgeDirection, label: string }} GraphLink one drawn relation
   * @typedef {{ nodes: Map<string, GraphNode>, edges: GraphEdge[], links: GraphLink[], directed: boolean, keyAt: (target: Element) => string }} DiagramGraph
   */

  /** Drops the per-render prefix so ids stay comparable between two renders of one diagram. */
  function stripRenderPrefix(/** @type {string} */ id) {
    return id.replace(/^drawnext-(?:mermaid|offscreen)-\d+-/, '');
  }

  /** `flowchart-A-0` -> `A`; ids without a Mermaid type prefix are returned unchanged. */
  function shortNodeKey(/** @type {string} */ id) {
    const bare = stripRenderPrefix(id);
    const m = /^(?:flowchart|classId|entity|state)-(.+)-\d+$/.exec(bare);
    return m ? m[1] : bare;
  }

  /**
   * Splits `<from><separator><to>`. Ids may contain the separator themselves, so every split is
   * checked against the ids that really exist.
   * @param {string} body
   * @param {string} separator
   * @param {(id: string) => string | undefined} lookup maps an id fragment to a node key
   * @returns {EdgeLink | null}
   */
  function splitPair(body, separator, lookup) {
    for (let i = body.indexOf(separator); i > 0; i = body.indexOf(separator, i + 1)) {
      const from = lookup(body.slice(0, i));
      const to = lookup(body.slice(i + separator.length));
      if (from !== undefined && to !== undefined) {
        return { from, to };
      }
    }
    return null;
  }

  /**
   * Endpoints of an edge id: `L_a_b_0` (Mermaid) or `link_a_b` (PlantUML before 1.2025).
   * @param {string} edgeId
   * @param {(id: string) => string | undefined} lookup
   * @returns {EdgeLink | null}
   */
  function splitEdgeId(edgeId, lookup) {
    const m = /^(?:L|id)_(.+)_\d+$/.exec(edgeId) || /^link_(.+)$/.exec(edgeId);
    return m ? splitPair(m[1], '_', lookup) : null;
  }

  /**
   * Endpoints of a Graphviz edge title: `a->b`, `a--b` or `a:port:n->b:port`.
   * @param {string} title
   * @param {(id: string) => string | undefined} lookup
   * @returns {EdgeLink | null}
   */
  function splitEdgeTitle(title, lookup) {
    const withoutPort = (/** @type {string} */ id) => {
      let key = lookup(id);
      for (let rest = id; key === undefined && rest.includes(':'); ) {
        rest = rest.slice(0, rest.lastIndexOf(':'));
        key = lookup(rest);
      }
      return key;
    };
    return splitPair(title, '->', withoutPort) || splitPair(title, '--', withoutPort);
  }

  /**
   * Graphviz draws arrow heads as separate shapes; each belongs to the nearer end of the line.
   * @param {string} pathData `d` of the edge line
   * @param {number[][]} heads coordinates (`x, y, x, y, …`) of every arrow head shape
   * @returns {{ atStart: boolean, atEnd: boolean }}
   */
  function arrowEnds(pathData, heads) {
    const line = (pathData.match(/-?\d*\.?\d+(?:e[-+]?\d+)?/gi) || []).map(Number);
    const ends = { atStart: false, atEnd: false };
    if (line.length < 4) {
      return ends;
    }
    for (const points of heads) {
      let x = 0;
      let y = 0;
      for (let i = 0; i + 1 < points.length; i += 2) {
        x += points[i];
        y += points[i + 1];
      }
      x /= points.length / 2;
      y /= points.length / 2;
      const toStart = Math.hypot(x - line[0], y - line[1]);
      const toEnd = Math.hypot(x - line[line.length - 2], y - line[line.length - 1]);
      ends[toStart < toEnd ? 'atStart' : 'atEnd'] = true;
    }
    return ends;
  }

  /**
   * One arrow head decides the direction; none or two mean the relation reads both ways.
   * @param {boolean} atStart
   * @param {boolean} atEnd
   * @returns {EdgeDirection}
   */
  function edgeDirection(atStart, atEnd) {
    return atStart === atEnd ? 'both' : atEnd ? 'forward' : 'back';
  }

  /**
   * Walks the graph from `start`. `up` follows arrows backwards, `down` forwards, and `both`
   * is the union of the two walks (siblings that merely share a parent are not included).
   * @template {EdgeLink} E
   * @param {E[]} edges
   * @param {string} start
   * @param {'both' | 'up' | 'down'} direction
   * @param {boolean} deep follow the whole path instead of direct neighbours only
   * @returns {{ up: Set<string>, down: Set<string>, edges: Set<E> }}
   */
  function trace(edges, start, direction, deep) {
    /** @type {Set<E>} */
    const hit = new Set();
    /** @param {boolean} forward */
    const walk = (forward) => {
      const seen = new Set([start]);
      let frontier = new Set([start]);
      while (frontier.size > 0) {
        /** @type {Set<string>} */
        const next = new Set();
        for (const edge of edges) {
          const src = forward ? edge.from : edge.to;
          const dst = forward ? edge.to : edge.from;
          if (!frontier.has(src)) {
            continue;
          }
          hit.add(edge);
          if (!seen.has(dst)) {
            seen.add(dst);
            next.add(dst);
          }
        }
        frontier = deep ? next : new Set();
      }
      seen.delete(start);
      return seen;
    };
    return {
      up: direction === 'down' ? new Set() : walk(false),
      down: direction === 'up' ? new Set() : walk(true),
      edges: hit,
    };
  }

  /**
   * Compares two versions of a diagram by node id, so moved nodes are not reported as changes.
   * @template {{ label: string, text: string }} N
   * @template {EdgeLink & { direction: EdgeDirection, label: string }} L
   * @param {{ nodes: Map<string, N>, links: L[] }} before
   * @param {{ nodes: Map<string, N>, links: L[] }} after
   * @returns {{ kind: 'node' | 'edge', change: 'added' | 'removed' | 'changed', key?: string, before?: N | L, after?: N | L }[]}
   */
  function diff(before, after) {
    /** @type {{ kind: 'node' | 'edge', change: 'added' | 'removed' | 'changed', key?: string, before?: N | L, after?: N | L }[]} */
    const out = [];
    for (const [key, node] of after.nodes) {
      const old = before.nodes.get(key);
      if (!old) {
        out.push({ kind: 'node', change: 'added', key, after: node });
      } else if (old.label !== node.label || old.text !== node.text) {
        out.push({ kind: 'node', change: 'changed', key, before: old, after: node });
      }
    }
    for (const [key, node] of before.nodes) {
      if (!after.nodes.has(key)) {
        out.push({ kind: 'node', change: 'removed', key, before: node });
      }
    }

    // Links have no stable id: pair them up per node pair, equal ones first.
    /** @type {Map<string, { before: L[], after: L[] }>} */
    const pairs = new Map();
    for (const side of /** @type {const} */ (['before', 'after'])) {
      for (const link of (side === 'before' ? before : after).links) {
        const id = JSON.stringify([link.from, link.to].sort());
        const pair = pairs.get(id) || { before: [], after: [] };
        pair[side].push(link);
        pairs.set(id, pair);
      }
    }
    const signature = (/** @type {L} */ link) => {
      const [a, b] = link.direction === 'back' ? [link.to, link.from] : [link.from, link.to];
      return JSON.stringify([link.direction === 'both', ...(link.direction === 'both' ? [a, b].sort() : [a, b]), link.label]);
    };
    for (const pair of pairs.values()) {
      const rest = [...pair.after];
      const old = pair.before.filter((link) => {
        const same = rest.findIndex((other) => signature(other) === signature(link));
        if (same >= 0) rest.splice(same, 1);
        return same < 0;
      });
      for (let i = 0; i < Math.max(old.length, rest.length); i++) {
        out.push({ kind: 'edge', change: !old[i] ? 'added' : !rest[i] ? 'removed' : 'changed', before: old[i], after: rest[i] });
      }
    }
    return out;
  }

  const NODE_SELECTOR =
    'g.node, g.classGroup, g.statediagram-state, g.entity, g.cluster, g[id^="elem_"], g[id^="cluster_"]';
  const EDGE_SELECTOR =
    '[data-from][data-to], [data-entity-1][data-entity-2], [data-edge="true"], g.edge > title, g[id^="link_"]';

  const collapse = (/** @type {string | null | undefined} */ text) => (text || '').replace(/\s+/g, ' ').trim();

  /** Graphviz keeps the source id of nodes, clusters and edges only in a leading `<title>`. */
  function graphvizTitle(/** @type {Element} */ el) {
    const first = el.firstElementChild;
    return first?.localName === 'title' ? first.textContent || '' : '';
  }

  /** All text drawn inside an element, e.g. class members or an edge label. */
  function drawnText(/** @type {Element} */ el) {
    return collapse([...el.querySelectorAll('text, foreignObject')].map((t) => t.textContent || '').join(' '));
  }

  /** @param {Element} el a Graphviz edge group @returns {EdgeDirection} */
  function graphvizDirection(el) {
    const heads = [...el.querySelectorAll('polygon, polyline, ellipse')].map((shape) =>
      shape.localName === 'ellipse'
        ? [Number(shape.getAttribute('cx')), Number(shape.getAttribute('cy'))]
        : (shape.getAttribute('points') || '').trim().split(/[\s,]+/).map(Number),
    );
    const ends = arrowEnds(el.querySelector('path')?.getAttribute('d') || '', heads);
    return edgeDirection(ends.atStart, ends.atEnd);
  }

  /** First text row group of a node (class/ER boxes put their title first). */
  function nodeLabel(/** @type {Element} */ el) {
    const qualified = el.getAttribute('data-qualified-name');
    if (qualified) {
      return qualified.split('.').pop() || qualified;
    }
    for (const text of el.querySelectorAll('text, foreignObject')) {
      const rows = text.querySelectorAll('tspan.row');
      const parts = rows.length > 0 ? [...rows].map((r) => r.textContent || '') : [text.textContent || ''];
      const label = parts.join(' ').replace(/\s+/g, ' ').trim();
      if (label) {
        return label;
      }
    }
    return '';
  }

  /** Attribute lookup that also covers markers set on a child path. */
  function hasMarker(/** @type {Element} */ el, /** @type {'marker-start' | 'marker-end'} */ name) {
    return el.hasAttribute(name) || el.querySelector(`[${name}]`) !== null;
  }

  /**
   * Fallback for edges without readable endpoint ids (state diagrams): match both path ends
   * to the closest node box on screen.
   * @param {Element} edge
   * @param {{ key: string, box: DOMRect }[]} boxes
   * @returns {EdgeLink | null}
   */
  function matchByGeometry(edge, boxes) {
    const path = edge instanceof SVGPathElement ? edge : edge.querySelector('path');
    const matrix = path?.getScreenCTM();
    if (!path || !matrix) {
      return null;
    }
    const length = path.getTotalLength();
    if (!(length > 0)) {
      return null;
    }
    const tolerance = 16 * Math.max(0.01, Math.hypot(matrix.a, matrix.b));
    /** @param {number} at */
    const nearest = (at) => {
      const p = path.getPointAtLength(at).matrixTransform(matrix);
      let best = '';
      let bestDistance = tolerance;
      for (const { key, box: r } of boxes) {
        const dx = Math.max(r.left - p.x, 0, p.x - r.right);
        const dy = Math.max(r.top - p.y, 0, p.y - r.bottom);
        const distance = Math.hypot(dx, dy);
        if (distance < bestDistance) {
          bestDistance = distance;
          best = key;
        }
      }
      return best;
    };
    const from = nearest(0);
    const to = nearest(length);
    return from && to ? { from, to } : null;
  }

  /**
   * @param {SVGSVGElement} svg a mounted, visible diagram
   * @returns {DiagramGraph}
   */
  function build(svg) {
    /** @type {Map<string, GraphNode>} */
    const nodes = new Map();
    /** @type {Map<string, string>} */
    const aliases = new Map();
    /** @type {Map<Element, string>} */
    const keyByElement = new Map();
    // PlantUML before 1.2025 has no classes, and state boxes carry nothing but the state id.
    const legacyPlantUml = svg.querySelector('g[id^="link_"]:not([data-entity-1])') !== null;
    for (const found of svg.querySelectorAll(legacyPlantUml ? 'g[id]:not([id^="link_"])' : NODE_SELECTOR)) {
      const el = /** @type {SVGGraphicsElement} */ (found);
      const cluster = el.classList.contains('cluster') || el.id.startsWith('cluster_');
      if (!cluster && el.parentElement?.closest('g.node, g.classGroup, g.statediagram-state, g.entity')) {
        continue;
      }
      // PlantUML numbers its ids by position; the qualified name survives edits.
      const id =
        el.getAttribute('data-node-id') ||
        el.getAttribute('data-id') ||
        el.getAttribute('data-qualified-name') ||
        graphvizTitle(el) ||
        (legacyPlantUml ? el.id.replace(/^(?:elem|cluster)_/, '') : el.id);
      if (!id) {
        continue;
      }
      let key = shortNodeKey(id);
      if (nodes.has(key)) {
        key = stripRenderPrefix(el.id || id);
      }
      // State diagram start/end dots carry no text; `[*]` is how the source spells them.
      const label = nodeLabel(el) || (/_(?:start|end)$/.test(key) ? '[*]' : '');
      const container = cluster || el.querySelector(NODE_SELECTOR) !== null;
      nodes.set(key, { key, label, text: container ? label : drawnText(el), el, cluster });
      keyByElement.set(el, key);
      for (const alias of [id, el.id, stripRenderPrefix(id), stripRenderPrefix(el.id), key]) {
        if (!aliases.has(alias)) {
          aliases.set(alias, key);
        }
      }
    }

    /** @type {GraphEdge[]} */
    const edges = [];
    /** @type {GraphLink[]} */
    const links = [];
    let directed = false;
    /** @type {{ key: string, box: DOMRect }[] | undefined} */
    let boxes;
    /** @type {Map<string, Element>} */
    const edgeLabels = new Map();
    for (const el of svg.querySelectorAll('g.edgeLabel [data-id]')) {
      const label = el.closest('g.edgeLabel');
      if (label) {
        edgeLabels.set(el.getAttribute('data-id') || '', label);
      }
    }
    const lookup = (/** @type {string} */ id) => aliases.get(id);
    for (const found of svg.querySelectorAll(EDGE_SELECTOR)) {
      const title = found.localName === 'title';
      const el = title && found.parentElement ? found.parentElement : found;
      /** @type {EdgeLink | null} */
      let link = null;
      /** @type {EdgeDirection} */
      let direction = edgeDirection(hasMarker(el, 'marker-start'), hasMarker(el, 'marker-end'));
      const els = [el];
      const dataId = el.getAttribute('data-id') || '';
      if (el.hasAttribute('data-from')) {
        const from = lookup(el.getAttribute('data-from') || '');
        const to = lookup(el.getAttribute('data-to') || '');
        link = from !== undefined && to !== undefined ? { from, to } : null;
      } else if (el.hasAttribute('data-entity-1')) {
        const from = lookup(el.getAttribute('data-entity-1') || '');
        const to = lookup(el.getAttribute('data-entity-2') || '');
        link = from !== undefined && to !== undefined ? { from, to } : null;
      } else if (title) {
        link = splitEdgeTitle(found.textContent || '', lookup);
        direction = graphvizDirection(el);
      } else if (legacyPlantUml) {
        link = splitEdgeId(el.id, lookup);
      } else {
        link = splitEdgeId(dataId, lookup);
        if (!link) {
          boxes ??= [...nodes.values()].filter((n) => !n.cluster).map((n) => ({ key: n.key, box: n.el.getBoundingClientRect() }));
          link = matchByGeometry(el, boxes);
        }
        const label = edgeLabels.get(dataId);
        if (label) {
          els.push(label);
        }
      }
      if (legacyPlantUml || el.hasAttribute('data-entity-1')) {
        // PlantUML draws arrow heads as polygons but spells the direction out in the path id.
        const pathId = el.querySelector('path[id]')?.id || '';
        direction = pathId.includes('-backto-') ? 'back' : pathId.includes('-to-') ? 'forward' : 'both';
      }
      if (!link) {
        continue;
      }
      const { from, to } = link;
      links.push({ from, to, els, direction, label: collapse(els.map(drawnText).join(' ')) });
      if (direction !== 'back') {
        edges.push({ from, to, els });
      }
      if (direction !== 'forward') {
        edges.push({ from: to, to: from, els });
      }
      directed = directed || direction !== 'both';
    }
    /** Innermost node drawn at or around `target`. @param {Element} target */
    const keyAt = (target) => {
      for (let el = /** @type {Element | null} */ (target); el && el !== svg; el = el.parentElement) {
        const key = keyByElement.get(el);
        if (key !== undefined) return key;
      }
      return '';
    };
    return { nodes, edges, links, directed, keyAt };
  }

  // @ts-ignore attach to window for the webview (globalThis in unit tests)
  root.DrawNextGraph = { shortNodeKey, splitEdgeId, splitEdgeTitle, arrowEnds, edgeDirection, trace, diff, build };
})(typeof window === 'undefined' ? globalThis : window);
