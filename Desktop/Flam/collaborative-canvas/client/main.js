/**
 * main.js - App initialization: canvas, WebSocket, toolbar, user list, cursors overlay.
 */

(function () {
  'use strict';

  const canvasEl = document.getElementById('draw-canvas');
  const toolbar = document.getElementById('toolbar');
  const userListEl = document.getElementById('user-list');
  const statusEl = document.getElementById('status');
  const cursorsEl = document.getElementById('cursors');
  const userNameInput = document.getElementById('user-name');

  if (!canvasEl) return;

  // Pending points to send after stroke_start_ack (we don't have strokeId until server acks)
  let pendingPoints = [];

  const canvas = new CanvasManager(canvasEl, {
    minPointDistance: 2,
    batchSize: 8,
  });

  const socket = new SocketClient({
    roomId: 'default',
    get userName() {
      return (userNameInput && userNameInput.value.trim()) || null;
    },
    onConnect: () => {
      setStatus('Connected', true);
    },
    onDisconnect: (reason) => {
      setStatus('Disconnected: ' + reason, false);
    },
    onError: (err) => {
      setStatus('Error: ' + (err.message || err), false);
    },
  });

  socket.onJoined = function (data) {
    canvas.setUserId(data.userId);
    canvas.setColor(data.userColor || '#000000');
    canvas.applySnapshot(data.snapshot || { strokes: [] });
    setStatus('Joined as ' + (data.userName || data.userId), true);
    updateUserList([], data.userId, data.userColor, data.userName);
  };

  socket.onUserJoined = function (data) {
    addRemoteUser(data.userId, data.color, data.name);
  };

  socket.onUserLeft = function (data) {
    removeRemoteUser(data.userId);
    removeCursor(data.userId);
  };

  socket.onRoomUsers = function (users) {
    users.forEach((u) => addRemoteUser(u.id, u.color, u.name));
  };

  socket.onStrokeStartAck = function (data) {
    canvas.setCurrentStrokeId(data.strokeId);
    if (pendingPoints.length > 0) {
      socket.sendStrokePoints(data.strokeId, pendingPoints);
      pendingPoints = [];
        }
  };

  socket.onStrokeStart = function (data) {
    if (data.userId === canvas.userId) return;
    canvas.remoteStrokeStart(data);
  };

  socket.onStrokePoints = function (data) {
    canvas.remoteStrokePoints(data);
  };

  socket.onStrokeEnd = function (data) {
    canvas.remoteStrokeEnd(data);
  };

  socket.onCursor = function (data) {
    if (data.userId === canvas.userId) return;
    setCursor(data.userId, data.x, data.y);
  };

  socket.onUndo = function (data) {
    canvas.removeStrokeById(data.strokeId);
  };

  socket.onRedo = function (data) {
    canvas.addStroke(data.stroke);
  };

  canvas.onStrokeStart = function (payload) {
    pendingPoints = [];
    socket.sendStrokeStart(payload);
  };

  canvas.onStrokePoints = function (strokeId, points) {
    if (strokeId) {
      socket.sendStrokePoints(strokeId, points);
    } else {
      pendingPoints.push(...points);
    }
  };

  canvas.onStrokeEnd = function (strokeId) {
    if (strokeId) socket.sendStrokeEnd(strokeId);
  };

  // Cursor: throttle movement before sending
  let cursorThrottle = null;
  let lastCursor = { x: 0, y: 0 };
  canvasEl.addEventListener('mousemove', function (e) {
    const rect = canvasEl.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    lastCursor.x = x;
    lastCursor.y = y;
    if (!cursorThrottle) {
      cursorThrottle = setInterval(function () {
        socket.sendCursor(lastCursor.x, lastCursor.y);
      }, 50);
    }
  });
  canvasEl.addEventListener('mouseleave', function () {
    if (cursorThrottle) {
      clearInterval(cursorThrottle);
      cursorThrottle = null;
    }
  });

  function setStatus(text, ok) {
    if (statusEl) {
      statusEl.textContent = text;
      statusEl.className = 'status ' + (ok ? 'connected' : 'disconnected');
    }
  }

  const users = new Map(); // userId -> { color, name }

  function updateUserList(roomUsers, myId, myColor, myName) {
    if (!userListEl) return;
    const list = [];
    if (myId) list.push({ id: myId, color: myColor, name: myName || 'You' });
    roomUsers.forEach((u) => list.push({ id: u.id, color: u.color, name: u.name || u.id }));
    userListEl.innerHTML = list
      .map(
        (u) =>
          '<li class="user" data-id="' +
          u.id +
          '"><span class="user-dot" style="background:' +
          (u.color || '#999') +
          '"></span> ' +
          (u.name || u.id) +
          '</li>'
      )
      .join('');
  }

  function addRemoteUser(id, color, name) {
    users.set(id, { color, name });
    if (userListEl) {
      const li = document.createElement('li');
      li.className = 'user';
      li.dataset.id = id;
      li.innerHTML =
        '<span class="user-dot" style="background:' +
        (color || '#999') +
        '"></span> ' +
        (name || id);
      userListEl.appendChild(li);
    }
  }

  function removeRemoteUser(id) {
    users.delete(id);
    const el = userListEl && userListEl.querySelector('[data-id="' + id + '"]');
    if (el) el.remove();
  }

  function setCursor(userId, x, y) {
    if (!cursorsEl) return;
    let el = cursorsEl.querySelector('[data-cursor="' + userId + '"]');
    if (!el) {
      el = document.createElement('div');
      el.className = 'remote-cursor';
      el.dataset.cursor = userId;
      const u = users.get(userId);
      el.style.borderColor = (u && u.color) || '#666';
      cursorsEl.appendChild(el);
    }
    const rect = canvasEl.getBoundingClientRect();
    el.style.left = rect.left + x + 'px';
    el.style.top = rect.top + y + 'px';
  }

  function removeCursor(userId) {
    const el = cursorsEl && cursorsEl.querySelector('[data-cursor="' + userId + '"]');
    if (el) el.remove();
  }

  // Toolbar
  const toolBrush = document.getElementById('tool-brush');
  const toolEraser = document.getElementById('tool-eraser');
  const colorInput = document.getElementById('color');
  const widthInput = document.getElementById('width');
  const undoBtn = document.getElementById('undo-btn');
  const redoBtn = document.getElementById('redo-btn');

  if (toolBrush) {
    toolBrush.addEventListener('click', () => {
      canvas.setTool('brush');
      toolBrush.classList.add('active');
      if (toolEraser) toolEraser.classList.remove('active');
    });
  }
  if (toolEraser) {
    toolEraser.addEventListener('click', () => {
      canvas.setTool('eraser');
      toolEraser.classList.add('active');
      if (toolBrush) toolBrush.classList.remove('active');
    });
  }
  if (colorInput) {
    colorInput.addEventListener('input', () => canvas.setColor(colorInput.value));
  }
  const widthValueEl = document.getElementById('width-value');
  if (widthInput) {
    widthInput.addEventListener('input', () => {
      const w = Number(widthInput.value);
      canvas.setWidth(w);
      if (widthValueEl) widthValueEl.textContent = w;
    });
    if (widthValueEl) widthValueEl.textContent = widthInput.value;
  }
  if (undoBtn) undoBtn.addEventListener('click', () => socket.sendUndo());
  if (redoBtn) redoBtn.addEventListener('click', () => socket.sendRedo());

  if (toolBrush) toolBrush.classList.add('active');

  socket.connect();
})();
