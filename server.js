// Servidor de señalización MotoGrupo.
// No transporta audio: solo presenta a los teléfonos de un mismo grupo para que
// se conecten directamente entre sí (WebRTC). Máximo 5 motoristas por grupo.
const http = require("http");
const { WebSocketServer } = require("ws");
const crypto = require("crypto");

const PORT = process.env.PORT || 8080;
const MAX_PER_ROOM = 5;
const rooms = new Map(); // room -> Map(id -> {ws, name})

const server = http.createServer((req, res) => {
  res.writeHead(200, { "content-type": "text/plain; charset=utf-8" });
  res.end(`MotoGrupo señalización OK · grupos activos: ${rooms.size}\n`);
});
const wss = new WebSocketServer({ server });

function send(ws, msg) {
  if (ws.readyState === ws.OPEN) ws.send(JSON.stringify(msg));
}

wss.on("connection", (ws) => {
  const id = crypto.randomUUID().slice(0, 8);
  let room = null;
  ws.isAlive = true;
  ws.on("pong", () => (ws.isAlive = true));

  ws.on("message", (raw) => {
    let msg;
    try { msg = JSON.parse(raw); } catch { return; }

    if (msg.type === "join" && !room) {
      const name = String(msg.name || "Motorista").slice(0, 40);
      const key = String(msg.room || "").trim().toUpperCase().slice(0, 40);
      if (!key) return;
      const members = rooms.get(key) || new Map();
      if (members.size >= MAX_PER_ROOM) { send(ws, { type: "full" }); return ws.close(); }
      send(ws, { type: "peers", you: id, peers: [...members].map(([pid, m]) => ({ id: pid, name: m.name })) });
      for (const m of members.values()) send(m.ws, { type: "peer-joined", id, name });
      members.set(id, { ws, name });
      rooms.set(key, members);
      room = key;
      return;
    }

    if (msg.type === "signal" && room) {
      const members = rooms.get(room);
      const target = members && members.get(msg.to);
      const me = members && members.get(id);
      if (target) send(target.ws, { type: "signal", from: id, name: me ? me.name : "", data: msg.data });
    }
  });

  ws.on("close", () => {
    if (!room) return;
    const members = rooms.get(room);
    if (!members) return;
    members.delete(id);
    for (const m of members.values()) send(m.ws, { type: "peer-left", id });
    if (members.size === 0) rooms.delete(room);
  });
});

// Detecta conexiones muertas (teléfono sin señal) cada 20 s.
setInterval(() => {
  for (const ws of wss.clients) {
    if (!ws.isAlive) { ws.terminate(); continue; }
    ws.isAlive = false;
    ws.ping();
  }
}, 20000);

server.listen(PORT, () => console.log(`MotoGrupo señalización escuchando en :${PORT}`));
