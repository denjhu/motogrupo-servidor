const test = require("node:test");
const assert = require("node:assert");
const net = require("net");
const { spawn } = require("child_process");
const WebSocket = require("ws");

const PORT = 18099;
let srv;
test.before(async () => {
  srv = spawn(process.execPath, ["server.js"], { cwd: __dirname, env: { ...process.env, PORT } });
  await new Promise((ok) => srv.stdout.once("data", ok));
});
test.after(() => srv.kill());

const open = () => new Promise((ok, fail) => {
  const ws = new WebSocket(`ws://127.0.0.1:${PORT}`);
  ws.log = [];
  ws.on("message", (d) => ws.log.push(JSON.parse(d)));
  ws.on("error", fail);
  ws.on("open", () => ok(ws));
});
async function until(fn) {
  for (let i = 0; i < 100; i++) { const v = fn(); if (v) return v; await new Promise((r) => setTimeout(r, 20)); }
  assert.fail("no llegó: " + fn);
}
async function join(room, uid) {
  const ws = await open();
  ws.send(JSON.stringify({ type: "join", room, uid, name: uid }));
  ws.first = await until(() => ws.log[0]);
  return ws;
}

test("los datos inválidos no botan el servidor", async () => {
  const bad = await open();
  for (const m of ["null", "no es json", '{"type":"join","room":"X","name":{"toString":1}}']) bad.send(m);
  const corrupt = await open();
  const closed = new Promise((ok) => corrupt.on("close", ok));
  corrupt._socket.write(Buffer.from([0xff, 0xff, 0xff, 0xff]));
  await closed;
  await new Promise((ok) => { const s = net.connect(PORT, "127.0.0.1", () => s.write("GET // HTTP/1.1\r\nHost: x\r\n\r\n")); s.once("data", () => { s.destroy(); ok(); }); });
  assert.strictEqual((await fetch(`http://127.0.0.1:${PORT}/w/RUTA9?wa`)).status, 200);
  assert.strictEqual(srv.exitCode, null);
  bad.close();
});

test("quien vuelve reemplaza su conexión vieja; un sexto no entra", async () => {
  const all = [];
  for (const u of ["a", "b", "c", "d", "e"]) all.push(await join("LLENO", u));
  const kicked = new Promise((ok) => all[0].on("close", ok));
  const back = await join("LLENO", "a");
  assert.strictEqual(back.first.type, "peers");
  assert.strictEqual(back.first.peers.length, 4);
  assert.strictEqual(await kicked, 4001);
  await until(() => all[1].log.some((m) => m.type === "peer-joined" && m.id === back.first.you));
  assert.strictEqual(all[1].log.filter((m) => m.type === "peer-left").length, 1);
  assert.strictEqual((await join("LLENO", "f")).first.type, "full");
  for (const w of [...all, back]) w.close();
});
