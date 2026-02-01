/**
 * websocket.js - Socket.io client for real-time drawing and cursor sync.
 * Handles joined, stroke events, cursor, undo/redo, and user list.
 */

(function (global) {
  'use strict';

  function SocketClient(options) {
    this.options = options || {};
    this.socket = null;
    this.roomId = this.options.roomId || 'default';
    this.userName = this.options.userName || null;
    /** Callbacks: onJoined, onUserJoined, onUserLeft, onRoomUsers, onStrokeStart, onStrokePoints, onStrokeEnd, onStrokeStartAck, onCursor, onUndo, onRedo */
    this.onJoined = null;
    this.onUserJoined = null;
    this.onUserLeft = null;
    this.onRoomUsers = null;
    this.onStrokeStart = null;
    this.onStrokePoints = null;
    this.onStrokeEnd = null;
    this.onStrokeStartAck = null;
    this.onCursor = null;
    this.onUndo = null;
    this.onRedo = null;
  }

  SocketClient.prototype.connect = function () {
    const url = this.options.url || '';
    this.socket = io(url, {
      query: { roomId: this.roomId, userName: this.userName },
      reconnection: true,
      reconnectionAttempts: 5,
      reconnectionDelay: 1000,
      timeout: 20000,
    });

    this.socket.on('connect', () => {
      if (this.options.onConnect) this.options.onConnect();
    });

    this.socket.on('disconnect', (reason) => {
      if (this.options.onDisconnect) this.options.onDisconnect(reason);
    });

    this.socket.on('connect_error', (err) => {
      if (this.options.onError) this.options.onError(err);
    });

    this.socket.on('joined', (data) => {
      if (this.onJoined) this.onJoined(data);
    });

    this.socket.on('user_joined', (data) => {
      if (this.onUserJoined) this.onUserJoined(data);
    });

    this.socket.on('user_left', (data) => {
      if (this.onUserLeft) this.onUserLeft(data);
    });

    this.socket.on('room_users', (users) => {
      if (this.onRoomUsers) this.onRoomUsers(users);
    });

    this.socket.on('stroke_start_ack', (data) => {
      if (this.onStrokeStartAck) this.onStrokeStartAck(data);
    });

    this.socket.on('stroke_start', (data) => {
      if (this.onStrokeStart) this.onStrokeStart(data);
    });

    this.socket.on('stroke_points', (data) => {
      if (this.onStrokePoints) this.onStrokePoints(data);
    });

    this.socket.on('stroke_end', (data) => {
      if (this.onStrokeEnd) this.onStrokeEnd(data);
    });

    this.socket.on('cursor', (data) => {
      if (this.onCursor) this.onCursor(data);
    });

    this.socket.on('undo', (data) => {
      if (this.onUndo) this.onUndo(data);
    });

    this.socket.on('redo', (data) => {
      if (this.onRedo) this.onRedo(data);
    });

    return this;
  };

  SocketClient.prototype.sendStrokeStart = function (payload) {
    if (this.socket && this.socket.connected) {
      this.socket.emit('stroke_start', payload);
    }
  };

  SocketClient.prototype.sendStrokePoints = function (strokeId, points) {
    if (this.socket && this.socket.connected && strokeId) {
      this.socket.emit('stroke_points', { strokeId, points });
    }
  };

  SocketClient.prototype.sendStrokeEnd = function (strokeId) {
    if (this.socket && this.socket.connected) {
      this.socket.emit('stroke_end', { strokeId });
    }
  };

  SocketClient.prototype.sendCursor = function (x, y) {
    if (this.socket && this.socket.connected) {
      this.socket.emit('cursor', { x, y });
    }
  };

  SocketClient.prototype.sendUndo = function () {
    if (this.socket && this.socket.connected) {
      this.socket.emit('undo');
    }
  };

  SocketClient.prototype.sendRedo = function () {
    if (this.socket && this.socket.connected) {
      this.socket.emit('redo');
    }
  };

  SocketClient.prototype.disconnect = function () {
    if (this.socket) {
      this.socket.disconnect();
    }
  };

  global.SocketClient = SocketClient;
})(typeof window !== 'undefined' ? window : this);
