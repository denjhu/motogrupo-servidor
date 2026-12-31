# MotoGrupo: intercomunicador para grupos de motos

Hasta 5 motoristas hablan entre sí desde el teléfono, sin comprar intercomunicadores. La voz viaja directa entre los teléfonos con WebRTC y no se graba.

Este repositorio contiene el **servidor de señalización** y la **versión web** (pensada para iPhone). La app de Android se conecta a este mismo servidor.

**Probar:** https://motogrupo-signaling.onrender.com/w

> Usa un plan gratuito: la primera carga puede tardar cerca de un minuto.

## Qué hace

- Voz en grupo con micrófono abierto, pulsar para hablar o modo con música
- Modo Auto: la música sigue sonando; el micrófono se abre solo cuando te hablan y se cierra al quedar en silencio
- Mapa con la ubicación de cada integrante (opcional) y punto de encuentro
- Mensajes rápidos que se leen en voz alta en el casco
- Botón de ayuda que avisa al grupo y comparte la ubicación
- Enlaces de invitación con código de grupo

## Cómo funciona

1. Cada teléfono se conecta al servidor por WebSocket e indica su código de grupo.
2. El servidor presenta a los integrantes y les entrega los datos de conexión (STUN/TURN).
3. El audio pasa directo entre los teléfonos. Si la red lo impide, usa un servidor TURN, siempre cifrado.

El servidor no usa base de datos: los grupos viven en memoria y se borran al salir.

## Decisiones técnicas

- **Tolerancia a fallos:** un mensaje inválido o una trama corrupta no bota el servidor.
- **Reconexión:** si un teléfono pierde señal y vuelve, reemplaza su conexión anterior sin ocupar otro cupo.
- **Conexiones muertas:** se detectan con un ping cada 20 segundos.
- **Credenciales TURN temporales:** se generan en el servidor y se guardan en caché.

## Tecnologías

Node.js, WebSocket (`ws`), WebRTC, JavaScript, HTML, Leaflet, OpenStreetMap y Render.

## Ejecutar en tu equipo

Requiere Node.js 18 o superior.

```bash
npm install
npm start
npm test
```

Abre http://localhost:8080/w

## Variables de entorno (opcionales)

| Variable | Uso |
| --- | --- |
| `PORT` | Puerto del servidor (8080 por defecto) |
| `CF_TURN_KEY_ID`, `CF_TURN_API_TOKEN` | TURN de Cloudflare |
| `TURN_URLS`, `TURN_USERNAME`, `TURN_CREDENTIAL` | Otro servidor TURN |
| `APP_SHA256` | Huella del certificado de la app Android |

## Autor

Juan José Buitrago · [LinkedIn](https://www.linkedin.com/in/juan-jose-buitrago-bejarano)
