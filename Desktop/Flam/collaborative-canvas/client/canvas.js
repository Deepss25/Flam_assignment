/**
 * canvas.js - Canvas drawing logic without external drawing libraries.
 * Handles brush, eraser, path optimization, layer-based undo/redo, and efficient redraw.
 */

(function (global) {
  'use strict';

  /**
   * Path optimization: reduce point count while keeping smooth curves.
   * Uses distance + angle threshold to drop redundant points (Ramer-Douglas-Peucker simplified).
   * For real-time we use a simple decimation: keep point if distance from last > threshold.
   */
  function decimatePoints(points, minDistance = 2) {
    if (!points || points.length <= 2) return points;
    const out = [points[0]];
    for (let i = 1; i < points.length; i++) {
      const last = out[out.length - 1];
      const dx = points[i].x - last.x;
      const dy = points[i].y - last.y;
      if (dx * dx + dy * dy >= minDistance * minDistance) {
        out.push(points[i]);
      }
    }
    if (points.length > 1 && out[out.length - 1] !== points[points.length - 1]) {
      out.push(points[points.length - 1]);
    }
    return out;
  }

  /**
   * Single stroke: immutable after completion for undo/redo. During draw, points are appended.
   * @typedef {Object} Stroke
   * @property {string} id
   * @property {string} userId
   * @property {'brush'|'eraser'} tool
   * @property {string} color
   * @property {number} width
   * @property {{x: number, y: number}[]} points
   */

  /**
   * Draw a single stroke on ctx (brush or eraser).
   */
  function drawStroke(ctx, stroke, canvasWidth, canvasHeight) {
    if (!stroke.points.length) return;
    ctx.save();
    if (stroke.tool === 'eraser') {
      ctx.globalCompositeOperation = 'destination-out';
      ctx.strokeStyle = 'rgba(0,0,0,1)';
    } else {
      ctx.globalCompositeOperation = 'source-over';
      ctx.strokeStyle = stroke.color;
    }
    ctx.lineWidth = stroke.width;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    const p0 = stroke.points[0];
    ctx.moveTo(p0.x, p0.y);
    for (let i = 1; i < stroke.points.length; i++) {
      ctx.lineTo(stroke.points[i].x, stroke.points[i].y);
    }
    ctx.stroke();
    ctx.restore();
  }

  /**
   * CanvasManager - owns the canvas element and maintains local + remote strokes.
   * Redraw strategy: clear and redraw all strokes in order (simple and correct for undo/redo).
   */
  function CanvasManager(canvasEl, options) {
    this.canvas = canvasEl;
    this.ctx = canvasEl.getContext('2d');
    this.options = options || {};
    /** @type {Stroke[]} - All strokes in order (local + received from server) */
    this.strokes = [];
    /** Current drawing stroke (in progress); not in strokes until ended */
    this.currentStroke = null;
    /** Accumulated points for current stroke before we send batches */
    this.currentPoints = [];
    this.tool = 'brush';
    this.color = '#000000';
    this.width = 4;
    this.userId = null;
    this.minPointDistance = this.options.minPointDistance ?? 2;
    this.batchSize = this.options.batchSize ?? 8;
    this.isDrawing = false;
    this.lastPoint = null;
    /** Callbacks: onStrokeStart, onStrokePoints, onStrokeEnd (for WebSocket) */
    this.onStrokeStart = null;
    this.onStrokePoints = null;
    this.onStrokeEnd = null;
    this._boundMouseDown = this._mouseDown.bind(this);
    this._boundMouseMove = this._mouseMove.bind(this);
    this._boundMouseUp = this._mouseUp.bind(this);
    this._boundMouseLeave = this._mouseLeave.bind(this);
    this._setup();
  }

  CanvasManager.prototype._setup = function () {
    const c = this.canvas;
    const dpr = window.devicePixelRatio || 1;
    const rect = c.getBoundingClientRect();
    c.width = rect.width * dpr;
    c.height = rect.height * dpr;
    this.ctx.scale(dpr, dpr);
    this._width = rect.width;
    this._height = rect.height;
    c.addEventListener('mousedown', this._boundMouseDown);
    c.addEventListener('mousemove', this._boundMouseMove);
    c.addEventListener('mouseup', this._boundMouseUp);
    c.addEventListener('mouseleave', this._boundMouseLeave);
    c.style.width = this._width + 'px';
    c.style.height = this._height + 'px';
    window.addEventListener('resize', this._onResize.bind(this));
  };

  CanvasManager.prototype._onResize = function () {
    const c = this.canvas;
    const dpr = window.devicePixelRatio || 1;
    const rect = c.getBoundingClientRect();
    const scaleX = (rect.width * dpr) / c.width;
    const scaleY = (rect.height * dpr) / c.height;
    c.width = rect.width * dpr;
    c.height = rect.height * dpr;
    this.ctx.scale(dpr, dpr);
    this._width = rect.width;
    this._height = rect.height;
    c.style.width = this._width + 'px';
    c.style.height = this._height + 'px';
    this.redraw();
  };

  /** Convert event coordinates to canvas-relative (CSS pixels; ctx is scaled by dpr so drawing matches). */
  CanvasManager.prototype._getCoords = function (e) {
    const rect = this.canvas.getBoundingClientRect();
    return {
      x: e.clientX - rect.left,
      y: e.clientY - rect.top,
    };
  };

  CanvasManager.prototype._mouseDown = function (e) {
    if (e.button !== 0) return;
    const coords = this._getCoords(e);
    this.isDrawing = true;
    this.lastPoint = coords;
    this.currentPoints = []; // Batched points to send (first point goes only in stroke_start)
    this.currentStroke = {
      id: null,
      userId: this.userId,
      tool: this.tool,
      color: this.color,
      width: this.width,
      points: [coords],
    };
    if (this.onStrokeStart) {
      this.onStrokeStart({
        tool: this.tool,
        color: this.color,
        width: this.width,
        points: [coords],
      });
    }
  };

  CanvasManager.prototype._mouseMove = function (e) {
    const coords = this._getCoords(e);
    if (this.isDrawing && this.currentStroke) {
      const dx = coords.x - this.lastPoint.x;
      const dy = coords.y - this.lastPoint.y;
      if (dx * dx + dy * dy >= this.minPointDistance * this.minPointDistance) {
        this.lastPoint = coords;
        this.currentPoints.push(coords);
        this.currentStroke.points.push(coords);
        if (this.currentPoints.length >= this.batchSize && this.onStrokePoints) {
          this.onStrokePoints(this.currentStroke.id, this.currentPoints);
          this.currentPoints = [];
        }
        this._drawCurrentStroke();
      }
    }
  };

  CanvasManager.prototype._mouseUp = function (e) {
    if (e.button !== 0) return;
    if (this.isDrawing && this.currentStroke) {
      if (this.currentPoints.length > 0 && this.onStrokePoints) {
        this.onStrokePoints(this.currentStroke.id, this.currentPoints);
      }
      if (this.onStrokeEnd) this.onStrokeEnd(this.currentStroke.id);
      this.strokes.push(this.currentStroke);
      this.currentStroke = null;
      this.currentPoints = [];
    }
    this.isDrawing = false;
  };

  CanvasManager.prototype._mouseLeave = function () {
    if (this.isDrawing) this._mouseUp({ button: 0 });
  };

  CanvasManager.prototype._drawCurrentStroke = function () {
    if (!this.currentStroke || !this.currentStroke.points.length) return;
    drawStroke(this.ctx, this.currentStroke, this._width, this._height);
  };

  /** Full redraw: clear and draw all strokes in order. */
  CanvasManager.prototype.redraw = function () {
    const ctx = this.ctx;
    const w = this.canvas.width;
    const h = this.canvas.height;
    ctx.clearRect(0, 0, w, h);
    for (let i = 0; i < this.strokes.length; i++) {
      drawStroke(ctx, this.strokes[i], w, h);
    }
    this._drawCurrentStroke();
  };

  /** Set current stroke id (after server sends stroke_start ack with id). */
  CanvasManager.prototype.setCurrentStrokeId = function (id) {
    if (this.currentStroke) this.currentStroke.id = id;
  };

  /** Apply initial snapshot from server (e.g. on join). */
  CanvasManager.prototype.applySnapshot = function (snapshot) {
    if (!snapshot || !snapshot.strokes) return;
    this.strokes = snapshot.strokes.map((s) => ({
      id: s.id,
      userId: s.userId,
      tool: s.tool,
      color: s.color,
      width: s.width,
      points: s.points.map((p) => ({ x: p.x, y: p.y })),
    }));
    this.redraw();
  };

  /** Remote: start of a new stroke from another user. */
  CanvasManager.prototype.remoteStrokeStart = function (payload) {
    const stroke = {
      id: payload.strokeId,
      userId: payload.userId,
      tool: payload.tool,
      color: payload.color,
      width: payload.width,
      points: (payload.points || []).map((p) => ({ x: p.x, y: p.y })),
    };
    this.strokes.push(stroke);
    this.redraw();
  };

  /** Remote: more points for an existing stroke. */
  CanvasManager.prototype.remoteStrokePoints = function (payload) {
    const stroke = this.strokes.find((s) => s.id === payload.strokeId);
    if (!stroke) return;
    const points = (payload.points || []).map((p) => ({ x: p.x, y: p.y }));
    stroke.points.push(...points);
    this.redraw();
  };

  /** Remote: stroke ended (no new points). */
  CanvasManager.prototype.remoteStrokeEnd = function (payload) {
    // Already have the stroke; no-op or could mark as complete
    this.redraw();
  };

  /** Global undo: remove last stroke by id. */
  CanvasManager.prototype.removeStrokeById = function (strokeId) {
    const idx = this.strokes.findIndex((s) => s.id === strokeId);
    if (idx !== -1) {
      this.strokes.splice(idx, 1);
      this.redraw();
    }
  };

  /** Global redo: add stroke back. */
  CanvasManager.prototype.addStroke = function (stroke) {
    this.strokes.push({
      id: stroke.id,
      userId: stroke.userId,
      tool: stroke.tool,
      color: stroke.color,
      width: stroke.width,
      points: (stroke.points || []).map((p) => ({ x: p.x, y: p.y })),
    });
    this.redraw();
  };

  CanvasManager.prototype.setTool = function (tool) {
    this.tool = tool;
  };
  CanvasManager.prototype.setColor = function (color) {
    this.color = color;
  };
  CanvasManager.prototype.setWidth = function (w) {
    this.width = Math.max(1, Math.min(50, w));
  };
  CanvasManager.prototype.setUserId = function (id) {
    this.userId = id;
  };

  global.CanvasManager = CanvasManager;
  global.decimatePoints = decimatePoints;
})(typeof window !== 'undefined' ? window : this);
