// Servidor MotoGrupo.
// No transporta audio: presenta a los teléfonos de un mismo grupo para que se conecten
// directamente entre sí (WebRTC), reparte credenciales TURN, reenvía ubicaciones y sirve
// las páginas de invitación y privacidad, y la versión web para iPhone (/w/CODIGO).
// Máximo 5 motoristas por grupo.
//
// Variables de entorno opcionales:
//   CF_TURN_KEY_ID / CF_TURN_API_TOKEN   TURN de Cloudflare (gratis hasta 1 TB/mes)
//   TURN_URLS / TURN_USERNAME / TURN_CREDENTIAL   cualquier otro TURN (URLs separadas por coma)
//   APP_SHA256   huella SHA-256 del certificado de la app (para que los enlaces abran la app)
const http = require("http");
const { WebSocketServer } = require("ws");
const crypto = require("crypto");
const fs = require("fs");
const path = require("path");

const PORT = process.env.PORT || 8080;
const MAX_PER_ROOM = 5;
const APP_ID = "cl.motogrupo";
const APP_SHA256 = process.env.APP_SHA256 || "86:A0:0A:1A:D6:0E:BE:F2:9A:E6:A0:1F:FD:22:6A:5C:27:76:37:E5:22:F9:F1:3D:38:0B:F7:5E:A0:2D:1A:22";
const rooms = new Map(); // room -> Map(id -> {ws, name, uid})
const WEB_APP = fs.readFileSync(path.join(__dirname, "web.html"), "utf8");

// ---------------------------------------------------------------- TURN
let turnCache = { at: 0, servers: [] };
async function iceServers() {
  const out = [{ urls: ["stun:stun.cloudflare.com:3478", "stun:stun.l.google.com:19302"] }];
  if (process.env.TURN_URLS) {
    out.push({
      urls: process.env.TURN_URLS.split(",").map((s) => s.trim()).filter(Boolean),
      username: process.env.TURN_USERNAME || "",
      credential: process.env.TURN_CREDENTIAL || "",
    });
  }
  const keyId = process.env.CF_TURN_KEY_ID, token = process.env.CF_TURN_API_TOKEN;
  if (keyId && token) {
    if (Date.now() - turnCache.at > 6 * 3600 * 1000) {
      try {
        const r = await fetch(`https://rtc.live.cloudflare.com/v1/turn/keys/${keyId}/credentials/generate-ice-servers`, {
          method: "POST",
          headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
          body: JSON.stringify({ ttl: 86400 }),
          signal: AbortSignal.timeout(5000),
        });
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        const j = await r.json();
        const list = Array.isArray(j.iceServers) ? j.iceServers : j.iceServers ? [j.iceServers] : [];
        const servers = list.filter((s) => s.username);
        if (!servers.length) throw new Error("respuesta sin credenciales");
        turnCache = { at: Date.now(), servers };
      } catch (e) {
        // Se conservan las credenciales anteriores (duran 24 h) y se reintenta en un minuto.
        turnCache.at = Date.now() - 6 * 3600 * 1000 + 60000;
        console.error("TURN Cloudflare:", e.message);
      }
    }
    out.push(...turnCache.servers);
  }
  return out;
}

// ---------------------------------------------------------------- Páginas HTTP
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const page = (title, body) => `<!DOCTYPE html><html lang="es"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(title)}</title>
<style>body{font-family:system-ui,sans-serif;background:#0e0e10;color:#eee;max-width:640px;margin:auto;padding:24px;line-height:1.55}
h1{color:#ff7a1a}a.btn{display:block;text-align:center;background:#ff7a1a;color:#000;font-weight:700;font-size:22px;
padding:18px;border-radius:18px;text-decoration:none;margin:24px 0}.code{font-size:44px;font-weight:800;letter-spacing:4px;text-align:center}
small,.dim{color:#a0a0a8}</style></head><body>${body}</body></html>`;

function invitePage(code) {
  const c = esc(code);
  return page(`Únete a ${code} en MotoGrupo`, `<h1>MotoGrupo</h1>
<p>Te invitaron a hablar con el grupo:</p><p class="code">${c}</p>
<a class="btn" id="android" href="intent://g/${encodeURIComponent(code)}#Intent;scheme=motogrupo;package=${APP_ID};end">Abrir en MotoGrupo (Android)</a>
<a class="btn" id="web" style="background:#2a2a30;color:#eee" href="/w/${encodeURIComponent(code)}">¿Tienes iPhone? Entra desde el navegador</a>
<p class="dim">¿Android sin la app? Pídele el instalador a quien te invitó, instálalo y vuelve a tocar el enlace.
También puedes abrir MotoGrupo → <b>Por Internet</b> y escribir el código <b>${c}</b>.</p>
<script>if(/iPhone|iPad|iPod/.test(navigator.userAgent)){var a=document.getElementById("android"),w=document.getElementById("web");
w.style.background="#ff7a1a";w.style.color="#000";w.textContent="Entrar al grupo";a.parentNode.insertBefore(w,a);a.style.display="none";}</script>`);
}

const PRIVACY = page("Privacidad · MotoGrupo", `<h1>Política de privacidad de MotoGrupo</h1>
<p class="dim">Última actualización: 10 de diciembre de 2026</p>
<p>MotoGrupo es un intercomunicador para grupos de motoristas. Esta política explica qué datos usa.</p>
<h2>Audio</h2><p>La voz viaja directamente entre los teléfonos del grupo (cifrada con WebRTC) o por Bluetooth.
Si la red móvil impide la conexión directa, pasa cifrada por un servidor de retransmisión (TURN) que no puede escucharla.
MotoGrupo <b>no graba ni guarda</b> conversaciones.</p>
<h2>Nombre y código de grupo</h2><p>Tu nombre y el código del grupo se envían al servidor solo para presentarte a los demás
mientras estás conectado. Se borran de la memoria del servidor al salir; no se guardan en bases de datos.</p>
<h2>Ubicación (opcional)</h2><p>Solo si activas "Compartir ubicación", tu posición se envía a los demás integrantes de tu grupo
mientras estás conectado, para mostrarla en el mapa y avisar si alguien se queda atrás. El servidor la reenvía y no la guarda.</p>
<h2>Versión web</h2><p>La versión web (para iPhone) funciona igual: la voz va directa entre teléfonos, tu nombre y
el código del grupo solo se guardan en tu propio navegador para la próxima vez.</p>
<h2>Botón del manillar (accesibilidad)</h2><p>Si activas el servicio de accesibilidad, MotoGrupo solo detecta la tecla que tú
configuraste y solo mientras estás en un grupo. No lee el contenido de la pantalla ni lo que escribes.</p>
<h2>Datos que no recopilamos</h2><p>No usamos publicidad, analítica ni cuentas de usuario. No vendemos ni compartimos datos con terceros.</p>
<h2>Contacto</h2><p>Para dudas, escribe a través del repositorio del proyecto en GitHub (sección Issues).</p>`);

const server = http.createServer((req, res) => {
  const p = req.url.split("?")[0];
  if (p === "/.well-known/assetlinks.json") {
    res.writeHead(200, { "content-type": "application/json" });
    return res.end(JSON.stringify([{
      relation: ["delegate_permission/common.handle_all_urls"],
      target: { namespace: "android_app", package_name: APP_ID, sha256_cert_fingerprints: [APP_SHA256] },
    }]));
  }
  const m = p.match(/^\/g\/([A-Za-z0-9-]{3,20})\/?$/);
  if (m) {
    res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
    return res.end(invitePage(m[1].toUpperCase()));
  }
  if (p === "/w" || p === "/w/" || /^\/w\/[A-Za-z0-9-]{3,20}\/?$/.test(p)) {
    res.writeHead(200, { "content-type": "text/html; charset=utf-8", "cache-control": "no-cache" });
    return res.end(WEB_APP);
  }
  if (p === "/privacidad") {
    res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
    return res.end(PRIVACY);
  }
  res.writeHead(200, { "content-type": "text/plain; charset=utf-8" });
  res.end(`MotoGrupo señalización OK · grupos activos: ${rooms.size}\n`);
});
const wss = new WebSocketServer({ server, maxPayload: 64 * 1024 });

function send(ws, msg) {
  if (ws.readyState === ws.OPEN) ws.send(JSON.stringify(msg));
}

function drop(members, id) {
  if (!members.delete(id)) return;
  for (const m of members.values()) send(m.ws, { type: "peer-left", id });
}

wss.on("connection", (ws) => {
  const id = crypto.randomUUID().slice(0, 8);
  let room = null;
  ws.isAlive = true;
  ws.on("pong", () => (ws.isAlive = true));
  ws.on("error", (e) => console.error("WebSocket:", e.message)); // sin esto, una trama corrupta bota el proceso
  // Un mensaje inválido se descarta; nunca debe botar el servidor.
  ws.on("message", (raw) => onMessage(raw).catch((e) => console.error("Mensaje inválido:", e.message)));

  async function onMessage(raw) {
    const msg = JSON.parse(raw);

    if (msg.type === "join" && !room) {
      const name = String(msg.name || "Motorista").slice(0, 40);
      const uid = String(msg.uid || id).slice(0, 40);
      const key = String(msg.room || "").trim().toUpperCase().slice(0, 40);
      if (!key) return;
      room = key; // se marca antes del await para no procesar dos "join"
      const ice = await iceServers();
      if (ws.readyState !== ws.OPEN) return;
      const members = rooms.get(key) || new Map();
      // El mismo teléfono que vuelve reemplaza a su conexión anterior, que quizá aún no se detecta muerta.
      for (const [pid, m] of members) if (m.uid === uid) { drop(members, pid); m.ws.close(4001, "reemplazado"); }
      if (members.size >= MAX_PER_ROOM) { room = null; send(ws, { type: "full" }); return ws.close(); }
      members.set(id, { ws, name, uid });
      rooms.set(key, members);
      const peers = [...members].filter(([pid]) => pid !== id).map(([pid, m]) => ({ id: pid, name: m.name, uid: m.uid }));
      send(ws, { type: "peers", you: id, peers, iceServers: ice });
      for (const [pid, m] of members) if (pid !== id) send(m.ws, { type: "peer-joined", id, name, uid });
      return;
    }

    if (!room) return;
    const members = rooms.get(room);
    if (!members || !members.has(id)) return;

    if (msg.type === "signal") {
      const target = members.get(msg.to);
      const me = members.get(id);
      if (target) send(target.ws, { type: "signal", from: id, name: me.name, uid: me.uid, data: msg.data });
    } else if (msg.type === "loc") {
      const lat = Number(msg.lat), lon = Number(msg.lon);
      if (!isFinite(lat) || !isFinite(lon)) return;
      const out = { type: "loc", from: id, lat, lon, speed: Number(msg.speed) || 0, t: Date.now() };
      for (const [pid, m] of members) if (pid !== id) send(m.ws, out);
    }
  }

  ws.on("close", () => {
    if (!room) return;
    const members = rooms.get(room);
    if (!members) return;
    drop(members, id);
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
