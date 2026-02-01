# Architecture

## Data Flow Diagram

```
┌─────────────────────────────────────────────────────────────────────────────┐
│                              CLIENT (Browser)                                │
│  ┌──────────────┐    ┌──────────────┐    ┌─────────────────────────────────┐│
│  │   Toolbar    │───▶│   Canvas     │───▶│  CanvasManager (canvas.js)       ││
│  │ (tools, etc) │    │   (mouse)    │    │  - stroke state (local + remote) ││
│  └──────────────┘    └──────────────┘    │  - path optimization (min dist)  ││
│                                          │  - batch points, redraw         ││
│                                          └───────────────┬─────────────────┘│
│                                                          │                   │
│                                                          ▼                   │
│  ┌──────────────────────────────────────────────────────────────────────┐   │
│  │  SocketClient (websocket.js)                                          │   │
│  │  - send: stroke_start, stroke_points, stroke_end, cursor, undo, redo  │   │
│  │  - receive: joined, stroke_*, cursor, undo, redo, user_joined/left     │   │
│  └──────────────────────────────────────────────────────────────────────┘   │
└─────────────────────────────────────────────────────────────────────────────┘
                                        │
                                        │ Socket.io (WebSocket)
                                        ▼
┌─────────────────────────────────────────────────────────────────────────────┐
│                              SERVER (Node.js)                                │
│  ┌──────────────────────────────────────────────────────────────────────┐   │
│  │  server.js (Express + Socket.io)                                       │   │
│  │  - rooms (RoomManager), drawing state (DrawingState per room)          │   │
│  │  - join: assign user color, send snapshot; broadcast user_joined        │   │
│  │  - stroke_start → startStroke, ack to sender, broadcast to others      │   │
│  │  - stroke_points → append points, broadcast                             │   │
│  │  - stroke_end → broadcast                                               │   │
│  │  - cursor → update room user cursor, broadcast                          │   │
│  │  - undo/redo → mutate state, broadcast to room                          │   │
│  └──────────────────────────────────────────────────────────────────────┘   │
│  ┌──────────────┐    ┌──────────────────────────────────────────────────┐   │
│  │  rooms.js    │    │  drawing-state.js                                 │   │
│  │  RoomManager │    │  DrawingState: strokes[], redoStack, add/undo/redo │   │
│  │  users, color│    │  Single source of truth per room                   │   │
│  └──────────────┘    └──────────────────────────────────────────────────┘   │
└─────────────────────────────────────────────────────────────────────────────┘
```

**Flow summary**

1. User draws → CanvasManager captures mouse path, optimizes points (min distance), batches points.
2. First point → `stroke_start` to server; server creates stroke, returns `stroke_start_ack` (stroke id), broadcasts `stroke_start` to others.
3. More points → `stroke_points(strokeId, points)` in batches; server appends and broadcasts; clients append to the same stroke and redraw.
4. Mouse up → `stroke_end`; server broadcasts; clients treat stroke as complete.
5. Cursor → Throttled `cursor(x,y)`; server stores per user and broadcasts; clients draw remote cursors.
6. Undo → Client sends `undo`; server pops last stroke, broadcasts `undo(strokeId)`; all clients remove that stroke. Redo is symmetric (server pushes from redo stack, broadcasts `redo(stroke)`).

---

## WebSocket Protocol

All events are Socket.io events (client ↔ server).

### Client → Server

| Event           | Payload | Description |
|----------------|---------|-------------|
| `stroke_start`  | `{ tool, color, width, points: [{x,y}, ...] }` | Start new stroke (first point). |
| `stroke_points`| `{ strokeId, points: [{x,y}, ...] }`           | Append points to stroke (batched). |
| `stroke_end`   | `{ strokeId }`                                 | End stroke. |
| `cursor`       | `{ x, y }`                                     | Cursor position (throttled). |
| `undo`         | (none)                                         | Global undo. |
| `redo`         | (none)                                         | Global redo. |

Query params on connect: `roomId`, `userName`.

### Server → Client

| Event             | Payload | Description |
|-------------------|---------|-------------|
| `joined`          | `{ userId, userColor, userName, roomId, snapshot }` | After join; snapshot = `{ strokes }`. |
| `stroke_start_ack`| `{ strokeId }` | Response to stroke_start for the drawer. |
| `stroke_start`    | `{ strokeId, userId, tool, color, width, points }`   | New stroke from another user. |
| `stroke_points`   | `{ strokeId, points }`                               | More points for a stroke. |
| `stroke_end`      | `{ strokeId }`                                       | Stroke ended. |
| `cursor`          | `{ userId, x, y }`                                   | Other user’s cursor. |
| `undo`            | `{ strokeId }`                                       | Remove stroke (global). |
| `redo`            | `{ stroke }`                                         | Re-add stroke (global). |
| `user_joined`     | `{ userId, color, name }`                             | New user in room. |
| `user_left`       | `{ userId }`                                         | User left. |
| `room_users`      | `[{ id, color, name, cursor? }, ...]`                 | Current users (sent after join). |

---

## Undo/Redo Strategy

- **Single source of truth**: Server holds `DrawingState` per room: ordered list of strokes and a redo stack (stroke ids or full strokes).
- **Undo**: Client sends `undo`. Server pops the last stroke from `strokes`, pushes it (or its id) onto `redoStack`, then broadcasts `undo({ strokeId })` to the whole room. Every client removes the stroke with that id from their local list and redraws.
- **Redo**: Client sends `redo`. Server pops from `redoStack` and pushes back onto `strokes`, then broadcasts `redo({ stroke })`. Every client adds that stroke and redraws.
- **Global**: Undo/redo are room-global: “last stroke” is the last one in the server’s list, regardless of who drew it. So “User A undoes” means “last stroke in the room is undone,” which might be User B’s stroke. No per-user undo stack; conflict is avoided by a single linear history.
- **Consistency**: All clients apply the same undo/redo events in the same order, so state stays in sync as long as they receive the same sequence from the server.

---

## Performance Decisions

1. **Path optimization**: Points are dropped if they are within `minPointDistance` (default 2) of the previous point. This cuts message size and redraw cost without visibly changing the line (distance-based decimation).
2. **Batching**: Client sends points in batches (e.g. every 8 points) via `stroke_points` instead of one message per point. Reduces WebSocket traffic and server work while keeping real-time feel.
3. **Redraw strategy**: Full redraw: clear canvas and redraw all strokes in order. No dirty regions or layer caching. Simple and correct for undo/redo and overlapping strokes; acceptable for hundreds of strokes. For very large drawings, we could add layers or incremental draw.
4. **Cursor throttling**: Cursor position is sent at most every 50 ms (setInterval on client). Reduces cursor traffic without making the cursor feel laggy.
5. **No client-side prediction**: Remote strokes are drawn only when server events arrive. We could predict our own stroke and reconcile on ack to reduce perceived latency; current implementation keeps logic simple and avoids rollback complexity.

---

## Conflict Resolution

- **Overlapping strokes**: No pixel-level conflict. Each stroke is a separate object. Order is determined by completion order on the server: strokes are appended to the list in the order `stroke_start` is processed. When two users draw at once, the server orders by receipt; clients all apply the same order, so everyone sees the same “who is on top.”
- **Simultaneous undo**: If two users press Undo at once, the server processes two `undo` events; the first removes the last stroke and broadcasts; the second removes the new “last” stroke and broadcasts. Both clients apply both events, so the last two strokes are removed. No OT or CRDT; we rely on server ordering and a single linear history.
- **Eraser**: Eraser is just a stroke with `tool: 'eraser'`, drawn with `destination-out`. It affects whatever is underneath in draw order (all previous strokes). No special conflict handling beyond stroke order.
