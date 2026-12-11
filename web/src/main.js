import * as THREE from "three";
import "./style.css";
import { createFighter } from "./visuals/fighter.js";
import { createStage } from "./visuals/stage.js";
import { availableWallets, connectWallet, networkName } from "./wallet.js";

const $ = (selector) => document.querySelector(selector);
const viewport = $("#viewport");
const status = $("#connection");
const startScreen = $("#start-screen");
const arenaScreen = $("#arena-screen");
const searchButton = $("#search-button");
const cancelButton = $("#cancel-button");
const queuePanel = $("#queue-panel");
const lobbyMessage = $("#lobby-message");
const returnButton = $("#return-button");
const walletButton = $("#wallet-button");
const walletStatus = $("#wallet-status");
const walletDialog = $("#wallet-dialog");
const walletList = $("#wallet-list");
const walletDialogMessage = $("#wallet-dialog-message");
const round = $("#round");
const stats = [0, 1].map((id) => ({
  stocks: $(`#stocks-${id}`),
  damage: $(`#stats-${id}`),
  meter: $(`#damage-${id}`),
}));
const stage = createStage(viewport);
const fighters = [
  createFighter(stage.scene, { base: "#25b7d2", accent: "#59efff", skin: "#f0bd8f", variant: "sky" }),
  createFighter(stage.scene, { base: "#d96e42", accent: "#ffbf67", skin: "#d8976e", variant: "ember" }),
];

let playerId = null;
let match = null;
let socket = null;
let seeking = false;
let matchActive = false;
let connectedWallet = null;
let resumeToken = null;
let reconnectDeadline = 0;
let reconnectTimer = null;
const intentionalClosures = new WeakSet();
const keys = new Set();
const controls = new Set(["ArrowLeft", "ArrowRight", "ArrowDown", "Space", "KeyA", "KeyD", "KeyS", "KeyW", "ShiftLeft", "ShiftRight", "KeyJ", "KeyK"]);

function openWalletDialog() {
  const wallets = availableWallets();
  walletList.replaceChildren();
  walletDialogMessage.textContent = wallets.length ? "" : "No se detectaron wallets CIP-30. Instalá una compatible y volvé a intentar.";
  wallets.forEach((wallet) => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "wallet-option";
    const icon = document.createElement("span");
    icon.className = "wallet-option-icon";
    icon.setAttribute("aria-hidden", "true");
    icon.textContent = "◇";
    const name = document.createElement("span");
    name.textContent = wallet.name;
    button.append(icon, name);
    button.addEventListener("click", () => connectSelectedWallet(wallet));
    walletList.append(button);
  });
  walletDialog.showModal();
}

async function connectSelectedWallet(wallet) {
  walletList.querySelectorAll("button").forEach((button) => { button.disabled = true; });
  walletDialogMessage.textContent = `Esperando permiso de ${wallet.name}…`;
  try {
    const { name, networkId } = await connectWallet(wallet.provider);
    connectedWallet = { name, networkId };
    walletButton.textContent = `${name} · ${networkId === 0 ? "Testnet" : networkName(networkId)}`;
    walletButton.setAttribute("aria-label", `Desconectar ${name}`);
    walletStatus.textContent = `${networkName(networkId)}. Conexión local; identidad no verificada.`;
    walletDialog.close();
  } catch (error) {
    walletDialogMessage.textContent = error?.code === 2 ? "Conexión rechazada en la wallet." : `No se pudo conectar: ${error?.message || "error CIP-30"}`;
    walletList.querySelectorAll("button").forEach((button) => { button.disabled = false; });
  }
}

function toggleWallet() {
  if (connectedWallet) {
    connectedWallet = null;
    walletButton.textContent = "Conectar wallet";
    walletButton.setAttribute("aria-label", "Conectar wallet");
    walletStatus.textContent = "Desconectada en este juego; el permiso de la extensión puede seguir activo.";
  } else {
    openWalletDialog();
  }
}

walletButton.addEventListener("click", toggleWallet);
$("#wallet-dialog-close").addEventListener("click", () => walletDialog.close());
walletDialog.addEventListener("click", (event) => {
  if (event.target === walletDialog) walletDialog.close();
});


function inputState() {
  return {
    move: Number(keys.has("ArrowRight") || keys.has("KeyD")) - Number(keys.has("ArrowLeft") || keys.has("KeyA")),
    jump: keys.has("Space") || keys.has("KeyW"),
    down: keys.has("ArrowDown") || keys.has("KeyS"),
    defense: keys.has("ShiftLeft") || keys.has("ShiftRight"),
    light: keys.has("KeyJ"),
    heavy: keys.has("KeyK"),
  };
}

function sendInput() {
  if (matchActive && socket?.readyState === WebSocket.OPEN && playerId !== null) {
    socket.send(JSON.stringify({ type: "input", input: inputState() }));
  }
}

window.addEventListener("keydown", (event) => {
  if (matchActive && controls.has(event.code)) {
    event.preventDefault();
    keys.add(event.code);
    sendInput();
  }
});
window.addEventListener("keyup", (event) => {
  keys.delete(event.code);
  sendInput();
});
window.addEventListener("blur", () => { keys.clear(); sendInput(); });

function setConnection(text, state) {
  status.textContent = text;
  status.dataset.state = state;
}

function setLobbyMessage(text, state = "") {
  lobbyMessage.textContent = text;
  lobbyMessage.dataset.state = state;
}

function closeSocket() {
  if (!socket) return;
  intentionalClosures.add(socket);
  socket.close();
}

function searchForMatch() {
  if (socket) return;
  const resuming = Boolean(resumeToken);
  seeking = !resuming;
  matchActive = false;
  if (!resuming) {
    playerId = null;
    match = null;
  }
  keys.clear();
  searchButton.disabled = true;
  searchButton.hidden = true;
  queuePanel.hidden = resuming;
  $("#queue-title").textContent = resuming ? "RECONECTANDO A LA PARTIDA" : "CONECTANDO A LA REGIÓN";
  $("#queue-description").textContent = resuming ? "La partida está pausada mientras recuperamos la conexión…" : "Entrando a la cola casual de prueba…";
  if (!resuming) setLobbyMessage("Buscando una partida casual. Podés cancelar cuando quieras.");
  setConnection(resuming ? "Reconectando a la partida" : "Conectando · región de prueba", "waiting");

  const scheme = window.location.protocol === "https:" ? "wss:" : "ws:";
  const resume = resumeToken ? `?resume=${encodeURIComponent(resumeToken)}` : "";
  let connection;
  try {
    connection = new WebSocket(`${scheme}//${window.location.host}/ws${resume}`);
  } catch {
    seeking = false;
    queuePanel.hidden = true;
    searchButton.hidden = false;
    searchButton.disabled = false;
    setLobbyMessage("No se pudo iniciar la conexión con la región.", "error");
    setConnection("Sin conexión al servidor", "offline");
    return;
  }
  socket = connection;
  connection.addEventListener("open", () => {
    if (socket !== connection) return;
    $("#queue-title").textContent = "BUSCANDO RIVAL";
    $("#queue-description").textContent = "Te emparejamos con el siguiente jugador disponible.";
    setConnection("Conectado · buscando rival", "waiting");
  });
  connection.addEventListener("close", () => {
    const expected = intentionalClosures.delete(connection);
    if (socket === connection) socket = null;
    searchButton.disabled = false;
    if (expected) return;
    if (!arenaScreen.hidden && resumeToken && !match?.done) {
      reconnectDeadline ||= Date.now() + 29_000;
      if (Date.now() < reconnectDeadline) {
        setConnection("Conexión perdida · reintentando", "waiting");
        clearTimeout(reconnectTimer);
        reconnectTimer = setTimeout(searchForMatch, 1000);
      } else {
        resumeToken = null;
        reconnectDeadline = 0;
        showLobby("No se pudo recuperar la conexión. La partida se anulará sin penalización.");
      }
      return;
    }
    seeking = false;
    matchActive = false;
    playerId = null;
    keys.clear();
    if (!arenaScreen.hidden) {
      showLobby("Se cerró la conexión con la partida. Podés buscar otra.");
    } else if (queuePanel.hidden === false) {
      queuePanel.hidden = true;
      searchButton.hidden = false;
      setLobbyMessage("Se perdió la conexión con la región. Intentá de nuevo.", "error");
      setConnection("Desconectado del servidor", "offline");
    }
  });
  connection.addEventListener("error", () => {
    if (socket === connection) setConnection("No se pudo conectar a la región", "offline");
  });
  connection.addEventListener("message", ({ data }) => {
    try {
      const message = JSON.parse(data);
      if (message.type === "assigned") {
        playerId = message.player;
        resumeToken = message.token;
        reconnectDeadline = 0;
        clearTimeout(reconnectTimer);
        setConnection("Conectado · buscando rival", "waiting");
      } else if (message.type === "queued") {
        $("#queue-title").textContent = "EN COLA · ESPERANDO SALA";
        $("#queue-description").textContent = "Todas las salas están ocupadas. Te asignaremos la próxima disponible.";
        setLobbyMessage(message.message);
        setConnection("En cola · esperando capacidad", "waiting");
      } else if (message.type === "waiting") {
        $("#queue-title").textContent = "BUSCANDO RIVAL";
        $("#queue-description").textContent = "Ya estás en una sala. La partida comienza al encontrar rival.";
      } else if (message.type === "state" && message.match?.players?.length === 2) {
        match = message.match;
        if (match.done) {
          resumeToken = null;
          reconnectDeadline = 0;
          clearTimeout(reconnectTimer);
        }
        seeking = false;
        matchActive = !match.done;
        startScreen.hidden = true;
        arenaScreen.hidden = false;
        queuePanel.hidden = true;
        returnButton.hidden = !match.done;
        if (status.dataset.state !== (match.done ? "done" : "live")) {
          setConnection(match.done ? "Partida finalizada" : `En partida · jugador ${playerId + 1}`, match.done ? "done" : "live");
        }
        const identity = connectedWallet ? `Wallet local · ${connectedWallet.name} · no verificada` : "Invitado";
        $("#match-message").textContent = match.done ? "Partida terminada · sin liquidación" : `${identity} · jugador ${playerId + 1} · región de prueba`;
        updateHud(match);
      } else if (message.type === "opponent.disconnected") {
        $("#match-message").textContent = message.message;
      } else if (message.type === "opponent.reconnected") {
        $("#match-message").textContent = "El rival se reconectó. La partida continúa.";
      } else if (message.type === "match.cancelled") {
        resumeToken = null;
        reconnectDeadline = 0;
        showLobby(message.message || "La partida se cerró. Podés volver a buscar rival.");
      } else if (message.type === "error") {
        if (resumeToken) {
          resumeToken = null;
          reconnectDeadline = 0;
          showLobby("No se pudo reanudar la partida; podés buscar otra.");
          return;
        }
        seeking = false;
        matchActive = false;
        queuePanel.hidden = true;
        searchButton.hidden = false;
        setLobbyMessage(message.message === "server is full" ? "Todas las salas están ocupadas. Probá de nuevo en un momento." : `No se pudo buscar partida: ${message.message}`, "error");
        setConnection("Partida no disponible", "offline");
        intentionalClosures.add(connection);
        connection.close();
      }
    } catch {
      setLobbyMessage("El servidor envió un estado inválido.", "error");
      setConnection("Error de comunicación", "offline");
      intentionalClosures.add(connection);
      connection.close();
    }
  });
}

function showLobby(message = "Una región de prueba. Sin fondos ni apuestas.") {
  resumeToken = null;
  reconnectDeadline = 0;
  clearTimeout(reconnectTimer);
  seeking = false;
  matchActive = false;
  match = null;
  playerId = null;
  keys.clear();
  startScreen.hidden = false;
  arenaScreen.hidden = true;
  queuePanel.hidden = true;
  searchButton.hidden = false;
  searchButton.disabled = Boolean(socket);
  returnButton.hidden = true;
  setLobbyMessage(message);
  setConnection("Listo para buscar partida", "waiting");
  closeSocket();
}

searchButton.addEventListener("click", searchForMatch);
cancelButton.addEventListener("click", () => showLobby("Búsqueda cancelada. Cuando quieras, podés volver a entrar."));
returnButton.addEventListener("click", () => showLobby("Volviste al inicio. La próxima búsqueda crea una partida nueva."));

setInterval(sendInput, 50);

function updateHud(state) {
  for (const [i, player] of state.players.entries()) {
    stats[i].stocks.textContent = `${"◆ ".repeat(Math.max(0, player.stocks)) || "—"}`.trim();
    stats[i].stocks.setAttribute("aria-label", `${player.stocks} stocks`);
    stats[i].damage.textContent = `${player.damage}%`;
    stats[i].meter.style.width = `${Math.min(player.damage / 180, 1) * 100}%`;
    stats[i].meter.dataset.danger = player.damage >= 100 ? "true" : "false";
  }
  if (state.done) {
    round.textContent = state.result?.winner == null ? "EMPATE" : `JUGADOR ${state.result.winner + 1} GANA`;
    round.dataset.state = "done";
    returnButton.hidden = false;
    matchActive = false;
    keys.clear();
    return;
  }
  const seconds = Math.ceil(Math.max(0, 10_800 - state.tick) / 60);
  round.textContent = `${String(Math.floor(seconds / 60)).padStart(2, "0")}:${String(seconds % 60).padStart(2, "0")}`;
  round.dataset.state = "live";
}

const clock = new THREE.Clock();
let elapsed = 0;
function render() {
  requestAnimationFrame(render);
  const delta = Math.min(clock.getDelta(), 0.05);
  elapsed += delta;
  if (match) match.players.forEach((player, i) => fighters[i].update(player, delta, elapsed));
  stage.render();
}

render();
