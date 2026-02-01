/**
 * rooms.js - Room management for collaborative canvas.
 * Each room has its own drawing state and list of users (socket ids + metadata).
 */

const { DrawingState } = require('./drawing-state');

/** @typedef {{ id: string, color: string, name: string, cursor: { x: number, y: number } | null }} UserInRoom */

class RoomManager {
  constructor() {
    /** @type {Map<string, { state: DrawingState, users: Map<string, UserInRoom> }>} */
    this.rooms = new Map();
    /** Default palette for assigning user colors */
    this.userColors = [
      '#e74c3c', '#3498db', '#2ecc71', '#f39c12', '#9b59b6',
      '#1abc9c', '#e67e22', '#34495e', '#e91e63', '#00bcd4',
    ];
    this.nextColorIndex = 0;
  }

  getOrCreateRoom(roomId) {
    if (!this.rooms.has(roomId)) {
      this.rooms.set(roomId, {
        state: new DrawingState(),
        users: new Map(),
      });
    }
    return this.rooms.get(roomId);
  }

  /**
   * Add user to room; assign a color. Returns user meta.
   * @param {string} roomId
   * @param {string} socketId
   * @param {string} [userName]
   */
  joinRoom(roomId, socketId, userName) {
    const room = this.getOrCreateRoom(roomId);
    const color = this.userColors[this.nextColorIndex % this.userColors.length];
    this.nextColorIndex += 1;
    const user = {
      id: socketId,
      color,
      cursor: null,
      name: userName || `User ${room.users.size + 1}`,
    };
    room.users.set(socketId, user);
    return user;
  }

  leaveRoom(roomId, socketId) {
    const room = this.rooms.get(roomId);
    if (room) {
      room.users.delete(socketId);
      if (room.users.size === 0) {
        this.rooms.delete(roomId);
      }
    }
  }

  setCursor(roomId, socketId, x, y) {
    const room = this.rooms.get(roomId);
    if (!room) return;
    const user = room.users.get(socketId);
    if (user) user.cursor = { x, y };
  }

  getRoomUsers(roomId) {
    const room = this.rooms.get(roomId);
    if (!room) return [];
    return Array.from(room.users.entries()).map(([id, u]) => ({
      id,
      color: u.color,
      cursor: u.cursor,
      name: u.name,
    }));
  }

  getDrawingState(roomId) {
    const room = this.rooms.get(roomId);
    return room ? room.state : null;
  }
}

module.exports = { RoomManager };
