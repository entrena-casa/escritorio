/* Mi escritorio · cliente
 * 1) contraseña → descifra la dirección secreta del PC (conexion.json) y entra
 * 2) cara → el PC te reconoce y te pide un reto al azar (prueba de vida)
 * 3) escritorio → vídeo H.264 por WebCodecs, ratón/teclado, y tu cara cada segundo
 */
"use strict";

const $ = (s) => document.querySelector(s);
const $$ = (s) => [...document.querySelectorAll(s)];
const dormir = (ms) => new Promise((r) => setTimeout(r, ms));

const S = {
  base: null,          // https://xxxx.trycloudflare.com (o el mismo origen)
  stream: null,        // cámara
  ws: null,
  llave: null,
  pantalla: null,      // {monitores, caja, ajustes}
  bloqueada: true,
  tactil: matchMedia("(pointer: coarse)").matches,
  trackpad: false,
  fijada: false,
};

/* ------------------------------------------------------------ fondo vivo */
(function fondo() {
  const c = $("#fondo"), x = c.getContext("2d");
  let w, h, puntos;
  const dpr = Math.min(devicePixelRatio || 1, 2);
  function medir() {
    w = c.width = innerWidth * dpr; h = c.height = innerHeight * dpr;
    const n = Math.round(Math.min(90, (innerWidth * innerHeight) / 16000));
    puntos = Array.from({ length: n }, () => ({
      x: Math.random() * w, y: Math.random() * h,
      vx: (Math.random() - .5) * .25 * dpr, vy: (Math.random() - .5) * .25 * dpr,
    }));
  }
  medir(); addEventListener("resize", medir);
  let t = 0;
  function pinta() {
    if ($("#p-escritorio").classList.contains("activa")) { requestAnimationFrame(pinta); return; }
    t += .003;
    x.clearRect(0, 0, w, h);
    const g1 = x.createRadialGradient(w * (.3 + .1 * Math.sin(t)), h * .3, 0, w * .3, h * .3, w * .6);
    g1.addColorStop(0, "rgba(55,230,255,.10)"); g1.addColorStop(1, "transparent");
    x.fillStyle = g1; x.fillRect(0, 0, w, h);
    const g2 = x.createRadialGradient(w * (.75 + .08 * Math.cos(t * 1.3)), h * .75, 0, w * .75, h * .75, w * .55);
    g2.addColorStop(0, "rgba(167,139,250,.12)"); g2.addColorStop(1, "transparent");
    x.fillStyle = g2; x.fillRect(0, 0, w, h);
    const lim = 150 * dpr;
    for (const p of puntos) {
      p.x += p.vx; p.y += p.vy;
      if (p.x < 0 || p.x > w) p.vx *= -1;
      if (p.y < 0 || p.y > h) p.vy *= -1;
    }
    for (let i = 0; i < puntos.length; i++) {
      const a = puntos[i];
      x.fillStyle = "rgba(160,200,255,.5)";
      x.fillRect(a.x - dpr, a.y - dpr, 2 * dpr, 2 * dpr);
      for (let j = i + 1; j < puntos.length; j++) {
        const b = puntos[j], d = Math.hypot(a.x - b.x, a.y - b.y);
        if (d < lim) {
          x.strokeStyle = `rgba(110,170,255,${(1 - d / lim) * .18})`;
          x.lineWidth = dpr; x.beginPath(); x.moveTo(a.x, a.y); x.lineTo(b.x, b.y); x.stroke();
        }
      }
    }
    requestAnimationFrame(pinta);
  }
  pinta();
})();

function ver(id) {
  $$(".pantalla").forEach((p) => p.classList.toggle("activa", p.id === id));
}

function toast(texto, ms = 2600) {
  const t = $("#toast");
  t.textContent = texto; t.classList.add("ver");
  clearTimeout(toast.t); toast.t = setTimeout(() => t.classList.remove("ver"), ms);
}

/* ------------------------------------------------- ¿dónde está mi PC? */
// La web puede estar en GitHub Pages, en Netlify… o servida por el propio PC.
const enGithub = !/trycloudflare\.com$|^127\.0\.0\.1$|^localhost$/.test(location.hostname);
function b64(s) { return Uint8Array.from(atob(s), (c) => c.charCodeAt(0)); }

async function leerConexion() {
  const gh = location.hostname.endsWith("github.io");
  const usuario = gh ? location.hostname.split(".")[0] : "entrena-casa";
  const repo = gh ? location.pathname.split("/").filter(Boolean)[0] || "escritorio" : "escritorio";
  const t = Date.now();
  const fuentes = [
    // La API de GitHub está al día, pero solo deja 60 consultas por hora (en datos móviles se agota).
    [`https://api.github.com/repos/${usuario}/${repo}/contents/conexion.json?t=${t}`,
      { headers: { Accept: "application/vnd.github.raw+json" }, cache: "no-store" }],
    [`https://raw.githubusercontent.com/${usuario}/${repo}/main/conexion.json?t=${t}`, { cache: "no-store" }],
    [`https://${usuario}.github.io/${repo}/conexion.json?t=${t}`, { cache: "no-store" }],
    [`conexion.json?t=${t}`, { cache: "no-store" }],
  ];
  const sobres = (await Promise.all(fuentes.map(async ([url, op]) => {
    try { const r = await fetch(url, op); return r.ok ? await r.json() : null; } catch (e) { return null; }
  }))).filter((x) => x && x.datos).filter((x, i, l) => l.findIndex((y) => y.datos === x.datos) === i);
  if (!sobres.length) throw new Error("No encuentro la dirección de tu PC");
  return sobres;
}

async function descifrar(sobre, clave) {
  const base = await crypto.subtle.importKey("raw", new TextEncoder().encode(clave), "PBKDF2", false, ["deriveKey"]);
  const llave = await crypto.subtle.deriveKey(
    { name: "PBKDF2", hash: "SHA-256", salt: b64(sobre.sal), iterations: sobre.iter },
    base, { name: "AES-GCM", length: 256 }, false, ["decrypt"]);
  const claro = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv: b64(sobre.iv), additionalData: new TextEncoder().encode("escritorio-remoto-v1") },
    llave, b64(sobre.datos));
  return JSON.parse(new TextDecoder().decode(claro));
}

function estadoPC(clase, texto) {
  $("#estado-pc .punto").className = "punto " + clase;
  $("#estado-texto").textContent = texto;
}

async function hola(base) {
  const r = await fetch(base + "/api/hola", { cache: "no-store" });
  if (!r.ok) throw new Error("sin respuesta");
  const d = await r.json();
  if (d.app !== "escritorio-remoto") throw new Error("no es tu PC");
  return d;
}

if (!enGithub) {
  S.base = location.origin;
  hola(S.base).then((d) => estadoPC(d.listo ? "bien" : "mal", d.listo ? `${d.nombre} · en línea` : "El PC aún no está configurado"))
    .catch(() => estadoPC("mal", "Sin conexión"));
}

/* ------------------------------------------------------- 1 · contraseña */
$("#ver-clave").onclick = () => {
  const i = $("#clave"); i.type = i.type === "password" ? "text" : "password"; i.focus();
};

function errorEntrar(t) {
  const e = $("#error-entrar"); e.textContent = t;
  e.classList.remove("vibra"); void e.offsetWidth; e.classList.add("vibra");
}

$("#form-clave").addEventListener("submit", async (ev) => {
  ev.preventDefault();
  const clave = $("#clave").value;
  const btn = $("#btn-entrar");
  btn.classList.add("espera"); btn.disabled = true; errorEntrar("");
  try {
    // Pedimos la cámara ya: así el permiso no corta el paso siguiente.
    const camara = pedirCamara();
    if (enGithub) {
      estadoPC("busca", "Buscando tu PC…");
      // Cada copia puede estar más o menos al día: probamos de la más nueva a la más vieja.
      const direcciones = async () => {
        const sobres = await leerConexion();
        const datos = [];
        for (const sobre of sobres) { try { datos.push(await descifrar(sobre, clave)); } catch (e) { /* otra contraseña o copia mala */ } }
        if (!datos.length) { await dormir(600); throw new Error("Contraseña incorrecta"); }
        return [...new Set(datos.sort((x, y) => (y.t || 0) - (x.t || 0)).map((d) => d.url))]
          .filter((u) => !/\/\/api\.trycloudflare\.com/.test(u));
      };
      let urls;
      try { urls = await direcciones(); } catch (e) {
        if (e.message === "Contraseña incorrecta") throw e;
        throw new Error("No encuentro tu PC publicado. ¿Está encendido el acceso remoto?");
      }
      S.base = null;
      // Un túnel recién creado tarda en existir, y si el PC se reinició la dirección nueva tarda
      // en llegar a todas las copias: reintentamos ~2,5 min releyéndola cada ~12 s.
      for (let vuelta = 0; vuelta < 36 && !S.base; vuelta++) {
        if (vuelta) {
          estadoPC("busca", vuelta < 6 ? "Despertando tu PC…" : "Esperando la dirección nueva de tu PC…");
          await dormir(4000);
          if (vuelta % 3 === 0) { try { urls = await direcciones(); } catch (e) { /* seguimos con las que hay */ } }
        }
        for (const u of urls) { try { await hola(u); S.base = u; break; } catch (e) { /* siguiente */ } }
      }
      if (!S.base) throw new Error("Tu PC no responde: puede estar apagado o sin internet.");
      estadoPC("bien", "PC encontrado");
    }
    const r = await fetch(S.base + "/api/entrar", {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ clave }),
    });
    const d = await r.json().catch(() => ({}));
    if (!d.ok) {
      if (d.bloqueado) throw new Error(`${d.error || "Bloqueado"}. Espera ${Math.ceil(d.bloqueado / 60)} min.`);
      throw new Error(d.error || "No se pudo entrar");
    }
    $("#clave").value = "";
    await camara;
    await pasoCara(d.pre);
  } catch (e) {
    errorEntrar(e.message);
    if (enGithub && !S.base) estadoPC("", "Acceso privado");
  } finally {
    btn.classList.remove("espera"); btn.disabled = false;
  }
});

async function pedirCamara(nueva) {
  const viva = S.stream && S.stream.active && S.stream.getVideoTracks().some((t) => t.readyState === "live" && !t.muted);
  if (viva && !nueva) return S.stream;
  if (S.stream) S.stream.getTracks().forEach((t) => t.stop());
  if (!navigator.mediaDevices?.getUserMedia) throw new Error("Este navegador no deja usar la cámara");
  try {
    S.stream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: "user", width: { ideal: 640 }, height: { ideal: 480 } }, audio: false,
    });
  } catch (e) {
    throw new Error("Sin cámara no se puede entrar: hace falta para reconocer tu cara.");
  }
  return S.stream;
}

// ¿La foto es negra? (cámara dormida: pasa en iPhone/iPad al cambiar de pantalla)
function esNegra(c) {
  const m = esNegra.c || (esNegra.c = document.createElement("canvas"));
  m.width = 16; m.height = 12;
  const x = m.getContext("2d", { willReadFrequently: true });
  x.drawImage(c, 0, 0, 16, 12);
  const d = x.getImageData(0, 0, 16, 12).data;
  let max = 0;
  for (let i = 0; i < d.length; i += 4) max = Math.max(max, d[i], d[i + 1], d[i + 2]);
  return max < 12;
}

function fotoJPEG(video, ancho, calidad, mirarNegra) {
  const w = ancho, h = Math.round((video.videoHeight / video.videoWidth) * ancho) || Math.round(ancho * .75);
  const c = fotoJPEG.c || (fotoJPEG.c = document.createElement("canvas"));
  c.width = w; c.height = h;
  c.getContext("2d").drawImage(video, 0, 0, w, h);
  if (mirarNegra && esNegra(c)) return Promise.resolve(null);
  return new Promise((r) => c.toBlob((b) => r(b), "image/jpeg", calidad));
}

function wsDe(ruta) {
  return new WebSocket(S.base.replace(/^http/, "ws") + ruta);
}

/* ------------------------------------------------------------ 2 · cara */
const ICONO_RETO = { izquierda: "izq", derecha: "der", acercate: "cerca" };

function pintarCaras(canvas, video, caras, colores) {
  const w = canvas.clientWidth, h = canvas.clientHeight, dpr = devicePixelRatio || 1;
  canvas.width = w * dpr; canvas.height = h * dpr;
  const x = canvas.getContext("2d");
  x.scale(dpr, dpr);
  x.clearRect(0, 0, w, h);
  if (!caras?.length || !video.videoWidth) return;
  // object-fit: cover → misma transformación que el vídeo
  const vw = video.videoWidth, vh = video.videoHeight, k = Math.max(w / vw, h / vh);
  const ox = (w - vw * k) / 2, oy = (h - vh * k) / 2;
  const P = (fx, fy) => [ox + fx * vw * k, oy + fy * vh * k];
  for (const c of caras) {
    const color = Array.isArray(colores) ? colores[caras.indexOf(c)] : colores; // uno por cara o el mismo
    const [x0, y0] = P(c.x, c.y), [x1, y1] = P(c.x + c.w, c.y + c.h);
    const l = Math.min(x1 - x0, y1 - y0) * .22;
    x.strokeStyle = color; x.lineWidth = 2.5; x.shadowColor = color; x.shadowBlur = 12;
    x.beginPath();
    for (const [cx, cy, dx, dy] of [[x0, y0, 1, 1], [x1, y0, -1, 1], [x0, y1, 1, -1], [x1, y1, -1, -1]]) {
      x.moveTo(cx, cy + dy * l); x.lineTo(cx, cy); x.lineTo(cx + dx * l, cy);
    }
    x.stroke();
    x.fillStyle = color;
    for (const [px, py] of c.p) { const [a, b] = P(px, py); x.beginPath(); x.arc(a, b, 2.6, 0, 7); x.fill(); }
    // malla sencilla entre los puntos
    x.globalAlpha = .35; x.lineWidth = 1; x.beginPath();
    const q = c.p.map(([a, b]) => P(a, b));
    for (const [i, j] of [[0, 1], [0, 2], [1, 2], [2, 3], [2, 4], [3, 4], [0, 3], [1, 4]]) { x.moveTo(...q[i]); x.lineTo(...q[j]); }
    x.stroke(); x.globalAlpha = 1;
  }
}

function pasoCara(pre) {
  return new Promise((resolver) => {
    ver("p-cara");
    const video = $("#camara");
    video.srcObject = S.stream;
    const marco = $(".marco"), arco = $("#arco"), flecha = $("#flecha");
    const LONG = 2 * Math.PI * 104;
    marco.classList.remove("ok", "mal");
    arco.style.strokeDashoffset = LONG;
    $("#instruccion").textContent = "Conectando…";
    $("#aviso-cara").innerHTML = "&nbsp;";
    const ws = wsDe("/ws/cara");
    ws.binaryType = "arraybuffer";
    let pasos = [], textos = [], vivo = true, enviando = false;
    const terminar = () => { vivo = false; try { ws.close(); } catch (e) { } };
    $("#cancelar-cara").onclick = () => { terminar(); ver("p-entrar"); resolver(); };

    ws.onopen = () => ws.send(JSON.stringify({ pre }));
    ws.onmessage = async (ev) => {
      const d = JSON.parse(ev.data);
      if (d.t === "reto") {
        pasos = d.pasos; textos = d.textos;
        $("#retos").innerHTML = textos.map((t) => `<li>${t}</li>`).join("");
        bucle();
      } else if (d.t === "cara") {
        const i = Math.min(d.paso, pasos.length - 1);
        $("#instruccion").textContent = d.n === 0 ? "No te veo: ponte delante" : textos[i];
        $("#aviso-cara").textContent = d.aviso || " ";
        flecha.className = "flecha " + (ICONO_RETO[pasos[i]] || "");
        $$("#retos li").forEach((li, k) => { li.className = k < i ? "hecho" : k === i ? "actual" : ""; });
        arco.style.strokeDashoffset = LONG * (1 - (d.progreso || 0));
        pintarCaras($("#capa-cara"), video, d.caras, (d.caras || []).map((c, i) => i === 0 ? "#37e6ff" : "#8a93a6"));
      } else if (d.t === "ok") {
        vivo = false;
        marco.classList.add("ok"); flecha.className = "flecha";
        arco.style.strokeDashoffset = 0;
        $$("#retos li").forEach((li) => (li.className = "hecho"));
        $("#instruccion").textContent = "¡Eres tú! Entrando…";
        if (navigator.vibrate) navigator.vibrate(40);
        await dormir(700);
        ws.close();
        abrirEscritorio(d.token);
        resolver();
      } else if (d.t === "no") {
        vivo = false;
        marco.classList.add("mal"); flecha.className = "flecha";
        $("#instruccion").textContent = "No se ha podido verificar";
        $("#aviso-cara").textContent = d.motivo;
        await dormir(2600);
        ver("p-entrar"); errorEntrar(d.motivo);
        resolver();
      }
    };
    ws.onclose = () => { if (vivo) { vivo = false; ver("p-entrar"); errorEntrar("Se cortó la conexión con tu PC"); resolver(); } };

    async function bucle() {
      while (vivo) {
        if (ws.readyState === 1 && !enviando && video.videoWidth) {
          enviando = true;
          const b = await fotoJPEG(video, 640, .82);
          if (vivo && ws.readyState === 1 && ws.bufferedAmount < 400000) ws.send(await b.arrayBuffer());
          enviando = false;
        }
        await dormir(140);
      }
    }
  });
}

/* ------------------------------------------------------------ 3 · escritorio */
const lienzo = $("#pantalla");
const ctx = lienzo.getContext("2d", { alpha: false, desynchronized: true });
let decoder = null, codecActual = null, esperandoClave = true, ultimoSeq = 0, pintado = 0;
let cuadros = 0, erroresVideo = 0, vigiaVideo = null;

// Plan B: si este navegador no saca imagen del vídeo H.264 (pasa en algunos iPad), imágenes JPEG.
function aJpeg(motivo) {
  if (S.jpeg) return;
  S.jpeg = true;
  console.warn("Vídeo → modo imágenes:", motivo);
  enviar({ t: "cfg", modo: "jpeg", motivo: String(motivo || "") });
  enviar({ t: "ack", n: ultimoSeq });
  toast("Modo imágenes (tu navegador no abre el vídeo)");
}
const medidas = { ping: null, fps: 0, kbps: 0 };

function codecDeSPS(datos) {
  for (let i = 0; i + 4 < datos.length; i++) {
    if (datos[i] === 0 && datos[i + 1] === 0 && datos[i + 2] === 1 && (datos[i + 3] & 0x1f) === 7) {
      const h = (n) => n.toString(16).padStart(2, "0");
      return "avc1." + h(datos[i + 4]) + h(datos[i + 5]) + h(datos[i + 6]);
    }
  }
  return null;
}

function nuevoDecoder(codec) {
  if (decoder) { try { decoder.close(); } catch (e) { } }
  decoder = new VideoDecoder({
    output: (frame) => {
      if (lienzo.width !== frame.displayWidth || lienzo.height !== frame.displayHeight) {
        lienzo.width = frame.displayWidth; lienzo.height = frame.displayHeight; encajar();
      }
      if (!S.bloqueada) ctx.drawImage(frame, 0, 0);
      pintado = Math.max(pintado, frame.timestamp);
      cuadros++; erroresVideo = 0;
      enviar({ t: "ack", n: frame.timestamp });
      frame.close();
    },
    error: (e) => {
      esperandoClave = true; codecActual = null;
      if (++erroresVideo >= 2) aJpeg("error " + (e && e.message)); else enviar({ t: "clave" });
    },
  });
  try {
    decoder.configure({ codec, optimizeForLatency: true, hardwareAcceleration: "no-preference" });
  } catch (e) { aJpeg("configure " + codec); return; }
  VideoDecoder.isConfigSupported?.({ codec }).then((r) => { if (!r.supported) aJpeg("no soporta " + codec); }).catch(() => {});
  codecActual = codec;
}

async function recibirVideo(buf) {
  const v = new DataView(buf);
  const tipo = v.getUint8(0), clave = v.getUint8(1), seq = v.getUint32(2, true);
  const datos = new Uint8Array(buf, 14);
  ultimoSeq = seq;
  if (S.rtcActivo) { enviar({ t: "ack", n: seq }); return; } // ya llega por la conexión directa
  if (tipo === 3) {
    const bmp = await createImageBitmap(new Blob([datos], { type: "image/jpeg" }));
    // Si mientras se descomprimía ya llegó una imagen más nueva, esta sobra.
    if (seq < pintado || ultimoSeq > seq + 1) { bmp.close(); enviar({ t: "ack", n: seq }); return; }
    if (lienzo.width !== bmp.width || lienzo.height !== bmp.height) { lienzo.width = bmp.width; lienzo.height = bmp.height; encajar(); }
    if (!S.bloqueada) ctx.drawImage(bmp, 0, 0);
    pintado = seq;
    bmp.close(); enviar({ t: "ack", n: seq });
    return;
  }
  if (clave) {
    const codec = codecDeSPS(datos);
    if (codec && (codec !== codecActual || decoder?.state !== "configured")) nuevoDecoder(codec);
    esperandoClave = false;
  }
  if (esperandoClave || !decoder || decoder.state !== "configured") { enviar({ t: "ack", n: seq }); return; }
  if (decoder.decodeQueueSize > 6) { esperandoClave = true; enviar({ t: "clave" }); enviar({ t: "ack", n: seq }); return; }
  decoder.decode(new EncodedVideoChunk({ type: clave ? "key" : "delta", timestamp: seq, data: datos }));
}

function encajar() {
  if (!lienzo.width) return;
  const k = Math.min(innerWidth / lienzo.width, innerHeight / lienzo.height);
  lienzo.style.width = Math.floor(lienzo.width * k) + "px";
  lienzo.style.height = Math.floor(lienzo.height * k) + "px";
  if (S.rtcVideo) { S.rtcVideo.style.width = lienzo.style.width; S.rtcVideo.style.height = lienzo.style.height; }
}
addEventListener("resize", encajar);

const POR_CANAL = new Set(["m", "mr", "b", "k", "w", "pad"]);
function enviar(o) {
  // Ratón y teclado por el canal directo (WebRTC) si está abierto: menos retraso que el túnel.
  if (S.dc && S.dc.readyState === "open" && POR_CANAL.has(o.t)) { S.dc.send(JSON.stringify(o)); return; }
  if (S.ws && S.ws.readyState === 1) S.ws.send(JSON.stringify(o));
}

/* WebRTC: el iPad se conecta directo al PC y decodifica el vídeo con su chip (60 fps).
   Si no sale en unos segundos, seguimos con el vídeo por el túnel como siempre. */
function rtcCerrar(avisarPC) {
  if (S.pc) { try { S.pc.close(); } catch (e) { } }
  const estaba = S.rtcActivo;
  S.pc = null; S.dc = null; S.rtcActivo = false;
  if (S.rtcVideo) { S.rtcVideo.srcObject = null; S.rtcVideo.style.visibility = "hidden"; }
  if (estaba && avisarPC) { enviar({ t: "rtc_fuera" }); toast("Conexión directa perdida: sigo por el túnel"); }
}

// Qué camino ha salido: host/srflx = directo, relay = por el relé TURN de Cloudflare.
async function viaRTC(pc) {
  try {
    const st = await pc.getStats(); let par = null; const loc = {};
    st.forEach((r) => {
      if (r.type === "local-candidate") loc[r.id] = r.candidateType;
      if (r.type === "transport" && r.selectedCandidatePairId) par = st.get(r.selectedCandidatePairId);
    });
    if (!par) st.forEach((r) => { if (r.type === "candidate-pair" && r.nominated && r.state === "succeeded") par = r; });
    return (par && loc[par.localCandidateId]) || "?";
  } catch (e) { return "?"; }
}

async function iniciarRTC() {
  if (!window.RTCPeerConnection || S.sinRTC) return;
  rtcCerrar(false);
  const pc = new RTCPeerConnection({ iceServers: S.ice || [{ urls: ["stun:stun.cloudflare.com:3478", "stun:stun.l.google.com:19302"] }] });
  S.pc = pc;
  pc.addTransceiver("video", { direction: "recvonly" });
  pc.addTransceiver("audio", { direction: "recvonly" });
  const dc = pc.createDataChannel("entrada", { ordered: true });
  dc.onopen = () => { if (S.pc === pc) S.dc = dc; };
  let v = S.rtcVideo;
  if (!v) {
    v = S.rtcVideo = document.createElement("video");
    v.muted = true; v.playsInline = true; v.autoplay = true; v.setAttribute("playsinline", "");
    // El vídeo se ve tal cual encima del lienzo (sin copiarlo: menos retraso, y Safari no lo frena por estar oculto).
    v.id = "video-directo";
    v.disablePictureInPicture = true;
    v.style.cssText = "grid-area:1/1;pointer-events:none;object-fit:fill;background:#000;visibility:hidden";
    lienzo.style.gridArea = "1/1";
    $("#lienzo-caja").appendChild(v);
    encajar();
  }
  pc.ontrack = (e) => {
    if (e.track.kind === "audio") {
      // Sonido del PC en su propio <audio>: iOS solo deja sonar tras un toque, así que se reintenta en cada toque.
      let a = S.rtcAudio;
      if (!a) {
        a = S.rtcAudio = document.createElement("audio");
        a.autoplay = true; a.setAttribute("playsinline", "");
        document.body.appendChild(a);
        const sonar = () => { if (a.srcObject && a.paused) a.play().catch(() => {}); };
        ["pointerdown", "touchend", "keydown"].forEach((ev) => document.addEventListener(ev, sonar, { capture: true, passive: true }));
      }
      try { if ("jitterBufferTarget" in e.receiver) e.receiver.jitterBufferTarget = 0; } catch (x) { }
      a.srcObject = new MediaStream([e.track]);
      a.play().catch(() => {});
      return;
    }
    // Sin colchón de reproducción: cada fotograma se pinta en cuanto llega (como la duplicación del iPhone).
    try { if ("jitterBufferTarget" in e.receiver) e.receiver.jitterBufferTarget = 0; } catch (x) { }
    try { e.receiver.playoutDelayHint = 0; } catch (x) { }
    v.srcObject = e.streams && e.streams[0] ? e.streams[0] : new MediaStream([e.track]);
    v.play().catch(() => {});
    const pintar = () => {
      if (S.pc !== pc) return;
      if (v.videoWidth && !S.bloqueada) {
        if (!S.rtcActivo) {
          S.rtcActivo = true;
          viaRTC(pc).then((via) => { enviar({ t: "rtc_ok", via }); toast(via === "relay" ? "Vídeo 60 fps (por Cloudflare)" : "Conexión directa: 60 fps"); });
        }
        if (lienzo.width !== v.videoWidth || lienzo.height !== v.videoHeight) {
          lienzo.width = v.videoWidth; lienzo.height = v.videoHeight; encajar();
        }
        v.style.visibility = "visible"; cuadros++;
      } else if (S.bloqueada) v.style.visibility = "hidden";
      if (v.requestVideoFrameCallback) v.requestVideoFrameCallback(pintar); else requestAnimationFrame(pintar);
    };
    if (v.requestVideoFrameCallback) v.requestVideoFrameCallback(pintar); else requestAnimationFrame(pintar);
  };
  pc.onconnectionstatechange = () => {
    if (S.pc === pc && ["failed", "closed"].includes(pc.connectionState)) rtcCerrar(true);
  };
  try {
    await pc.setLocalDescription(await pc.createOffer());
    await new Promise((ok) => {  // juntamos los candidatos (máx. 2,5 s) y mandamos la oferta entera
      if (pc.iceGatheringState === "complete") return ok();
      const t = setTimeout(ok, 2500);
      pc.addEventListener("icegatheringstatechange", () => { if (pc.iceGatheringState === "complete") { clearTimeout(t); ok(); } });
    });
    if (S.pc !== pc) return;
    enviar({ t: "rtc_oferta", sdp: pc.localDescription.sdp });
    setTimeout(() => { if (S.pc === pc && !S.rtcActivo && !S.bloqueada) rtcCerrar(false); }, 15000);
  } catch (e) { rtcCerrar(false); }
}

// Corte de red o Safari en segundo plano: volvemos solos con la llave de reanudar (2 min).
function reconectar() {
  if (!S.reanudar || S.saliendo) return false;
  S.reintentos = (S.reintentos || 0) + 1;
  if (S.reintentos > 14) { S.reanudar = null; return false; }
  ver("p-escritorio");
  mostrarBloqueo(true, "Se cortó la conexión: reconectando…");
  clearTimeout(S.tReconectar);
  const intentar = async () => {
    if (document.hidden) { S.pendienteReconectar = intentar; return; } // al volver a la pestaña
    S.pendienteReconectar = null;
    try { await pedirCamara(); } catch (e) { /* la guardia lo volverá a intentar */ }
    abrirEscritorio(null, S.reanudar);
  };
  S.tReconectar = setTimeout(intentar, Math.min(8000, 700 * S.reintentos));
  return true;
}

function abrirEscritorio(token, reanudar) {
  ver("p-escritorio");
  S.saliendo = false;
  const mini = $("#mini-camara");
  mini.srcObject = S.stream;
  mini.play().catch(() => {});
  $("#camara").srcObject = null; // una sola salida para la cámara (iPad la deja en negro si no)
  S.bloqueada = true;
  mostrarBloqueo(true, "Comprobando tu cara…");
  esperandoClave = true; codecActual = null;
  S.jpeg = false; cuadros = 0; erroresVideo = 0;
  const ws = wsDe("/ws/sesion");
  ws.binaryType = "arraybuffer";
  S.ws = ws;
  let fin = null;
  ws.onopen = () => {
    ws.send(JSON.stringify(reanudar ? { reanudar } : { token }));
    if (typeof VideoDecoder === "undefined") aJpeg("sin VideoDecoder");
    enviar({ t: "cfg", cliente: [Math.round(screen.width * devicePixelRatio), Math.round(screen.height * devicePixelRatio)] });
    S.cursorPC = undefined;
    if (S.tactil) { S.trackpad = true; $("#o-trackpad").checked = true; cursorPC(true); } else cursorPC(false);
  };
  ws.onmessage = (ev) => {
    if (typeof ev.data !== "string") { recibirVideo(ev.data); return; }
    const d = JSON.parse(ev.data);
    switch (d.t) {
      case "hola":
        S.llave = d.llave; $("#nombre-pc").textContent = d.nombre;
        S.reanudar = d.reanudar || null; S.reintentos = 0;
        if (Array.isArray(d.ice) && d.ice.length) S.ice = d.ice;
        iniciarRTC();
        S.pantalla = d; pintarMonitores(); marcarAjustes();
        break;
      case "rtc_respuesta":
        if (S.pc) S.pc.setRemoteDescription({ type: "answer", sdp: d.sdp }).catch(() => rtcCerrar(false));
        break;
      case "pantalla": S.pantalla = d; pintarMonitores(); marcarAjustes(); break;
      case "guardia":
        if (d.bloqueada !== S.bloqueada || d.bloqueada) mostrarBloqueo(d.bloqueada, d.motivo);
        if ((d.juego || null) !== M.juego) { M.juego = d.juego || null; mandoActualizar(); }
        if (d.estad) { $("#d-fps").textContent = `${d.estad.fps} fps`; $("#d-kbps").textContent = kb(d.estad.kbps); medidas.kbps = d.estad.kbps; }
        break;
      case "vista": {
        const g = $("#guardia");
        g.classList.toggle("mal", !d.ok && d.n !== 1);  // con gente detrás y tú delante: d.ok
        g.classList.toggle("duda", !d.ok && d.n === 1);
        $("#estado-guardia").textContent = d.ok ? (d.n > 1 ? `Eres tú (+${d.n - 1})` : "Eres tú")
          : d.n > 1 ? `${d.n} caras` : d.n === 0 ? "Sin cara" : "¿Quién?";
        // Tu cara en verde; la gente de detrás en gris (no molesta)
        const colores = (d.caras || []).map((c, i) => !d.ok ? "#ff4d6d" : (d.tu ?? 0) === i ? "#34f5a0" : "#8a93a6");
        pintarCaras($("#mini-capa"), $("#mini-camara"), d.caras, colores);
        break;
      }
      case "pong": {
        const ms = Math.round(performance.now() - d.c);
        medidas.ping = medidas.ping == null ? ms : Math.round(medidas.ping * .7 + ms * .3);
        $("#d-ping").textContent = `${medidas.ping} ms`;
        autoAjuste();
        break;
      }
      case "portapapeles":
        navigator.clipboard?.writeText(d.texto).then(() => toast("Copiado a tu portapapeles"), () => {
          $("#pp-texto").value = d.texto; toast("Texto del PC en el cuadro");
        });
        break;
      case "aviso": toast(d.texto); break;
      case "fin": fin = d.motivo; S.reanudar = null; break;
      case "camara": // el PC ve la cámara congelada: la pedimos de nuevo
        pedirCamara(true).then((st) => { const m = $("#mini-camara"); m.srcObject = st; m.play().catch(() => {}); })
          .catch((e) => toast(e.message));
        break;
    }
  };
  ws.onclose = () => {
    S.ws = null; clearInterval(guardia); clearInterval(pinger);
    rtcCerrar(false);
    if (capturado()) document.exitPointerLock?.();
    if (decoder) { try { decoder.close(); } catch (e) { } decoder = null; }
    if (document.fullscreenElement) document.exitFullscreen().catch(() => { });
    ctx.clearRect(0, 0, lienzo.width, lienzo.height);
    if (!fin && reconectar()) return;
    $("#motivo-fin").textContent = fin || "Se perdió la conexión con tu PC";
    ver("p-fin");
  };

  // Tu cara, cada segundo. Sin esto el PC bloquea la pantalla a los 3 s.
  let mandando = false, negras = 0;
  const guardia = setInterval(async () => {
    const v = $("#mini-camara");
    if (mandando || ws.readyState !== 1 || !v.videoWidth) return;
    mandando = true;
    try {
      const b = await fotoJPEG(v, 480, .72, true);
      if (!b) { // cámara en negro: despertarla y, si sigue, pedirla de nuevo
        negras++;
        v.play().catch(() => {});
        if (negras % 3 === 0) {
          try { v.srcObject = await pedirCamara(true); v.play().catch(() => {}); } catch (e) { toast(e.message); }
        }
        return;
      }
      negras = 0;
      const cuerpo = new Uint8Array(await b.arrayBuffer());
      const msg = new Uint8Array(cuerpo.length + 1);
      msg[0] = 71; msg.set(cuerpo, 1); // «G»
      if (ws.readyState === 1) ws.send(msg);
    } finally { mandando = false; }
  }, 1000);
  const pinger = setInterval(() => enviar({ t: "ping", c: performance.now() }), 2000);
  barraVisible(true); setTimeout(() => { if (!S.fijada) barraVisible(false); }, 3500);
}

function kb(k) { return k > 1000 ? (k / 1000).toFixed(1) + " Mb/s" : k + " kb/s"; }

function mostrarBloqueo(si, motivo) {
  S.bloqueada = si;
  if (si && S.rtcVideo) S.rtcVideo.style.visibility = "hidden";
  $("#bloqueo").classList.toggle("activo", si);
  $("#motivo-bloqueo").textContent = motivo || "Comprobando tu cara…";
  if (si) {
    ctx.fillStyle = "#000"; ctx.fillRect(0, 0, lienzo.width, lienzo.height);
    $("#guardia").classList.remove("mini");
  } else if (!S.jpeg) {
    // Desbloqueado: si en 4 s no ha salido ni una imagen del vídeo, plan B.
    const antes = cuadros;
    clearTimeout(vigiaVideo);
    vigiaVideo = setTimeout(() => {
      if (!S.jpeg && !S.rtcActivo && !S.bloqueada && cuadros === antes && S.ws && S.ws.readyState === 1) aJpeg("sin imagen en 4 s");
    }, 4000);
  }
}

/* ajuste automático según la conexión */
let ultimoAuto = 0;
function autoAjuste() {
  if (!$("#o-auto").checked || !S.pantalla || performance.now() - ultimoAuto < 8000) return;
  const a = S.pantalla.ajustes, p = medidas.ping;
  let calidad = a.calidad;
  if (p > 250 && a.calidad !== "baja") calidad = { maxima: "alta", alta: "media", media: "baja" }[a.calidad];
  else if (p < 60 && a.calidad === "media") calidad = "alta";
  if (calidad !== a.calidad) { ultimoAuto = performance.now(); enviar({ t: "cfg", calidad }); toast(`Calidad ${calidad} para tu conexión`); }
}

/* ------------------------------------------------------------ barra */
function barraVisible(si) { $("#barra").classList.toggle("oculta", !si && !S.fijada); if (!si) cerrarMenus(); }
let tBarra;
addEventListener("mousemove", (e) => {
  if (!$("#p-escritorio").classList.contains("activa")) return;
  if (e.clientY < 12) { barraVisible(true); clearTimeout(tBarra); }
});
$("#barra").addEventListener("mouseleave", () => { clearTimeout(tBarra); tBarra = setTimeout(() => { if (!$(".menu.abierto")) barraVisible(false); }, 900); });
$("#barra").addEventListener("mouseenter", () => clearTimeout(tBarra));
$("#tirador").addEventListener("click", () => barraVisible(true));
$("#tirador").addEventListener("touchstart", () => barraVisible(true), { passive: true });
$("#b-fijar").onclick = () => { S.fijada = !S.fijada; $("#b-fijar").classList.toggle("on", S.fijada); };

function cerrarMenus() { $$(".menu.abierto").forEach((m) => m.classList.remove("abierto")); $$("[data-menu]").forEach((b) => b.classList.remove("on")); }
$$("[data-menu]").forEach((b) => b.addEventListener("click", (e) => {
  e.stopPropagation();
  const m = $("#" + b.dataset.menu), abierto = m.classList.contains("abierto");
  cerrarMenus();
  if (!abierto) { m.classList.add("abierto"); b.classList.add("on"); }
}));
$$(".menu").forEach((m) => m.addEventListener("pointerdown", (e) => e.stopPropagation()));
lienzo.addEventListener("pointerdown", cerrarMenus);

function pintarMonitores() {
  const p = S.pantalla; if (!p) return;
  const sel = p.ajustes.salida;
  const icono = '<svg viewBox="0 0 24 24"><rect x="2" y="4" width="20" height="13" rx="2"/><path d="M8 21h8M12 17v4"/></svg>';
  let html = p.monitores.map((m) => `<button class="monitor ${sel === m.nombre ? "on" : ""}" data-salida="${m.nombre}">${icono}<span>${m.nombre}<small>${m.w}×${m.h} · ${m.modelo.replace(/</g, "")}</small></span></button>`).join("");
  if (p.monitores.length > 1) html += `<button class="monitor ${sel == null ? "on" : ""}" data-salida="">${icono}<span>Todas las pantallas<small>${p.caja[2]}×${p.caja[3]}</small></span></button>`;
  $("#lista-monitores").innerHTML = html;
  $$("#lista-monitores [data-salida]").forEach((b) => b.onclick = () => enviar({ t: "cfg", salida: b.dataset.salida || null }));
  $("#o-cursor").checked = !!p.ajustes.cursor;
}
function marcarAjustes() {
  const a = S.pantalla?.ajustes; if (!a) return;
  $$(".segmentos[data-ajuste]").forEach((s) => s.querySelectorAll("button").forEach((b) => b.classList.toggle("on", String(a[s.dataset.ajuste]) === b.dataset.v)));
}
$$(".segmentos[data-ajuste] button").forEach((b) => b.addEventListener("click", () => {
  const k = b.parentElement.dataset.ajuste, v = k === "calidad" ? b.dataset.v : Number(b.dataset.v);
  if (k === "calidad") $("#o-auto").checked = false;
  enviar({ t: "cfg", [k]: v });
}));
$("#o-cursor").onchange = (e) => { S.cursorPC = undefined; cursorPC(e.target.checked); };
$("#o-trackpad").onchange = (e) => { S.trackpad = e.target.checked; if (S.trackpad) enviar({ t: "cfg", cursor: true }); };
$$("[data-combo]").forEach((b) => b.addEventListener("click", () => { enviar({ t: "combo", cs: b.dataset.combo.split(",").map(Number) }); toast(b.textContent + " enviado"); }));

$("#pp-mandar").onclick = () => enviar({ t: "pp_poner", texto: $("#pp-texto").value });
$("#pp-traer").onclick = () => enviar({ t: "pp_traer" });
$("#pp-escribir").onclick = () => { enviar({ t: "txt", s: $("#pp-texto").value }); toast("Escribiendo en el PC…"); };

$("#b-completa").onclick = async () => {
  if (document.fullscreenElement) { await document.exitFullscreen(); return; }
  await document.documentElement.requestFullscreen({ navigationUI: "hide" }).catch(() => { });
  try { await navigator.keyboard?.lock(); } catch (e) { }
};
document.addEventListener("fullscreenchange", () => { $("#b-completa").classList.toggle("on", !!document.fullscreenElement); setTimeout(encajar, 50); });
$("#b-salir").onclick = () => { S.saliendo = true; S.reanudar = null; if (S.ws) { enviar({ t: "soltar" }); S.ws.close(); } };
$("#otra-vez").onclick = () => { ver("p-entrar"); setTimeout(() => $("#clave").focus(), 100); };

/* guardián: se puede encoger con un toque */
$("#guardia").addEventListener("click", () => $("#guardia").classList.toggle("mini"));

/* ------------------------------------------------------------ ratón */
function coords(e) {
  const r = lienzo.getBoundingClientRect();
  return { x: (e.clientX - r.left) / r.width, y: (e.clientY - r.top) / r.height };
}
let pendienteMover = null;
function moverPronto(c) {
  if (!pendienteMover) requestAnimationFrame(() => { enviar({ t: "m", ...pendienteMover }); pendienteMover = null; });
  pendienteMover = c;
}

const toques = new Map();
let gesto = null;
lienzo.addEventListener("contextmenu", (e) => e.preventDefault());
/* Ratón o trackpad (también en iPad): capturamos el puntero para que la flecha del
   dispositivo desaparezca y solo se vea la del PC; los movimientos van en relativo. */
const capturado = () => document.pointerLockElement === lienzo;
let relativo = null;
function moverRelativo(e) {
  const k = lienzo.width / (lienzo.getBoundingClientRect().width || lienzo.width);
  if (!relativo) {
    relativo = { x: 0, y: 0 };
    requestAnimationFrame(() => {
      const dx = Math.round(relativo.x), dy = Math.round(relativo.y);
      relativo = null;
      if (dx || dy) enviar({ t: "mr", dx, dy });
    });
  }
  relativo.x += (e.movementX || 0) * k; relativo.y += (e.movementY || 0) * k;
}
function capturarPuntero() {
  if (capturado() || !lienzo.requestPointerLock || S.bloqueada) return;
  try {
    const p = lienzo.requestPointerLock({ unadjustedMovement: false });
    if (p && p.catch) p.catch(() => {});
  } catch (e) { /* sin captura: seguimos en absoluto */ }
}
document.addEventListener("pointerlockchange", () => {
  if (capturado()) { cursorPC(true); toast("Pulsa Esc para soltar el ratón"); } else if (S.cursorPC) cursorPC(false);
});

/* Una sola flecha: con ratón/trackpad (p. ej. el del teclado del iPad) se ve la del iPad,
   que va sin retraso, y el PC no dibuja la suya; con el dedo como trackpad, al revés. */
function cursorPC(si) {
  // siempre exactamente una flecha: si el PC dibuja la suya, se esconde la del iPad, y al revés
  $("#pantalla").classList.toggle("sin-cursor", !!si);
  $("#o-cursor").checked = !!si;
  if (S.cursorPC === si) return;
  S.cursorPC = si;
  enviar({ t: "cfg", cursor: si });
}

/* Triple toque con un dedo = cerrar la app que hay debajo del ratón del PC. */
const inicioToque = new Map();
let toquesRapidos = [];
function triple(e) {
  const ini = inicioToque.get(e.pointerId); inicioToque.delete(e.pointerId);
  if (!ini || inicioToque.size) return false;
  const corto = performance.now() - ini.t < 300 && Math.hypot(e.clientX - ini.x, e.clientY - ini.y) < 25;
  if (!corto) { toquesRapidos = []; return false; }
  const ahora = performance.now();
  toquesRapidos = toquesRapidos.filter((t) => ahora - t.t < 750 && Math.hypot(e.clientX - t.x, e.clientY - t.y) < 60);
  toquesRapidos.push({ t: ahora, x: e.clientX, y: e.clientY });
  if (toquesRapidos.length < 3) return false;
  toquesRapidos = [];
  enviar({ t: "soltar" }); enviar({ t: "cerrar_app" });
  return true;
}

lienzo.addEventListener("pointerdown", (e) => {
  lienzo.focus({ preventScroll: true });
  if (e.pointerType === "touch") inicioToque.set(e.pointerId, { t: performance.now(), x: e.clientX, y: e.clientY });
  if (e.pointerType === "touch" && S.trackpad) { cursorPC(true); toqueInicio(e); return; }
  if (e.pointerType === "mouse" && !capturado()) cursorPC(false);
  if (capturado()) { enviar({ t: "b", b: e.button, d: 1 }); e.preventDefault(); return; }
  if (e.pointerType === "mouse" || e.pointerType === "pen") capturarPuntero();
  lienzo.setPointerCapture(e.pointerId);
  enviar({ t: "b", b: e.button, d: 1, ...coords(e) });
  e.preventDefault();
});
lienzo.addEventListener("pointermove", (e) => {
  if (e.pointerType === "touch" && S.trackpad) { toqueMover(e); return; }
  if (capturado()) { moverRelativo(e); return; }
  if (e.pointerType === "mouse") cursorPC(false);
  const lista = e.getCoalescedEvents ? e.getCoalescedEvents() : [e];
  moverPronto(coords(lista[lista.length - 1] || e));
});
lienzo.addEventListener("pointerup", (e) => {
  if (e.pointerType === "touch" && triple(e)) { toques.delete(e.pointerId); gesto = null; return; }
  if (e.pointerType === "touch" && S.trackpad) { toqueFin(e); return; }
  if (capturado()) { enviar({ t: "b", b: e.button, d: 0 }); return; }
  enviar({ t: "b", b: e.button, d: 0, ...coords(e) });
});
lienzo.addEventListener("pointercancel", (e) => { toques.delete(e.pointerId); inicioToque.delete(e.pointerId); enviar({ t: "soltar" }); });

let restoRueda = { x: 0, y: 0 };
lienzo.addEventListener("wheel", (e) => {
  e.preventDefault();
  const k = e.deltaMode === 1 ? 40 : e.deltaMode === 2 ? 800 : 1;
  restoRueda.y += -e.deltaY * k * 1.2; restoRueda.x += e.deltaX * k * 1.2;
  if (!restoRueda.pend) {
    restoRueda.pend = true;
    requestAnimationFrame(() => {
      enviar({ t: "w", dy: Math.round(restoRueda.y), dx: Math.round(restoRueda.x) });
      restoRueda = { x: 0, y: 0 };
    });
  }
}, { passive: false });

/* táctil: modo trackpad (un dedo mueve, toque = clic, dos dedos = rueda / clic derecho) */
function toqueInicio(e) {
  toques.set(e.pointerId, { x: e.clientX, y: e.clientY, x0: e.clientX, y0: e.clientY, t: performance.now() });
  if (toques.size === 1) gesto = { tipo: "uno", t: performance.now(), movido: 0, arrastre: gesto?.ultimoToque && performance.now() - gesto.ultimoToque < 280 };
  else gesto = { tipo: "dos", t: performance.now(), movido: 0 };
  if (gesto.arrastre) enviar({ t: "b", b: 0, d: 1 });
}
function toqueMover(e) {
  const p = toques.get(e.pointerId); if (!p) return;
  const dx = e.clientX - p.x, dy = e.clientY - p.y;
  p.x = e.clientX; p.y = e.clientY;
  gesto.movido += Math.abs(dx) + Math.abs(dy);
  const vel = Math.hypot(dx, dy), acel = 1.4 + Math.min(vel / 12, 2.2);
  if (gesto.tipo === "uno") enviar({ t: "mr", dx: Math.round(dx * acel), dy: Math.round(dy * acel) });
  else if (gesto.tipo === "dos" && e.pointerId === [...toques.keys()][0]) enviar({ t: "w", dy: Math.round(dy * 4), dx: Math.round(-dx * 4) });
}
function toqueFin(e) {
  toques.delete(e.pointerId);
  if (!gesto) return;
  const corto = performance.now() - gesto.t < 250 && gesto.movido < 12;
  if (gesto.arrastre) { enviar({ t: "b", b: 0, d: 0 }); gesto = null; return; }
  if (toques.size === 0) {
    if (corto && gesto.tipo === "uno") { enviar({ t: "b", b: 0, d: 1 }); enviar({ t: "b", b: 0, d: 0 }); gesto = { ultimoToque: performance.now() }; return; }
    if (corto && gesto.tipo === "dos") { enviar({ t: "b", b: 2, d: 1 }); enviar({ t: "b", b: 2, d: 0 }); }
    gesto = null;
  }
}

/* ------------------------------------------------------------ teclado */
const CODIGOS = {
  Escape: 1, Digit1: 2, Digit2: 3, Digit3: 4, Digit4: 5, Digit5: 6, Digit6: 7, Digit7: 8, Digit8: 9, Digit9: 10, Digit0: 11,
  Minus: 12, Equal: 13, Backspace: 14, Tab: 15, KeyQ: 16, KeyW: 17, KeyE: 18, KeyR: 19, KeyT: 20, KeyY: 21, KeyU: 22,
  KeyI: 23, KeyO: 24, KeyP: 25, BracketLeft: 26, BracketRight: 27, Enter: 28, ControlLeft: 29, KeyA: 30, KeyS: 31,
  KeyD: 32, KeyF: 33, KeyG: 34, KeyH: 35, KeyJ: 36, KeyK: 37, KeyL: 38, Semicolon: 39, Quote: 40, Backquote: 41,
  ShiftLeft: 42, Backslash: 43, KeyZ: 44, KeyX: 45, KeyC: 46, KeyV: 47, KeyB: 48, KeyN: 49, KeyM: 50, Comma: 51,
  Period: 52, Slash: 53, ShiftRight: 54, NumpadMultiply: 55, AltLeft: 56, Space: 57, CapsLock: 58, F1: 59, F2: 60,
  F3: 61, F4: 62, F5: 63, F6: 64, F7: 65, F8: 66, F9: 67, F10: 68, NumLock: 69, ScrollLock: 70, Numpad7: 71, Numpad8: 72,
  Numpad9: 73, NumpadSubtract: 74, Numpad4: 75, Numpad5: 76, Numpad6: 77, NumpadAdd: 78, Numpad1: 79, Numpad2: 80,
  Numpad3: 81, Numpad0: 82, NumpadDecimal: 83, IntlBackslash: 86, F11: 87, F12: 88, NumpadEnter: 96, ControlRight: 97,
  NumpadDivide: 98, PrintScreen: 99, AltRight: 100, Home: 102, ArrowUp: 103, PageUp: 104, ArrowLeft: 105,
  ArrowRight: 106, End: 107, ArrowDown: 108, PageDown: 109, Insert: 110, Delete: 111, AudioVolumeMute: 113,
  AudioVolumeDown: 114, AudioVolumeUp: 115, Pause: 119, MetaLeft: 125, MetaRight: 126, ContextMenu: 127,
  OSLeft: 125, OSRight: 126,
};
const pulsadas = new Set();
function escritorioActivo(e) {
  if (!$("#p-escritorio").classList.contains("activa") || !S.ws) return false;
  const t = e.target;
  if (t && (t.id === "pp-texto" || t.id === "teclado-movil")) return false;
  return true;
}
addEventListener("keydown", (e) => {
  if (!escritorioActivo(e)) return;
  const c = CODIGOS[e.code];
  if (c) {
    e.preventDefault(); pulsadas.add(c); enviar({ t: "k", c, d: 1 });
  } else if (e.key && e.key.length === 1 && !e.ctrlKey && !e.metaKey) {
    e.preventDefault(); enviar({ t: "txt", s: e.key });
  }
}, true);
addEventListener("keyup", (e) => {
  if (!escritorioActivo(e)) return;
  const c = CODIGOS[e.code];
  if (c) { e.preventDefault(); pulsadas.delete(c); enviar({ t: "k", c, d: 0 }); }
}, true);
addEventListener("blur", () => { if (pulsadas.size) { pulsadas.clear(); enviar({ t: "soltar" }); } });
document.addEventListener("visibilitychange", () => {
  if (document.hidden) { pulsadas.clear(); enviar({ t: "soltar" }); return; }
  if (S.pendienteReconectar) { S.pendienteReconectar(); return; }
  // De vuelta del segundo plano: en iPad la cámara puede quedarse congelada o muda.
  if (S.ws && S.stream && !S.stream.getVideoTracks().some((t) => t.readyState === "live" && !t.muted)) {
    pedirCamara(true).then((st) => { const m = $("#mini-camara"); m.srcObject = st; m.play().catch(() => {}); }).catch(() => {});
  }
});

/* teclado del móvil */
const tm = $("#teclado-movil");
$("#b-teclado").onclick = () => { tm.value = ""; tm.focus(); };
tm.addEventListener("beforeinput", (e) => {
  e.preventDefault();
  if (e.inputType === "insertText" && e.data) enviar({ t: "txt", s: e.data });
  else if (e.inputType === "insertLineBreak" || e.inputType === "insertParagraph") enviar({ t: "combo", cs: [28] });
  else if (e.inputType === "deleteContentBackward") enviar({ t: "combo", cs: [14] });
});
tm.addEventListener("keydown", (e) => {
  const c = CODIGOS[e.code];
  if (c && (e.key === "Enter" || e.key === "Backspace" || e.key.startsWith("Arrow") || e.key === "Tab" || e.key === "Escape")) {
    e.preventDefault(); enviar({ t: "combo", cs: [c] });
  }
});

/* ------------------------------------------------------------ archivos */
let rutaActual = "";
const ICO_DIR = '<svg viewBox="0 0 24 24"><path d="M3 6a2 2 0 012-2h5l2 2h7a2 2 0 012 2v10a2 2 0 01-2 2H5a2 2 0 01-2-2z"/></svg>';
const ICO_ARCH = '<svg viewBox="0 0 24 24"><path d="M14 3H6a2 2 0 00-2 2v14a2 2 0 002 2h12a2 2 0 002-2V9z"/><path d="M14 3v6h6"/></svg>';
function tam(b) { return b < 1024 ? b + " B" : b < 1048576 ? (b / 1024).toFixed(0) + " KB" : b < 1073741824 ? (b / 1048576).toFixed(1) + " MB" : (b / 1073741824).toFixed(2) + " GB"; }
function escapar(s) { return s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]); }

async function api(ruta, op = {}) {
  const r = await fetch(S.base + ruta, { ...op, headers: { ...(op.headers || {}), Authorization: "Bearer " + S.llave } });
  if (!r.ok) throw new Error(r.status === 403 ? "Pantalla bloqueada o sin sesión" : "Error " + r.status);
  return r;
}

async function abrirCarpeta(ruta) {
  try {
    const d = await (await api("/api/archivos?ruta=" + encodeURIComponent(ruta))).json();
    rutaActual = d.ruta;
    const partes = d.ruta ? d.ruta.split("/") : [];
    $("#miga").innerHTML = `<button data-r="">Inicio</button>` + partes.map((p, i) => `/<button data-r="${escapar(partes.slice(0, i + 1).join("/"))}">${escapar(p)}</button>`).join("");
    $$("#miga button").forEach((b) => b.onclick = () => abrirCarpeta(b.dataset.r));
    $("#lista-archivos").innerHTML = d.lista.map((f) => `<li class="${f.d ? "dir" : ""}" data-n="${escapar(f.n)}" data-d="${f.d ? 1 : 0}">${f.d ? ICO_DIR : ICO_ARCH}<span>${escapar(f.n)}</span><small>${f.d ? "" : tam(f.b)}</small></li>`).join("")
      || '<li><span style="color:var(--suave)">Carpeta vacía</span></li>';
    $$("#lista-archivos li[data-n]").forEach((li) => li.onclick = () => {
      const r = (rutaActual ? rutaActual + "/" : "") + li.dataset.n;
      li.dataset.d === "1" ? abrirCarpeta(r) : bajar(r, li.dataset.n);
    });
  } catch (e) { toast(e.message); }
}
async function bajar(ruta, nombre) {
  toast("Descargando " + nombre + "…", 4000);
  try {
    const blob = await (await api("/api/descargar?ruta=" + encodeURIComponent(ruta))).blob();
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob); a.download = nombre; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 20000);
  } catch (e) { toast(e.message); }
}
function subirArchivos(lista) {
  const cola = [...lista];
  const barra = $("#barra-subida");
  const siguiente = () => {
    const f = cola.shift();
    if (!f) { barra.classList.remove("activa"); toast("Subido a Descargas/Escritorio remoto"); if ($("#archivos").classList.contains("abierto")) abrirCarpeta(rutaActual); return; }
    barra.classList.add("activa");
    const x = new XMLHttpRequest();
    x.open("POST", S.base + "/api/subir");
    x.setRequestHeader("Authorization", "Bearer " + S.llave);
    x.setRequestHeader("X-Nombre", encodeURIComponent(f.name));
    x.upload.onprogress = (e) => {
      const p = e.lengthComputable ? e.loaded / e.total : 0;
      barra.querySelector("i").style.width = p * 100 + "%";
      barra.querySelector("span").textContent = `${f.name} · ${Math.round(p * 100)} %`;
    };
    x.onload = () => { if (x.status !== 200) toast("No se pudo subir " + f.name); siguiente(); };
    x.onerror = () => { toast("Falló la subida de " + f.name); siguiente(); };
    x.send(f);
  };
  siguiente();
}
$("#b-archivos").onclick = () => { $("#archivos").classList.add("abierto"); abrirCarpeta(rutaActual); };
$("#cerrar-archivos").onclick = () => $("#archivos").classList.remove("abierto");
$("#subir-archivo").onchange = (e) => { subirArchivos(e.target.files); e.target.value = ""; };
let arrastres = 0;
addEventListener("dragenter", (e) => { if (S.ws && e.dataTransfer?.types.includes("Files")) { arrastres++; $("#soltar").classList.add("activo"); } });
addEventListener("dragleave", () => { if (--arrastres <= 0) { arrastres = 0; $("#soltar").classList.remove("activo"); } });
addEventListener("dragover", (e) => { if (S.ws) e.preventDefault(); });
addEventListener("drop", (e) => {
  e.preventDefault(); arrastres = 0; $("#soltar").classList.remove("activo");
  if (S.ws && e.dataTransfer.files.length) subirArchivos(e.dataTransfer.files);
});

/* aviso si se cierra la pestaña con la sesión abierta */
addEventListener("beforeunload", () => { if (S.ws) enviar({ t: "soltar" }); });

/* ------------------------------------------------------------ mando táctil
   Un mando de Xbox virtual en el PC (uinput): palo izquierdo flotante, cámara arrastrando
   a la derecha, y botones colocados para cada juego. Sale solo cuando el PC tiene
   Red Dead o Rocket League abiertos (modo «auto») y se quita al cerrarlos. */
const MANDO_BT = { A: 0, B: 1, X: 2, Y: 3, LB: 4, RB: 5, Back: 6, Start: 7, L3: 8, R3: 9, "↑": 10, "↓": 11, "←": 12, "→": 13 };
// [botón, x %, y %, nombre, clase]
const MANDO_PERFILES = {
  rdr2: [["A", 84, 72, "Correr"], ["B", 92, 58, "Agachar"], ["X", 76, 58, "Saltar"], ["Y", 84, 44, "Montar"],
    ["RT", 92, 28, "Disparar", "ancho"], ["LT", 78, 28, "Apuntar", "ancho"], ["RB", 92, 14, "", "ancho"], ["LB", 78, 14, "Armas", "ancho"],
    ["R3", 68, 80, "Dead Eye", "peq"], ["L3", 6, 40, "", "peq"], ["Back", 43, 90, "Mapa", "peq"], ["Start", 57, 90, "Menú", "peq"],
    ["↑", 20, 30, "", "peq"], ["←", 14, 40, "", "peq"], ["→", 26, 40, "", "peq"], ["↓", 20, 50, "", "peq"]],
  rl: [["A", 84, 72, "Saltar"], ["B", 92, 58, "Turbo"], ["X", 76, 58, "Derrape"], ["Y", 84, 44, "Cám. balón"],
    ["RT", 92, 28, "Acelerar", "ancho"], ["LT", 78, 28, "Frenar", "ancho"], ["RB", 92, 14, "", "ancho"], ["LB", 78, 14, "", "ancho"],
    ["L3", 6, 40, "", "peq"], ["R3", 68, 80, "", "peq"], ["Back", 43, 90, "Marcador", "peq"], ["Start", 57, 90, "Menú", "peq"],
    ["↑", 20, 30, "", "peq"], ["←", 14, 40, "", "peq"], ["→", 26, 40, "", "peq"], ["↓", 20, 50, "", "peq"]],
};
const M = {
  cfg: Object.assign({ modo: "auto", perfil: "auto", sens: "1", modoJuego: true }, JSON.parse(localStorage.getItem("mando") || "{}")),
  juego: null, visible: false, perfil: null,
  bt: 0, ax: [0, 0, 0, 0, 0, 0], camAcc: [0, 0], camDedo: null, paloDedo: null, paloCentro: null,
  enviado: "", tEnvio: 0,
};
const mandoEl = $("#mando"), paloEl = $(".palo"), paloPunta = $(".palo i");

function mandoGuardar() { localStorage.setItem("mando", JSON.stringify(M.cfg)); }

function mandoPintar(perfil) {
  M.perfil = perfil;
  mandoEl.querySelectorAll(".mb").forEach((b) => b.remove());
  for (const [id, x, y, nombre, clase] of MANDO_PERFILES[perfil]) {
    const b = document.createElement("div");
    b.className = `mb ${id} ${clase || ""}`;
    b.style.left = x + "%"; b.style.top = y + "%";
    b.innerHTML = `${id}${nombre ? `<small>${nombre}</small>` : ""}`;
    const pon = (v) => {
      b.classList.toggle("pulsado", v);
      if (id === "LT" || id === "RT") M.ax[id === "LT" ? 4 : 5] = v ? 1000 : 0;
      else M.bt = v ? M.bt | (1 << MANDO_BT[id]) : M.bt & ~(1 << MANDO_BT[id]);
      if (v && navigator.vibrate) navigator.vibrate(8);
      mandoEnviar(true);
    };
    b.addEventListener("pointerdown", (e) => { e.preventDefault(); e.stopPropagation(); b.setPointerCapture(e.pointerId); pon(true); });
    for (const ev of ["pointerup", "pointercancel", "lostpointercapture"]) b.addEventListener(ev, (e) => { e.stopPropagation(); if (b.classList.contains("pulsado")) pon(false); });
    mandoEl.appendChild(b);
  }
}

function mandoEnviar(ya) {
  const s = M.bt + "," + M.ax.join(",");
  const ahora = performance.now();
  if (!ya && s === M.enviado && ahora - M.tEnvio < 250) return;
  M.enviado = s; M.tEnvio = ahora;
  enviar({ t: "pad", bt: M.bt, ax: M.ax });
}

function mandoSoltar() {
  M.bt = 0; M.ax = [0, 0, 0, 0, 0, 0]; M.camDedo = M.paloDedo = null; M.camAcc = [0, 0];
  paloEl.classList.remove("activo"); paloEl.style.left = ""; paloEl.style.top = ""; paloPunta.style.transform = "";
  mandoEl.querySelectorAll(".pulsado").forEach((b) => b.classList.remove("pulsado"));
  enviar({ t: "pad", bt: 0, ax: M.ax });
}

// Palo izquierdo: aparece donde pones el dedo.
const zIzq = $(".zona-izq"), zDer = $(".zona-der");
zIzq.addEventListener("pointerdown", (e) => {
  e.preventDefault(); if (M.paloDedo !== null) return;
  zIzq.setPointerCapture(e.pointerId); M.paloDedo = e.pointerId; M.paloCentro = [e.clientX, e.clientY];
  paloEl.style.left = e.clientX + "px"; paloEl.style.top = e.clientY + "px"; paloEl.classList.add("activo");
});
zIzq.addEventListener("pointermove", (e) => {
  if (e.pointerId !== M.paloDedo) return;
  let dx = e.clientX - M.paloCentro[0], dy = e.clientY - M.paloCentro[1];
  const r = 56, d = Math.hypot(dx, dy);
  if (d > r) { dx *= r / d; dy *= r / d; }
  paloPunta.style.transform = `translate(${dx}px,${dy}px)`;
  M.ax[0] = Math.round(dx / r * 1000); M.ax[1] = Math.round(dy / r * 1000);
  mandoEnviar();
});
const paloFin = (e) => {
  if (e.pointerId !== M.paloDedo) return;
  M.paloDedo = null; M.ax[0] = M.ax[1] = 0; paloPunta.style.transform = "";
  paloEl.classList.remove("activo"); paloEl.style.left = ""; paloEl.style.top = "";
  mandoEnviar(true);
};
zIzq.addEventListener("pointerup", paloFin); zIzq.addEventListener("pointercancel", paloFin);

// Cámara: arrastrar en la mitad derecha = palo derecho según la velocidad del dedo.
zDer.addEventListener("pointerdown", (e) => { e.preventDefault(); if (M.camDedo !== null) return; zDer.setPointerCapture(e.pointerId); M.camDedo = e.pointerId; M.camUlt = [e.clientX, e.clientY]; });
zDer.addEventListener("pointermove", (e) => {
  if (e.pointerId !== M.camDedo) return;
  M.camAcc[0] += e.clientX - M.camUlt[0]; M.camAcc[1] += e.clientY - M.camUlt[1]; M.camUlt = [e.clientX, e.clientY];
});
const camFin = (e) => { if (e.pointerId === M.camDedo) { M.camDedo = null; M.camAcc = [0, 0]; } };
zDer.addEventListener("pointerup", camFin); zDer.addEventListener("pointercancel", camFin);

(function mandoBucle() {
  if (M.visible) {
    // px recorridos en este fotograma → inclinación del palo derecho (suavizado).
    const k = 70 * Number(M.cfg.sens);
    for (let i = 0; i < 2; i++) {
      const obj = Math.max(-1000, Math.min(1000, Math.round(M.camAcc[i] * k)));
      M.ax[2 + i] = M.camDedo === null ? 0 : Math.round(M.ax[2 + i] * 0.35 + obj * 0.65);
      if (Math.abs(M.ax[2 + i]) < 25) M.ax[2 + i] = 0;
      M.camAcc[i] = 0;
    }
    mandoEnviar();
  }
  requestAnimationFrame(mandoBucle);
})();

function mandoActualizar() {
  const c = M.cfg;
  const perfil = c.perfil !== "auto" ? c.perfil : (M.juego || M.perfil || "rdr2");
  const ver = c.modo === "si" || (c.modo === "auto" && !!M.juego);
  if (perfil !== M.perfil) mandoPintar(perfil);
  if (ver !== M.visible) {
    M.visible = ver; mandoEl.hidden = !ver;
    if (!ver) mandoSoltar();
    if (c.modoJuego && S.ws) {
      // Jugando: 60 fps y resolución algo menor = menos retraso. Al salir, vuelve a lo automático.
      if (ver) enviar({ t: "cfg", fps: 60, escala: 0.75 });
      else enviar({ t: "cfg", fps: 60, cliente: [Math.round(screen.width * devicePixelRatio), Math.round(screen.height * devicePixelRatio)] });
    }
    $("#b-mando").classList.toggle("activo", ver);
    if (ver) toast(M.juego === "rl" ? "Mando de Rocket League listo" : M.juego === "rdr2" ? "Mando de Red Dead listo" : "Mando táctil puesto");
  }
  $$("[data-mando]").forEach((g) => g.querySelectorAll("button").forEach((b) => b.classList.toggle("on", String(c[g.dataset.mando]) === b.dataset.v)));
  $("#o-modojuego").checked = c.modoJuego;
}
$$("[data-mando]").forEach((g) => g.addEventListener("click", (e) => {
  const b = e.target.closest("button"); if (!b) return;
  M.cfg[g.dataset.mando] = b.dataset.v; mandoGuardar(); mandoActualizar();
}));
$("#o-modojuego").onchange = (e) => { M.cfg.modoJuego = e.target.checked; mandoGuardar(); };
mandoEl.addEventListener("pointerdown", cerrarMenus);
addEventListener("blur", () => { if (M.visible) mandoSoltar(); });
mandoActualizar();
