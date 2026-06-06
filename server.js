const express = require("express");
const http = require("http");
const { Server } = require("socket.io");
const path = require("path");

const app = express();
const server = http.createServer(app);
const io = new Server(server);

app.use(express.static(path.join(__dirname, "public")));

// ── Statements ────────────────────────────────────────────────────
const statements = [
  { id: 1, unit: "Neural Rights", text: "The concept of 'mental privacy' is already obsolete. We freely surrender granular psychological data to social media algorithms every day, and brain-data collection is merely a more direct version of what we have already consented to." },
  { id: 2, unit: "Cognitive Liberty", text: "A commercial airline pilot who refuses to wear a non-invasive neural fatigue monitor, one that could prevent a crash, is exercising cognitive liberty at the expense of passenger safety, and the airline should be within its rights to ground them." },
];

// ── Room Management ───────────────────────────────────────────────
const rooms = {};

function generateCode() {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  let code = "";
  for (let i = 0; i < 5; i++) code += chars[Math.floor(Math.random() * chars.length)];
  return code;
}

// ── Socket.io ─────────────────────────────────────────────────────
io.on("connection", (socket) => {
  console.log("Connected:", socket.id);

  socket.on("host-create", (callback) => {
    let code = generateCode();
    while (rooms[code]) code = generateCode();

    rooms[code] = {
      hostId: socket.id,
      activeStatement: null,
      participants: {},
      revealed: {},
      locked: {},
    };

    socket.join(code);
    callback({ code, statements });
    console.log(`Room ${code} created by ${socket.id}`);
  });

  socket.on("student-join", ({ code, name }, callback) => {
    const room = rooms[code];
    if (!room) return callback({ error: "Room not found. Check your code and try again." });

    room.participants[socket.id] = { name, votes: {} };
    socket.join(code);

    io.to(room.hostId).emit("participant-joined", {
      id: socket.id,
      name,
      count: Object.keys(room.participants).length,
    });

    callback({
      success: true,
      statements,
      activeStatement: room.activeStatement,
      revealed: room.revealed,
      locked: room.locked,
    });

    console.log(`${name} joined room ${code}`);
  });

  socket.on("host-select-statement", ({ code, statementId }) => {
    const room = rooms[code];
    if (!room || room.hostId !== socket.id) return;
    room.activeStatement = statementId;
    io.to(code).emit("statement-activated", { statementId });
  });

  socket.on("student-vote", ({ code, statementId, value }) => {
    const room = rooms[code];
    if (!room || !room.participants[socket.id]) return;
    if (room.locked[statementId]) return;

    room.participants[socket.id].votes[statementId] = value;

    const totalParticipants = Object.keys(room.participants).length;
    const votedCount = Object.values(room.participants).filter(
      (p) => p.votes[statementId] !== undefined
    ).length;

    io.to(room.hostId).emit("vote-update", {
      statementId,
      votedCount,
      totalParticipants,
    });
  });

  socket.on("host-reveal", ({ code, statementId }) => {
    const room = rooms[code];
    if (!room || room.hostId !== socket.id) return;

    room.revealed[statementId] = true;
    room.locked[statementId] = true;

    const tally = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };
    const totalVoters = Object.keys(room.participants).length;
    Object.values(room.participants).forEach((p) => {
      const v = p.votes[statementId];
      if (v) tally[v]++;
    });

    io.to(code).emit("results-revealed", { statementId, tally, totalVoters });
  });

  socket.on("host-lock", ({ code, statementId }) => {
    const room = rooms[code];
    if (!room || room.hostId !== socket.id) return;
    room.locked[statementId] = true;
    io.to(code).emit("voting-locked", { statementId });
  });

  socket.on("host-reset-statement", ({ code, statementId }) => {
    const room = rooms[code];
    if (!room || room.hostId !== socket.id) return;

    Object.values(room.participants).forEach((p) => {
      delete p.votes[statementId];
    });
    room.revealed[statementId] = false;
    room.locked[statementId] = false;

    io.to(code).emit("statement-reset", { statementId });
  });

  socket.on("disconnect", () => {
    for (const [code, room] of Object.entries(rooms)) {
      if (room.hostId === socket.id) {
        io.to(code).emit("session-ended");
        delete rooms[code];
        console.log(`Room ${code} closed (host disconnected)`);
      } else if (room.participants[socket.id]) {
        const name = room.participants[socket.id].name;
        delete room.participants[socket.id];
        io.to(room.hostId).emit("participant-left", {
          id: socket.id,
          name,
          count: Object.keys(room.participants).length,
        });
        console.log(`${name} left room ${code}`);
      }
    }
  });
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => console.log(`Server running on port ${PORT}`));
