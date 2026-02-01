# Collaborative Canvas

A real-time multi-user drawing application. Multiple users can draw on the same canvas simultaneously with live synchronization, global undo/redo, and visible cursors.

## Setup

```bash
npm install
npm start
```

Then open **http://localhost:3000** in your browser. Use multiple tabs or devices on the same network to test with several users.

## How to Test with Multiple Users

1. Run `npm start` and open http://localhost:3000 in one browser tab.
2. Open the same URL in another tab (or another browser/device on the same network).
3. Optionally set a **Name** in the header so others see who is drawing.
4. Draw on the canvas; strokes and cursor positions sync in real time.
5. Use **Undo** / **Redo** in the sidebar; they apply globally (last stroke in the room is undone/redone for everyone).
6. The **Online** list shows connected users and their assigned colors; remote cursors appear as colored circles while others move the mouse over the canvas.

## Features

- **Drawing tools**: Brush and eraser, with color picker and stroke width (1–50).
- **Real-time sync**: Strokes stream as you draw (batched points), not only after release.
- **User indicators**: Each user gets a color; remote cursors show where others are pointing.
- **Conflict handling**: Strokes are ordered by completion; overlapping strokes are drawn in that order (last on top).
- **Global undo/redo**: Undo removes the last stroke in the room for everyone; redo restores the last undone stroke.
- **User list**: Sidebar lists who is online and their color.

## Known Limitations / Bugs

- **Canvas size**: All clients should use similar canvas size; cursor positions are in canvas coordinates and can be off if one user has a much smaller/larger view.
- **Clear canvas**: There is no “clear all” action; reload the page to start fresh (or implement a server-backed clear).
- **Reconnection**: If the connection drops, reconnecting does not re-fetch full canvas state; new tabs get the current state, but reconnected tabs may need a refresh to stay in sync.
- **Touch**: Only mouse events are implemented; touch drawing on mobile is not supported.
- **Eraser**: Eraser uses `destination-out` and affects all content beneath it (no per-layer eraser).

## Time Spent

Rough estimate: 4–6 hours (structure, server, canvas logic, WebSocket sync, undo/redo, cursors, UI, docs).

## Tech Stack

- **Frontend**: Vanilla HTML, CSS, JavaScript (no framework). Canvas 2D API only; no drawing libraries.
- **Backend**: Node.js, Express, Socket.io.
- **Real-time**: Socket.io for WebSockets; events for strokes, cursor, undo/redo, and user join/leave.

## License

MIT
