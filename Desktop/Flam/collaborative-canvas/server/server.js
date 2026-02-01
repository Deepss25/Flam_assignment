/**
 * server.js - Express + Socket.io server for collaborative canvas.
 * Serves static client files and handles real-time drawing and cursor events.
 */

const path = require('path');
const express = require('express');
const { createServer } = require('http');
const { Server } = require('socket.io');
const { RoomManager } = require('./rooms');

const app = express();
const httpServer = createServer(app);
const io = new Server(httpServer, {
  cors: { origin: '*' },
  pingTimeout: 60000,
  pingInterval: 25000,
});

const rooms = new RoomManager();
const PORT = process.env.PORT || 3000;

// Serve client files
app.use(express.static(path.join(__dirname, '..', 'client')));

// Default route
app.get('/', (req, res) => {
  res.sendFile(path.join(__dirname, '..', 'client', 'index.html'));
});

// Optional: allow client to request a room id from server (we use default room for simplicity)
const DEFAULT_ROOM = 'default';

io.on('connection', (socket) => {
  const roomId = socket.handshake.query.roomId || DEFAULT_ROOM;
  const userName = socket.handshake.query.userName || null;

  const user = rooms.joinRoom(roomId, socket.id, userName);
  socket.join(roomId);

  const state = rooms.getDrawingState(roomId);
  const snapshot = state.getSnapshot();

  socket.emit('joined', {
    userId: socket.id,
    userColor: user.color,
    userName: user.name,
    roomId,
    snapshot,
  });

  socket.to(roomId).emit('user_joined', {
    userId: socket.id,
    color: user.color,
    name: user.name,
  });

  // Send current room users to the new user
  const roomUsers = rooms.getRoomUsers(roomId).filter((u) => u.id !== socket.id);
  socket.emit('room_users', roomUsers);

  // --- Drawing events ---

  // Start of a new stroke (first point). Server creates stroke, sends id back to sender, broadcasts to others.
  socket.on('stroke_start', (payload) => {
    if (!state || !payload || typeof payload.tool !== 'string') return;
    const stroke = state.startStroke({
      userId: socket.id,
      tool: payload.tool,
      color: payload.color,
      width: payload.width,
      points: Array.isArray(payload.points) ? payload.points : [],
    });
    socket.emit('stroke_start_ack', { strokeId: stroke.id });
    socket.to(roomId).emit('stroke_start', {
      strokeId: stroke.id,
      userId: socket.id,
      tool: stroke.tool,
      color: stroke.color,
      width: stroke.width,
      points: stroke.points,
    });
  });

  // Streaming points during draw (batched). Server appends to stroke and broadcasts.
  socket.on('stroke_points', (payload) => {
    if (!state || !payload || !payload.strokeId || !Array.isArray(payload.points)) return;
    state.appendPointsToLastStroke(payload.strokeId, payload.points);
    socket.to(roomId).emit('stroke_points', {
      strokeId: payload.strokeId,
      points: payload.points,
    });
  });

  // End of stroke (optional; client may use stroke_points until release). Sync final state.
  socket.on('stroke_end', (payload) => {
    if (!state || !payload) return;
    socket.to(roomId).emit('stroke_end', {
      strokeId: payload.strokeId,
    });
  });

  // Cursor position (throttled on client)
  socket.on('cursor', (payload) => {
    if (typeof payload?.x !== 'number' || typeof payload?.y !== 'number') return;
    rooms.setCursor(roomId, socket.id, payload.x, payload.y);
    socket.to(roomId).emit('cursor', {
      userId: socket.id,
      x: payload.x,
      y: payload.y,
    });
  });

  // Global undo
  socket.on('undo', () => {
    if (!state) return;
    const { undone } = state.undo();
    if (undone) {
      io.to(roomId).emit('undo', { strokeId: undone.id });
    }
  });

  // Global redo
  socket.on('redo', () => {
    if (!state) return;
    const { redone } = state.redo();
    if (redone) {
      io.to(roomId).emit('redo', { stroke: redone });
    }
  });

  socket.on('disconnect', () => {
    rooms.leaveRoom(roomId, socket.id);
    socket.to(roomId).emit('user_left', { userId: socket.id });
  });
});

httpServer.listen(PORT, () => {
  console.log(`Collaborative Canvas server at http://localhost:${PORT}`);
});
