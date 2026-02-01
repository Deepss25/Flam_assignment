/**
 * drawing-state.js - Canvas state management for the collaborative canvas.
 * Maintains a single source of truth for strokes and supports global undo.
 * Each stroke has a unique id; undo removes the last stroke by order of completion.
 */

const { randomUUID } = require('crypto');

/** @typedef {{ id: string, userId: string, tool: 'brush'|'eraser', color: string, width: number, points: Array<{x: number, y: number}> }} Stroke */

class DrawingState {
  constructor() {
    /** @type {Stroke[]} */
    this.strokes = [];
    /** @type {string[]} - Stack of stroke ids for redo (when we undo, we push here) */
    this.redoStack = [];
  }

  /**
   * Add a completed stroke. Called when client sends stroke_end.
   * @param {Omit<Stroke, 'id'>} strokeData
   * @returns {Stroke}
   */
  addStroke(strokeData) {
    const stroke = {
      id: randomUUID(),
      userId: strokeData.userId,
      tool: strokeData.tool,
      color: strokeData.color,
      width: strokeData.width,
      points: [...strokeData.points],
    };
    this.strokes.push(stroke);
    this.redoStack = []; // Clear redo on new action
    return stroke;
  }

  /**
   * Append points to the last stroke (during real-time drawing).
   * Used when we receive stroke_points for the current stroke.
   */
  appendPointsToLastStroke(strokeId, points) {
    const stroke = this.strokes.find((s) => s.id === strokeId);
    if (stroke && Array.isArray(points)) {
      stroke.points.push(...points);
    }
  }

  /**
   * Start a new stroke (first point). Returns the new stroke id.
   * @param {Omit<Stroke, 'id'|'points'> & { points: Array<{x: number, y: number}> }} strokeData
   * @returns {Stroke}
   */
  startStroke(strokeData) {
    const stroke = {
      id: randomUUID(),
      userId: strokeData.userId,
      tool: strokeData.tool,
      color: strokeData.color,
      width: strokeData.width,
      points: [...strokeData.points],
    };
    this.strokes.push(stroke);
    this.redoStack = [];
    return stroke;
  }

  /**
   * Global undo: remove the last stroke regardless of user.
   * @returns {{ undone: Stroke | null }}
   */
  undo() {
    if (this.strokes.length === 0) {
      return { undone: null };
    }
    const undone = this.strokes.pop();
    if (undone) this.redoStack.push(undone.id);
    return { undone };
  }

  /**
   * Global redo: re-apply the last undone stroke.
   * @returns {{ redone: Stroke | null }}
   */
  redo() {
    if (this.redoStack.length === 0) return { redone: null };
    const id = this.redoStack.pop();
    const stroke = this.getStrokeById(id);
    if (!stroke) return { redone: null };
    this.strokes.push(stroke);
    return { redone: stroke };
  }

  getStrokeById(id) {
    return this.strokes.find((s) => s.id === id) ?? null;
  }

  /** Full snapshot for new clients joining the room. */
  getSnapshot() {
    return {
      strokes: this.strokes.map((s) => ({
        id: s.id,
        userId: s.userId,
        tool: s.tool,
        color: s.color,
        width: s.width,
        points: s.points.map((p) => ({ ...p })),
      })),
    };
  }

  /** For conflict resolution: we order strokes by completion. No OT; last stroke on top. */
  getOrderedStrokes() {
    return [...this.strokes];
  }
}

module.exports = { DrawingState };
