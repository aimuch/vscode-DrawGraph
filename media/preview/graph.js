// @ts-check
// Recovers the node/edge graph behind a rendered diagram SVG so the preview can trace
// upstream/downstream relations. Supports Mermaid (flowchart, class, ER, state), DOT, D2 and
// PlantUML output. The id parsing and traversal are DOM-free and covered by unit tests.
(function (root) {
  /**
   * @typedef {'forward' | 'back' | 'both'} EdgeDirection
   * @typedef {{ from: string, to: string }} EdgeLink
   * @typedef {{ key: string, label: string, el: SVGGraphicsElement, cluster: boolean }} GraphNode
   * @typedef {EdgeLink & { els: Element[] }} GraphEdge
   * @typedef {{ nodes: Map<string, GraphNode>, edges: GraphEdge[], directed: boolean }} DiagramGraph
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
   * Splits a Mermaid edge id such as `L_a_b_c_0` into its endpoints. Node ids may contain
   * underscores themselves, so every split is checked against the ids that really exist.
   * @param {string} edgeId
   * @param {(id: string) => string | undefined} lookup maps an id fragment to a node key
   * @returns {EdgeLink | null}
   */
  function splitEdgeId(edgeId, lookup) {
    const m = /^(?:L|id)_(.+)_\d+$/.exec(edgeId);
    if (!m) {
      return null;
    }
    const body = m[1];
    for (let i = body.indexOf('_'); i > 0; i = body.indexOf('_', i + 1)) {
      const from = lookup(body.slice(0, i));
      const to = lookup(body.slice(i + 1));
      if (from !== undefined && to !== undefined) {
        return { from, to };
      }
    }
    return null;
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

  const NODE_SELECTOR = 'g.node, g.classGroup, g.statediagram-state, g.entity, g.cluster';
  const EDGE_SELECTOR = '[data-from][data-to], [data-entity-1][data-entity-2], [data-edge="true"]';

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
    for (const found of svg.querySelectorAll(NODE_SELECTOR)) {
      const el = /** @type {SVGGraphicsElement} */ (found);
      const cluster = el.classList.contains('cluster');
      if (!cluster && el.parentElement?.closest('g.node, g.classGroup, g.statediagram-state, g.entity')) {
        continue;
      }
      // PlantUML numbers its ids by position; the qualified name survives edits.
      const id =
        el.getAttribute('data-node-id') || el.getAttribute('data-id') || el.getAttribute('data-qualified-name') || el.id;
      if (!id) {
        continue;
      }
      let key = shortNodeKey(id);
      if (nodes.has(key)) {
        key = stripRenderPrefix(el.id || id);
      }
      // State diagram start/end dots carry no text; `[*]` is how the source spells them.
      const label = nodeLabel(el) || (/_(?:start|end)$/.test(key) ? '[*]' : '');
      nodes.set(key, { key, label, el, cluster });
      for (const alias of [id, el.id, stripRenderPrefix(id), stripRenderPrefix(el.id), key]) {
        if (!aliases.has(alias)) {
          aliases.set(alias, key);
        }
      }
    }

    /** @type {GraphEdge[]} */
    const edges = [];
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
    for (const el of svg.querySelectorAll(EDGE_SELECTOR)) {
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
        // PlantUML draws arrow heads as polygons but spells the direction out in the path id.
        const pathId = el.querySelector('path[id]')?.id || '';
        direction = pathId.includes('-backto-') ? 'back' : pathId.includes('-to-') ? 'forward' : 'both';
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
      if (!link) {
        continue;
      }
      const { from, to } = link;
      if (direction !== 'back') {
        edges.push({ from, to, els });
      }
      if (direction !== 'forward') {
        edges.push({ from: to, to: from, els });
      }
      directed = directed || direction !== 'both';
    }
    return { nodes, edges, directed };
  }

  // @ts-ignore attach to window for the webview (globalThis in unit tests)
  root.DrawNextGraph = { NODE_SELECTOR, shortNodeKey, splitEdgeId, edgeDirection, trace, build };
})(typeof window === 'undefined' ? globalThis : window);
