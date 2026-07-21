/**
 * js/visualizers/bubbleSortVisualizer.js
 *
 * Rendering engine for the Bubble Sort algorithm.
 * Responsibilities:
 *   1. Own the D3 selection + data binding for the bar chart.
 *   2. Convert generator steps into a flat list of GSAP tweens assembled
 *      into a single master Timeline.
 *   3. Expose play/pause/stepForward/stepBackward/seek controls.
 *   4. React to speed changes without rebuilding the timeline.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * HOW D3 DATA-BINDING WORKS HERE
 * ─────────────────────────────────────────────────────────────────────────────
 * D3's core idea is the "join":
 *   selection.data(array)   → binds each datum to a DOM element
 *   .enter()                → new elements for data that has no matching DOM node
 *   .exit()                 → DOM nodes whose data was removed
 *   (implicit update set)   → existing nodes whose data changed
 *
 * On INIT we call renderBars(initialArray):
 *   • d3.select('#viz-container').selectAll('.bar')
 *       ← selects all existing .bar <g> groups (none on first call)
 *   • .data(arr, d => d.id)
 *       ← binds the array; the KEY FUNCTION `d => d.id` tells D3 to track
 *         each datum by its .id property, not by position. This is critical
 *         for GSAP to animate bars correctly even after swaps.
 *   • .enter().append('g').attr('class','bar')
 *       ← creates one <g> per datum; inside each <g> we append a <rect>
 *         and a <text> label.
 *   • .attr('transform', (d,i) => `translate(${xScale(i)},0)`)
 *       ← positions each bar horizontally using D3's band scale.
 *
 * On RE-INIT (randomize) we call the same function again:
 *   • The data JOIN removes old elements (exit().remove()) and creates new ones.
 *
 * GSAP then takes over positioning after init — we do NOT call D3 transitions
 * inside the animation loop; GSAP owns the animation, D3 owns the structure.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * HOW THE GSAP TIMELINE IS STRUCTURED
 * ─────────────────────────────────────────────────────────────────────────────
 * We build ONE master gsap.timeline({ paused: true }) upfront by exhausting
 * the generator.  Each step appends one or more tweens with ">" (sequence):
 *
 *   Timeline ──────────────────────────────────────────────────────────►
 *      [compare i,j: color bars yellow]
 *      [swap i,j: translate both bars to new X positions]
 *      [compare next pair: color bars yellow]
 *      ...
 *      [sorted index: color bar green]
 *      [done: color all bars green]
 *
 * Benefits of a pre-built timeline:
 *   • stepForward/stepBackward works by advancing/rewinding to labeled markers.
 *   • seek(0) resets to the beginning — no re-run of the algorithm needed.
 *   • timeScale() changes the speed globally without rebuilding anything.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * HOW THE GENERATOR CONNECTS THE TWO
 * ─────────────────────────────────────────────────────────────────────────────
 *  bubbleSortGenerator(arr)   ← pure JS generator, yields step objects
 *       │
 *       ▼
 *  buildTimeline()            ← exhausts the generator once at startup
 *       │  for each step:
 *       │    'compare' → gsap tween: colorize two bars temporarily
 *       │    'swap'    → gsap tween: animate translateX of both bars
 *       │    'sorted'  → gsap tween: set bar to "sorted" green color
 *       │    'done'    → gsap tween: celebrate all bars
 *       │
 *       ▼
 *  masterTimeline             ← ready to play/pause/step/seek
 */

import { bubbleSortGenerator } from '../algorithms/bubbleSort.js';

// ─── Color tokens (must match CSS custom properties) ────────────────────────
const COLOR = {
  default:  '#6366f1', // indigo-500
  compare:  '#f59e0b', // amber-400
  swap:     '#ef4444', // red-500
  sorted:   '#22c55e', // green-500
  pivot:    '#a855f7', // purple-500
};

// ─── The BubbleSortVisualizer class ─────────────────────────────────────────
export class BubbleSortVisualizer {
  /**
   * @param {string} svgSelector  CSS selector for the <svg> element
   * @param {Object} options
   * @param {number} [options.speed=1]  GSAP timeScale (1 = normal, 2 = 2×, etc.)
   */
  constructor(svgSelector, options = {}) {
    this.svgSelector = svgSelector;
    this.speed       = options.speed ?? 1;
    this.array       = [];
    this.barData     = [];   // [{id, value}] — stable identity across swaps
    this.barEls      = {};   // { id: DOMElement } — quick lookup
    this.timeline    = null;
    this.stepMarkers = [];   // gsap labels, one per generator step
    this.currentStep = 0;

    // D3 references
    this.svg    = d3.select(svgSelector);
    this.g      = null;  // main <g> group with margins applied
    this.xScale = null;
    this.yScale = null;
    this.margin = { top: 20, right: 20, bottom: 40, left: 20 };

    this._initSvgGroups();
    this._handleResize = this._onResize.bind(this);
    window.addEventListener('resize', this._handleResize);
  }

  // ── 1. SVG structure setup ──────────────────────────────────────────────

  _initSvgGroups() {
    this.svg.selectAll('*').remove();
    const { top, left } = this.margin;
    this.g = this.svg.append('g')
      .attr('class', 'bars-group')
      .attr('transform', `translate(${left},${top})`);
  }

  _getDimensions() {
    const el = this.svg.node();
    return {
      width:  el.clientWidth  - this.margin.left - this.margin.right,
      height: el.clientHeight - this.margin.top  - this.margin.bottom,
    };
  }

  _onResize() {
    if (!this.array.length) return;
    this._rebuildScales();
    this._repositionBars();
  }

  // ── 2. D3 data-binding and bar rendering ────────────────────────────────

  /**
   * renderBars: performs the D3 join.
   *
   * Each datum has shape { id: number, value: number }.
   * The KEY FUNCTION `d => d.id` makes D3 track elements by id, not position,
   * so when bars swap positions GSAP can animate them without D3 interfering.
   */
  renderBars(arr) {
    this.array   = [...arr];
    // Assign stable ids to each value (position in original array)
    this.barData = arr.map((v, i) => ({ id: i, value: v }));
    this._rebuildScales();

    const { height } = this._getDimensions();

    // ── JOIN ──
    const join = this.g.selectAll('g.bar')
      .data(this.barData, d => d.id);  // key by id for stable identity

    // ── EXIT — remove old bars ──
    join.exit().remove();

    // ── ENTER — create new bar groups ──
    const enter = join.enter()
      .append('g')
      .attr('class', 'bar');

    // Append child elements to the new groups
    enter.append('rect')
      .attr('class', 'bar-rect')
      .attr('x', 0)
      .attr('rx', 4);

    enter.append('text')
      .attr('class', 'bar-label')
      .attr('text-anchor', 'middle')
      .attr('fill', '#e2e8f0');

    // ── UPDATE + ENTER merged selection ──
    const merged = enter.merge(join);

    merged.attr('transform', (d, i) =>
      `translate(${this.xScale(i)}, 0)`
    );

    merged.select('rect')
      .attr('y', d => this.yScale(d.value))
      .attr('width', this.xScale.bandwidth())
      .attr('height', d => height - this.yScale(d.value))
      .attr('fill', COLOR.default);

    merged.select('text')
      .attr('x', this.xScale.bandwidth() / 2)
      .attr('y', d => this.yScale(d.value) - 6)
      .attr('font-size', this._labelFontSize())
      .text(d => d.value);

    // Build a quick id→element map for GSAP lookups
    this.barEls = {};
    this.g.selectAll('g.bar').each((d, i, nodes) => {
      this.barEls[d.id] = nodes[i];
    });

    // Store current X position for each bar id (needed for swap animation)
    this.barPositions = {};
    this.barData.forEach((d, i) => {
      this.barPositions[d.id] = this.xScale(i);
    });
  }


  _rebuildScales() {
    const { width, height } = this._getDimensions();
    const n = this.barData.length;

    this.xScale = d3.scaleBand()
      .domain(d3.range(n))
      .range([0, width])
      .padding(0.15);

    this.yScale = d3.scaleLinear()
      .domain([0, d3.max(this.barData, d => d.value) * 1.05])
      .range([height, 0]);
  }

  _labelFontSize() {
    const n = this.array.length;
    if (n <= 10)  return '13px';
    if (n <= 20)  return '11px';
    if (n <= 35)  return '9px';
    return '0px'; // hide labels for large arrays
  }

  _repositionBars() {
    // Re-sync D3-computed positions after a resize (GSAP positions are reset)
    const { height } = this._getDimensions();
    this.g.selectAll('g.bar').each((d, idx, nodes) => {
      const pos = this.barPositions[d.id] ?? this.xScale(idx);
      d3.select(nodes[idx])
        .attr('transform', `translate(${pos}, 0)`);

      d3.select(nodes[idx]).select('rect')
        .attr('y', this.yScale(d.value))
        .attr('height', height - this.yScale(d.value))
        .attr('width', this.xScale.bandwidth());

      d3.select(nodes[idx]).select('text')
        .attr('x', this.xScale.bandwidth() / 2)
        .attr('y', this.yScale(d.value) - 6)
        .attr('font-size', this._labelFontSize());
    });
  }

  // ── 3. GSAP Timeline construction ───────────────────────────────────────

  /**
   * buildTimeline: exhausts the generator once and maps every step
   * to a GSAP tween appended to a master paused timeline.
   *
   * Label pattern:  "step-0", "step-1", … inserted at the START of each step's
   * tween so we can seek to them for step-forward/backward navigation.
   */
  buildTimeline(arr) {
    // Kill any existing timeline
    if (this.timeline) {
      this.timeline.kill();
      this.timeline = null;
    }

    this.renderBars(arr);
    this.currentStep = 0;

    const tl         = gsap.timeline({ paused: true });
    this.timeline    = tl;
    this.stepMarkers = [];

    const stepDur   = 0.25;   // seconds per compare/swap tween
    const colorDur  = 0.15;   // seconds for color-only tweens

    // We need a positional map as the algorithm runs so swap tweens know
    // the correct target X for each bar.
    // positionOf[barId] = current X pixel position
    const positionOf = { ...this.barPositions };

    // barOrderByPos[position_index] = barId — inverse lookup
    // We track column index → barId as swaps happen.
    const columnToId = this.barData.map(d => d.id);  // index i → bar id
    const idToColumn = {};
    columnToId.forEach((id, col) => { idToColumn[id] = col; });

    this.steps = [];
    let stepIndex = 0;

    for (const step of bubbleSortGenerator(arr)) {
      this.steps.push(step);
      const label = `step-${stepIndex}`;
      this.stepMarkers.push(label);

      if (step.type === 'compare') {
        const idA = columnToId[step.i];
        const idB = columnToId[step.j];
        const elA = this.barEls[idA];
        const elB = this.barEls[idB];

        tl.addLabel(label)
          // Highlight both bars yellow
          .to([elA, elB].map(e => e.querySelector('rect')),
            { fill: COLOR.compare, duration: colorDur, ease: 'power1.inOut' },
            label
          )
          // Revert after a brief pause
          .to([elA, elB].map(e => e.querySelector('rect')),
            { fill: COLOR.default, duration: colorDur, ease: 'power1.inOut' }
          );
      }

      else if (step.type === 'swap') {
        const colI   = step.i;
        const colJ   = step.j;
        const idA    = columnToId[colI];
        const idB    = columnToId[colJ];
        const elA    = this.barEls[idA];
        const elB    = this.barEls[idB];
        const xA     = this.xScale(colI);
        const xB     = this.xScale(colJ);

        tl.addLabel(label)
          // Color both red during swap
          .to([elA, elB].map(e => e.querySelector('rect')),
            { fill: COLOR.swap, duration: colorDur * 0.5, ease: 'power2.in' },
            label
          )
          // Translate bar A to position B, and bar B to position A simultaneously
          .to(elA,
            {
              x: xB,
              duration: stepDur,
              ease: 'power2.inOut',
            },
            label + `+=${colorDur * 0.5}`
          )
          .to(elB,
            {
              x: xA,
              duration: stepDur,
              ease: 'power2.inOut',
            },
            label + `+=${colorDur * 0.5}`    // same offset = run simultaneously
          )
          // Revert to default color after swap
          .to([elA, elB].map(e => e.querySelector('rect')),
            { fill: COLOR.default, duration: colorDur * 0.5, ease: 'power2.out' }
          );

        // ── Update our bookkeeping AFTER the tween is registered ──
        // Update GSAP's stored x values for the elements
        positionOf[idA] = xB;
        positionOf[idB] = xA;
        this.barPositions[idA] = xB;
        this.barPositions[idB] = xA;

        // Swap column mapping
        columnToId[colI] = idB;
        columnToId[colJ] = idA;
        idToColumn[idA]  = colJ;
        idToColumn[idB]  = colI;
      }

      else if (step.type === 'sorted') {
        const id = columnToId[step.i];
        const el = this.barEls[id];

        tl.addLabel(label)
          .to(el.querySelector('rect'),
            { fill: COLOR.sorted, duration: colorDur, ease: 'power1.out' },
            label
          );
      }

      else if (step.type === 'done') {
        // Quick celebration: flash all sorted bars slightly brighter
        const allRects = Object.values(this.barEls).map(e => e.querySelector('rect'));
        tl.addLabel(label)
          .to(allRects,
            { fill: '#4ade80', duration: 0.3, ease: 'power2.out', stagger: 0.03 },
            label
          )
          .to(allRects,
            { fill: COLOR.sorted, duration: 0.3, ease: 'power2.in' }
          );
      }

      stepIndex++;
    }

    // Add a final label past the last step so stepForward() can reach it
    this.stepMarkers.push(`step-${stepIndex}`);
    tl.addLabel(`step-${stepIndex}`);

    // Apply speed
    tl.timeScale(this.speed);

    return tl;
  }

  // ── 4. Playback controls ─────────────────────────────────────────────────

  /** Play or resume */
  play() {
    this.timeline?.play();
  }

  /** Pause at the current position */
  pause() {
    this.timeline?.pause();
  }

  /**
   * Step forward by one algorithm step.
   * We seek to the label of the NEXT step, which snaps the timeline there
   * with all intermediate tweens completed instantly.
   */
  stepForward() {
    if (!this.timeline) return;
    const next = Math.min(this.currentStep + 1, this.stepMarkers.length - 1);
    this.timeline.pause();
    this.timeline.seek(this.stepMarkers[next]);
    this.currentStep = next;
  }

  /**
   * Step backward by one algorithm step.
   * GSAP timelines are fully reversible — seeking back replays all tweens in
   * reverse (color reverts, bars slide back to old positions) automatically.
   */
  stepBackward() {
    if (!this.timeline) return;
    const prev = Math.max(this.currentStep - 1, 0);
    this.timeline.pause();
    this.timeline.seek(this.stepMarkers[prev]);
    this.currentStep = prev;
  }

  /**
   * Keep currentStep in sync when the timeline plays through normally.
   * Call this from an onUpdate callback in main.js.
   */
  syncCurrentStep() {
    if (!this.timeline) return;
    const time = this.timeline.time();
    // Find the latest label whose time ≤ current time
    let best = 0;
    this.stepMarkers.forEach((label, idx) => {
      const t = this.timeline.labels[label];
      if (t !== undefined && t <= time) {
        best = idx;
      }
    });
    this.currentStep = best;
  }

  /** Change playback speed without rebuilding the timeline */
  setSpeed(multiplier) {
    this.speed = multiplier;
    this.timeline?.timeScale(multiplier);
  }

  /** True if the algorithm has finished playing to completion */
  isDone() {
    return this.timeline
      ? this.timeline.progress() >= 1
      : false;
  }

  /** Restart from the very beginning */
  restart() {
    this.currentStep = 0;
    this.timeline?.seek(0).pause();
  }

  /** Clean up event listeners */
  destroy() {
    window.removeEventListener('resize', this._handleResize);
    this.timeline?.kill();
  }
}
