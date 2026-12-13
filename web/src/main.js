import * as THREE from "three";
import "./style.css";
import { createFighter } from "./visuals/fighter.js";
import { createAppearanceSelector } from "./visuals/appearance.js";
import { createWardrobePreview } from "./visuals/preview.js";
import { createHubUI, getEquipped } from "./hub.js";
import { canReturnToLobby, getMatchStage } from "./stage-ui.js";
import { createStage } from "./visuals/stage.js";
import { availableWallets, connectWallet, networkName, signMessage } from "./wallet.js";
import { matchFundingStatus, publishResultDeclaration, refundMatchFunding, settleMatch, signResultClaim, submitMatchClaim, submitMatchFunding } from "./onchain.js";

const $ = (selector) => document.querySelector(selector);
const viewport = $("#viewport");
const status = $("#connection");
const startScreen = $("#start-screen");
const arenaScreen = $("#arena-screen");
const searchButton = $("#search-button");
const modeButtons = { casual: $("#casual-mode"), onchain: $("#onchain-mode") };
const cancelButton = $("#cancel-button");
const queuePanel = $("#queue-panel");
const queueTime = $("#queue-time");
const lobbyMessage = $("#lobby-message");
const returnButton = $("#return-button");
const walletButton = $("#wallet-button");
const arenaWalletButton = $("#arena-wallet-button");
const publishResultButton = $("#publish-result");
const claimResultButton = $("#claim-result");
const settleMatchButton = $("#settle-match");
const fundingControls = $("#funding-controls");
const fundingStatusText = $("#funding-status");
const fundMatchButton = $("#fund-match");
const refundFundingButton = $("#refund-funding");
const chainStatus = $("#chain-status");
const walletStatus = $("#wallet-status");
const walletDialog = $("#wallet-dialog");
const walletList = $("#wallet-list");
const walletDialogMessage = $("#wallet-dialog-message");
const round = $("#round");
const resultsScreen = $("#results-screen");
const resultsTitle = $("#results-title");
const resultsSummary = $("#results-summary");
const resultsMode = $("#results-mode");
const phasePanel = $("#phase-panel");
const phaseTitle = $("#phase-title");
const phaseTime = $("#phase-time");
const phaseDescription = $("#phase-description");
const phaseWardrobe = $("#phase-wardrobe");
const preparationInventories = $("#preparation-inventories");
const fundingTerms = $("#funding-terms");
const cancelledNotice = $("#cancelled-notice");
const countdownNotice = $("#countdown-notice");
const stageSteps = [...document.querySelectorAll("[data-stage-step]")];
const depositStatuses = [$("#deposit-status-0"), $("#deposit-status-1")];
const onchainOperations = $("#onchain-operations");
const wardrobe = $("#wardrobe");
const lobbyWardrobeParent = wardrobe.parentElement;

function createOpponentWardrobe() {
  const clone = wardrobe.cloneNode(true);
  clone.id = "opponent-wardrobe";
  clone.removeAttribute("aria-labelledby");
  clone.setAttribute("aria-label", "Equipamiento e inventario del rival, solo lectura");
  clone.querySelectorAll("[id]").forEach((element) => element.removeAttribute("id"));
  clone.querySelector(".presentation-control")?.remove();
  clone.querySelector("[data-reset-loadout]")?.remove();
  clone.querySelector(".wardrobe-heading h2").textContent = "Personaje rival";
  const preview = clone.querySelector(".wardrobe-preview");
  preview.id = "opponent-wardrobe-preview";
  preview.setAttribute("aria-label", "Vista previa del personaje rival");
  clone.querySelectorAll("[data-equipment-slot]").forEach((slot) => {
    const readOnlySlot = document.createElement("div");
    readOnlySlot.className = slot.className;
    readOnlySlot.dataset.opponentSlot = slot.dataset.equipmentSlot;
    readOnlySlot.innerHTML = slot.innerHTML.replace("data-equipped-label", "data-opponent-label");
    readOnlySlot.querySelector("[data-opponent-label]").textContent = "Esperando equipamiento";
    slot.replaceWith(readOnlySlot);
  });
  clone.querySelectorAll("[data-item-id]").forEach((item) => {
    const card = document.createElement("article");
    card.className = item.className;
    card.dataset.opponentItemId = item.dataset.itemId;
    card.innerHTML = item.innerHTML.replace("data-item-state", "data-opponent-item-state");
    card.querySelector("[data-opponent-item-state]").textContent = "Esperando equipamiento";
    item.replaceWith(card);
  });
  clone.querySelector(".equipment-message").textContent = "Mismo catálogo que el tuyo; solo lectura. La sala comparte el equipamiento seleccionado, no la propiedad NFT.";
  return clone;
}

const opponentWardrobe = createOpponentWardrobe();
const resultCards = [0, 1].map((id) => ({
  card: $(`#results-screen .result-player:nth-child(${id + 1})`),
  status: $(`#result-status-${id}`),
  stocks: $(`#result-stocks-${id}`),
  damage: $(`#result-damage-${id}`),
}));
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
const wardrobePreview = createWardrobePreview($("#wardrobe-preview"), { base: "#25b7d2", accent: "#59efff", skin: "#f0bd8f", variant: "sky" });
const opponentWardrobePreview = createWardrobePreview(opponentWardrobe.querySelector(".wardrobe-preview"), { base: "#d96e42", accent: "#ffbf67", skin: "#d8976e", variant: "ember" });

let playerId = null;
const appearanceSelector = createAppearanceSelector(fighters, undefined, wardrobePreview);
const hubUI = createHubUI({ appearance: appearanceSelector, onLoadoutChange: sendAppearance, getWallet: () => connectedWallet, onConnectWallet: openWalletDialog });
let match = null;
let socket = null;
let seeking = false;
let queueReady = false;
let queueStartedAt = 0;
let matchActive = false;
let connectedWallet = null;
let authenticatedWallet = null;
let selectedMode = "casual";
let publishedDeclaration = null;
let publishingDeclaration = false;
let submittedClaim = null;
let claimingResult = false;
let fundingStatus = null;
let fundingMessage = "";
let fundingBusy = false;
let settlementBusy = false;
let lastFundingPoll = 0;
let pendingWalletIdentity = null;
let resumeToken = null;
let reconnectDeadline = 0;
let reconnectTimer = null;
let reconnectingMatch = false;
let sentAppearance = "";
let renderedOpponentAppearance = "";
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
    const { name, networkId, api } = await connectWallet(wallet.id);
    connectedWallet = { name, networkId, api };
    syncWalletButtons();
    hubUI.syncWallet();
    walletStatus.textContent = `${networkName(networkId)}. Conexión local; identidad no verificada.`;
    walletDialog.close();
  } catch (error) {
    walletDialogMessage.textContent = error?.code === 2 ? "Conexión rechazada en la wallet." : `No se pudo conectar: ${error?.message || "error CIP-30"}`;
    walletList.querySelectorAll("button").forEach((button) => { button.disabled = false; });
  }
}

function syncWalletButtons() {
  for (const button of [walletButton, arenaWalletButton]) {
    button.textContent = connectedWallet ? `${connectedWallet.name} · ${connectedWallet.networkId === 0 ? "Testnet" : networkName(connectedWallet.networkId)}` : "Conectar wallet";
    button.setAttribute("aria-label", connectedWallet ? `Desconectar ${connectedWallet.name}` : "Conectar wallet");
    button.disabled = publishingDeclaration || claimingResult || fundingBusy || settlementBusy || seeking;
  }
}

function toggleWallet() {
  if (publishingDeclaration || claimingResult || fundingBusy || settlementBusy || seeking) return;
  if (connectedWallet) {
    if (match?.mode === "onchain" && authenticatedWallet === connectedWallet) {
      walletStatus.textContent = "Esta sala quedó vinculada a la wallet que firmó el acceso; no se puede cambiar su identidad.";
      return;
    }
    connectedWallet = null;
    syncWalletButtons();
    hubUI.syncWallet();
    walletStatus.textContent = "Desconectada en este juego; el permiso de la extensión puede seguir activo.";
  } else {
    openWalletDialog();
  }
}

function selectMode(mode) {
  if (socket) return;
  selectedMode = mode;
  for (const [name, button] of Object.entries(modeButtons)) {
    button.classList.toggle("selected", name === mode);
    button.setAttribute("aria-pressed", String(name === mode));
  }
  walletStatus.textContent = mode === "onchain"
    ? "Conectá una wallet testnet para autenticarte; la firma del desafío no paga un fee."
    : "En casual, la wallet es opcional y no se envía al servidor.";
}

modeButtons.casual.addEventListener("click", () => selectMode("casual"));
modeButtons.onchain.addEventListener("click", () => selectMode("onchain"));

async function authenticateQueue(connection, challenge) {
  try {
    const wallet = connectedWallet;
    if (!wallet || wallet.networkId !== 0) throw new Error("Conectá una wallet testnet antes de entrar a esta cola.");
    const address = await wallet.api.getChangeAddress();
    const proof = await signMessage(wallet.api, `crypto-fighter/queue/v1|onchain|${challenge}`);
    if (connection !== socket || connection.readyState !== WebSocket.OPEN) return;
    connection.send(JSON.stringify({ type: "wallet.authenticate", challenge, signature: proof.signature, key: proof.key, address }));
    $("#queue-title").textContent = "VALIDANDO WALLET";
    $("#queue-description").textContent = "El servidor verifica la firma antes de asignar sala o cola.";
  } catch (error) {
    if (connection === socket) showLobby(`No se pudo autenticar la wallet: ${error?.message || "firma rechazada"}.`);
  }
}

function verifyMatchWallet(connection, matchId, proof) {
  if (connection?.readyState !== WebSocket.OPEN) throw new Error("La partida ya no está conectada al servidor.");
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      pendingWalletIdentity = null;
      reject(new Error("El servidor no respondió a la verificación de la wallet."));
    }, 10_000);
    pendingWalletIdentity = { connection, timer, resolve, reject };
    try {
      connection.send(JSON.stringify({ type: "wallet.identity", matchId, signature: proof.signature, key: proof.key }));
    } catch (error) {
      clearTimeout(timer);
      pendingWalletIdentity = null;
      reject(error);
    }
  });
}

function sendAppearance() {
  if (!match || socket?.readyState !== WebSocket.OPEN) return;
  if (match.mode === "onchain" && match.phase !== "preparation") return;
  if (match.mode !== "casual" && match.mode !== "onchain") return;
  const loadout = appearanceSelector.getLoadout();
  const encoded = JSON.stringify(loadout);
  if (encoded === sentAppearance) return;
  socket.send(JSON.stringify({ type: "appearance.set", loadout }));
  sentAppearance = encoded;
}

function renderOpponentInventory() {
  const loadout = match?.appearance?.[1 - playerId] || null;
  const equipped = loadout ? getEquipped(loadout) : {};
  const labels = {
    "armor-guardian": "Armadura del guardián", "armor-scout": "Armadura exploradora", "armor-vanguard": "Armadura de vanguardia",
    cape: "Capa del guardián", wings: "Alas del vendaval", sunblade: "Espada solar", "moon-pendant": "Colgante lunar",
  };
  const preview = opponentWardrobe.querySelector(".wardrobe-preview");
  preview.hidden = !loadout;
  if (loadout) opponentWardrobePreview.setLoadout(loadout);
  opponentWardrobe.querySelectorAll("[data-opponent-slot]").forEach((slot) => {
    const item = equipped[slot.dataset.opponentSlot];
    slot.classList.toggle("is-equipped", Boolean(item));
    slot.querySelector("[data-opponent-label]").textContent = loadout ? item ? labels[item] : "Vacío" : "Esperando equipamiento";
  });
  opponentWardrobe.querySelectorAll("[data-opponent-item-id]").forEach((item) => {
    const isEquipped = Object.values(equipped).includes(item.dataset.opponentItemId);
    item.classList.toggle("is-equipped", isEquipped);
    item.querySelector("[data-opponent-item-state]").textContent = loadout ? isEquipped ? "Equipado" : "Disponible" : "Esperando equipamiento";
  });
}

function updatePhaseUI() {
  const stage = getMatchStage(match);
  arenaScreen.dataset.stage = stage?.name || "combat";
  phasePanel.hidden = !stage?.onchain;
  if (stage?.onchain) phasePanel.dataset.stage = stage.name;
  const equipmentLocked = match?.mode === "onchain" && match.phase !== "preparation";
  appearanceSelector.setLocked(equipmentLocked);
  hubUI.setLocked(equipmentLocked);
  if (!stage?.onchain) return;

  phaseTitle.textContent = stage.title;
  phaseDescription.textContent = stage.description;
  phaseDescription.hidden = ["combat", "result"].includes(stage.name);
  phaseTime.hidden = !stage.timed;
  fundingTerms.hidden = stage.name !== "funding";
  fundingControls.hidden = !["funding", "cancelled"].includes(stage.name);
  cancelledNotice.hidden = stage.name !== "cancelled";
  countdownNotice.hidden = stage.name !== "countdown";
  preparationInventories.hidden = stage.name !== "preparation";
  stageSteps.forEach((item, index) => {
    item.classList.toggle("is-complete", index < stage.step);
    if (index === stage.step) item.setAttribute("aria-current", "step");
    else item.removeAttribute("aria-current");
  });
  if (stage.name === "preparation") {
    if (wardrobe.parentElement !== phaseWardrobe) phaseWardrobe.append(wardrobe);
    if (opponentWardrobe.parentElement !== phaseWardrobe) phaseWardrobe.append(opponentWardrobe);
  } else if (wardrobe.parentElement !== lobbyWardrobeParent) lobbyWardrobeParent.append(wardrobe);
  if (["funding", "cancelled"].includes(stage.name)) renderFundingControls();
  if (stage.timed) {
    const seconds = Math.max(0, Math.ceil((match.deadline - Date.now()) / 1000));
    phaseTime.textContent = `${String(Math.floor(seconds / 60)).padStart(2, "0")}:${String(seconds % 60).padStart(2, "0")}`;
  }
}

function renderFundingControls() {
  const datum = fundingStatus;
  const ownDeposited = playerId === 0 ? datum?.deposited0 : datum?.deposited1;
  fundingStatusText.textContent = fundingMessage || (datum
    ? `Estado observado en Yaci local · ${datum.lovelace} lovelace bloqueados.`
    : "Aún no se observa un escrow en Yaci local. La aprobación de wallet no confirma un depósito.");
  depositStatuses.forEach((label, seat) => {
    label.textContent = datum ? (seat === 0 ? datum.deposited0 : datum.deposited1) ? "Confirmado en Yaci" : "Pendiente de confirmación" : "Sin observación";
  });
  const mayCreate = match.phase === "funding" && !datum && match.walletAddresses?.every(Boolean);
  const mayDeposit = match.phase === "funding" && datum && !ownDeposited;
  fundMatchButton.hidden = !(mayCreate || mayDeposit);
  fundMatchButton.disabled = fundingBusy;
  fundMatchButton.setAttribute("aria-busy", String(fundingBusy));
  fundMatchButton.textContent = fundingBusy ? "Procesando depósito…" : mayCreate ? "Crear escrow · aportar 3,3 ADA + fee" : "Aportar 3 ADA + fee";
  refundFundingButton.hidden = match.phase !== "cancelled" || !datum || !ownDeposited;
  refundFundingButton.disabled = fundingBusy;
  if (Date.now() - lastFundingPoll > 2000) void refreshFundingStatus();
}

async function refreshFundingStatus() {
  if (!match || match.mode !== "onchain" || !connectedWallet || !["funding", "cancelled"].includes(match.phase) || Date.now() - lastFundingPoll < 1800) return;
  lastFundingPoll = Date.now();
  try {
    fundingStatus = await matchFundingStatus(connectedWallet.api, match.matchId);
    fundingMessage = "";
    renderFundingControls();
  } catch (error) {
    fundingMessage = `No se pudo consultar Yaci; el combate permanece bloqueado: ${error?.message || "sin conexión"}.`;
    renderFundingControls();
  }
}

fundMatchButton.addEventListener("click", async () => {
  if (!match || !authenticatedWallet || authenticatedWallet !== connectedWallet || fundingBusy) return;
  fundingBusy = true;
  renderFundingControls();
  try {
    const txHash = await submitMatchFunding(authenticatedWallet.api, match, playerId);
    fundingMessage = `Transacción enviada (${txHash}); esperando confirmación en Yaci. El combate sigue bloqueado.`;
  } catch (error) {
    fundingMessage = `No se pudo enviar el depósito: ${error?.message || "error desconocido"}.`;
  } finally {
    fundingBusy = false;
    syncWalletButtons();
    lastFundingPoll = 0;
    void refreshFundingStatus();
  }
});

refundFundingButton.addEventListener("click", async () => {
  if (!match || !authenticatedWallet || authenticatedWallet !== connectedWallet || fundingBusy) return;
  fundingBusy = true;
  renderFundingControls();
  try {
    const txHash = await refundMatchFunding(authenticatedWallet.api, match.matchId);
    fundingMessage = `Refund enviado (${txHash}); verificá la devolución en Yaci.`;
  } catch (error) {
    fundingMessage = `No se pudo devolver el depósito: ${error?.message || "error desconocido"}.`;
  } finally {
    fundingBusy = false;
    renderFundingControls();
    syncWalletButtons();
    lastFundingPoll = 0;
    void refreshFundingStatus();
  }
});

wardrobe.addEventListener("change", sendAppearance);
wardrobe.addEventListener("click", (event) => {
  if (event.target.closest("[data-reset-loadout]")) sendAppearance();
});

walletButton.addEventListener("click", toggleWallet);
arenaWalletButton.addEventListener("click", toggleWallet);
publishResultButton.addEventListener("click", async () => {
  if (!match?.done || match.mode !== "onchain" || publishingDeclaration) return;
  if (!authenticatedWallet || authenticatedWallet !== connectedWallet) {
    chainStatus.hidden = false;
    chainStatus.textContent = "Esta declaración requiere la misma wallet testnet que autenticó la entrada a la sala.";
    return;
  }
  if (publishedDeclaration?.matchId === match.matchId) return;
  const submittedMatch = match;
  const submittedPlayer = playerId;
  const wallet = authenticatedWallet.api;
  const connection = socket;
  publishingDeclaration = true;
  syncWalletButtons();
  returnButton.disabled = true;
  publishResultButton.disabled = true;
  chainStatus.hidden = false;
  chainStatus.textContent = "Firmá la declaración del puesto. La firma incluye la dirección elegida: se enviará al servidor y quedará en la metadata pública.";
  try {
    const proof = await signResultClaim(wallet, submittedMatch, submittedPlayer);
    const identity = await verifyMatchWallet(connection, submittedMatch.matchId, proof);
    if (!identity.accepted) throw new Error(identity.message || "El servidor rechazó la identidad de wallet.");
    chainStatus.textContent = "Identidad verificada. Revisá y confirmá el fee en tu wallet para publicar en Yaci.";
    const txHash = await publishResultDeclaration(wallet, submittedMatch, submittedPlayer, proof);
    publishedDeclaration = { matchId: submittedMatch.matchId, txHash };
    publishResultButton.textContent = "Declaración enviada";
    chainStatus.textContent = `Yaci aceptó la transacción (pendiente de confirmación): ${txHash}. La metadata incluye la firma que vincula esta clave al puesto y resultado; no valida la pelea.`;
  } catch (error) {
    chainStatus.textContent = `No se publicó la declaración: ${error?.message || "error desconocido"}. Podés reintentar.`;
  } finally {
    publishingDeclaration = false;
    returnButton.disabled = false;
    publishResultButton.disabled = publishedDeclaration?.matchId === match?.matchId;
    syncWalletButtons();
  }
});
claimResultButton.addEventListener("click", async () => {
  if (!match?.done || match.mode !== "onchain" || claimingResult || submittedClaim?.matchId === match.matchId) return;
  if (!authenticatedWallet || authenticatedWallet !== connectedWallet) {
    chainStatus.hidden = false;
    chainStatus.textContent = "El claim requiere la misma wallet testnet que autenticó la sala.";
    return;
  }
  const submittedMatch = match;
  const submittedPlayer = playerId;
  const wallet = authenticatedWallet.api;
  const connection = socket;
  claimingResult = true;
  syncWalletButtons();
  returnButton.disabled = true;
  claimResultButton.disabled = true;
  chainStatus.hidden = false;
  chainStatus.textContent = "Firmá la prueba del puesto y luego aprobá la transacción del claim en tu wallet.";
  try {
    const proof = await signResultClaim(wallet, submittedMatch, submittedPlayer);
    const identity = await verifyMatchWallet(connection, submittedMatch.matchId, proof);
    if (!identity.accepted) throw new Error(identity.message || "El servidor rechazó la identidad de wallet.");
    const txHash = await submitMatchClaim(wallet, submittedMatch, submittedPlayer);
    submittedClaim = { matchId: submittedMatch.matchId, txHash };
    claimResultButton.textContent = "Claim enviado";
    chainStatus.textContent = `Yaci aceptó el claim (pendiente de confirmación): ${txHash}. Requiere un escrow ya financiado en Yaci local y que haya comenzado el plazo de juzgamiento.`;
  } catch (error) {
    chainStatus.textContent = `No se registró el claim: ${error?.message || "error desconocido"}. Podés reintentar.`;
  } finally {
    claimingResult = false;
    returnButton.disabled = false;
    claimResultButton.disabled = submittedClaim?.matchId === match?.matchId;
    syncWalletButtons();
  }
});
settleMatchButton.addEventListener("click", async () => {
  if (!match?.done || match.mode !== "onchain" || !authenticatedWallet || authenticatedWallet !== connectedWallet || settlementBusy) return;
  settlementBusy = true;
  settleMatchButton.disabled = true;
  syncWalletButtons();
  chainStatus.hidden = false;
  chainStatus.textContent = "Aprobá la liquidación en tu wallet. El validador verificará los claims, el plazo y el fee real.";
  try {
    const txHash = await settleMatch(authenticatedWallet.api, match.matchId);
    chainStatus.textContent = `Liquidación enviada (${txHash}); esperando inclusión en Yaci.`;
  } catch (error) {
    chainStatus.textContent = `No se pudo liquidar: ${error?.message || "error desconocido"}.`;
  } finally {
    settlementBusy = false;
    settleMatchButton.disabled = false;
    syncWalletButtons();
  }
});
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
  reconnectingMatch = resuming;
  sentAppearance = "";
  renderedOpponentAppearance = "";
  if (!resuming && selectedMode === "onchain") {
    if (!connectedWallet) {
      setLobbyMessage("Conectá una wallet testnet antes de buscar una sala on-chain.", "error");
      openWalletDialog();
      return;
    }
    if (connectedWallet.networkId !== 0) {
      setLobbyMessage("La sala on-chain de prueba requiere una wallet testnet (red CIP-30 0).", "error");
      return;
    }
  }
  seeking = !resuming;
  queueReady = false;
  if (!resuming) queueStartedAt = Date.now();
  syncWalletButtons();
  matchActive = false;
  if (!resuming) {
    playerId = null;
    match = null;
    authenticatedWallet = null;
    for (const button of Object.values(modeButtons)) button.disabled = true;
    publishedDeclaration = null;
    submittedClaim = null;
    fundingStatus = null;
    fundingMessage = "";
    fundingBusy = false;
    settlementBusy = false;
    claimResultButton.disabled = false;
    claimResultButton.textContent = "Registrar claim en escrow";
    chainStatus.hidden = true;
  }
  keys.clear();
  searchButton.disabled = true;
  searchButton.hidden = true;
  queuePanel.hidden = resuming;
  $("#queue-title").textContent = resuming ? "RECONECTANDO A LA PARTIDA" : "CONECTANDO A LA REGIÓN";
  $("#queue-description").textContent = resuming ? "La partida está pausada mientras recuperamos la conexión…" : selectedMode === "onchain" ? "Firmá el desafío de acceso con tu wallet; no se enviará una transacción." : "Entrando a la cola casual de prueba…";
  if (!resuming) setLobbyMessage(selectedMode === "onchain" ? "Autenticando wallet para buscar una sala on-chain de prueba." : "Buscando una partida casual. Podés cancelar cuando quieras.");
  setConnection(resuming ? "Reconectando a la partida" : "Conectando · región de prueba", "waiting");

  const scheme = window.location.protocol === "https:" ? "wss:" : "ws:";
  const resume = resumeToken ? `?resume=${encodeURIComponent(resumeToken)}` : `?mode=${encodeURIComponent(selectedMode)}`;
  let connection;
  try {
    connection = new WebSocket(`${scheme}//${window.location.host}/ws${resume}`);
  } catch {
    seeking = false;
    syncWalletButtons();
    for (const button of Object.values(modeButtons)) button.disabled = false;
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
    if (socket === connection) queueReady = false;
    if (pendingWalletIdentity?.connection === connection) {
      clearTimeout(pendingWalletIdentity.timer);
      pendingWalletIdentity.reject(new Error("Se perdió la conexión con el servidor durante la verificación."));
      pendingWalletIdentity = null;
    }
    const expected = intentionalClosures.delete(connection);
    if (socket === connection) socket = null;
    searchButton.disabled = false;
    for (const button of Object.values(modeButtons)) button.disabled = false;
    if (expected) {
      seeking = false;
      syncWalletButtons();
      return;
    }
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
    syncWalletButtons();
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
      if (message.type === "wallet.challenge") {
        if (message.mode !== "onchain" || !/^[0-9a-f]{64}$/.test(message.challenge || "")) throw new Error("El servidor envió un desafío de wallet inválido.");
        authenticateQueue(connection, message.challenge);
      } else if (message.type === "wallet.identity") {
        if (pendingWalletIdentity?.connection === connection) {
          clearTimeout(pendingWalletIdentity.timer);
          pendingWalletIdentity.resolve(message);
          pendingWalletIdentity = null;
        }
      } else if (message.type === "assigned") {
        queueReady = true;
        playerId = message.player;
        appearanceSelector.setPlayer(playerId);
        authenticatedWallet = message.mode === "onchain" ? connectedWallet : null;
        if (authenticatedWallet) walletStatus.textContent = `Wallet testnet verificada por el servidor para esta sala · ${authenticatedWallet.name}.`;
        resumeToken = message.token;
        reconnectDeadline = 0;
        clearTimeout(reconnectTimer);
        setConnection("Conectado · buscando rival", "waiting");
      } else if (message.type === "queued") {
        queueReady = true;
        $("#queue-title").textContent = "EN COLA · ESPERANDO SALA";
        $("#queue-description").textContent = "Todas las salas están ocupadas. Te asignaremos la próxima disponible.";
        setLobbyMessage(message.message);
        setConnection("En cola · esperando capacidad", "waiting");
      } else if (message.type === "waiting") {
        queueReady = true;
        $("#queue-title").textContent = "BUSCANDO RIVAL";
        $("#queue-description").textContent = "Ya estás en una sala. La partida comienza al encontrar rival.";
      } else if (message.type === "state" && message.match?.players?.length === 2) {
        const previousMatchId = match?.matchId;
        const wasDone = match?.done;
        match = { ...message.match, matchId: message.matchId, mode: message.mode, phase: message.phase || "combat", deadline: message.deadline || 0, appearance: message.appearance, walletAddresses: message.walletAddresses };
        if (match.matchId !== previousMatchId) {
          publishedDeclaration = null;
          submittedClaim = null;
          fundingStatus = null;
          fundingMessage = "";
          lastFundingPoll = 0;
          claimResultButton.disabled = false;
          claimResultButton.textContent = "Registrar claim en escrow";
          publishResultButton.disabled = false;
          publishResultButton.textContent = "Publicar declaración";
          chainStatus.textContent = "";
          if (reconnectingMatch && match.appearance?.[playerId] && (match.mode === "casual" || match.phase === "preparation")) {
            appearanceSelector.setLoadout(match.appearance[playerId]);
            sentAppearance = JSON.stringify(match.appearance[playerId]);
          }
          reconnectingMatch = false;
        }
        if (!sentAppearance && (match.mode === "casual" || match.phase === "preparation")) sendAppearance();
        const opponentAppearance = match.appearance?.[1 - playerId];
        const encodedOpponentAppearance = opponentAppearance ? JSON.stringify(opponentAppearance) : "";
        if (encodedOpponentAppearance && encodedOpponentAppearance !== renderedOpponentAppearance) {
          fighters[1 - playerId].setLoadout(opponentAppearance);
          renderedOpponentAppearance = encodedOpponentAppearance;
        }
        renderOpponentInventory();
        arenaScreen.dataset.state = match.done ? "done" : "live";
        arenaScreen.dataset.stage = match.phase;
        resultsScreen.hidden = !match.done;
        updatePhaseUI();
        const onchainMatch = match.mode === "onchain";
        onchainOperations.hidden = !match.done || !onchainMatch;
        arenaWalletButton.hidden = !match.done || !onchainMatch || Boolean(authenticatedWallet);
        chainStatus.hidden = !match.done || !onchainMatch;
        if (match.done && !wasDone && onchainMatch) {
          chainStatus.textContent = "El resultado del combate no determina por sí solo la validez del claim. Los claims y la liquidación requieren un escrow financiado; el tribunal sigue deshabilitado.";
        }
        if (match.done) {
          resumeToken = null;
          reconnectDeadline = 0;
          clearTimeout(reconnectTimer);
        }
        seeking = false;
        queueReady = false;
        matchActive = !match.done && match.phase === "combat";
        hubUI.enterMatch();
        startScreen.hidden = true;
        arenaScreen.hidden = false;
        queuePanel.hidden = true;
        const ownDeposit = playerId === 0 ? fundingStatus?.deposited0 : fundingStatus?.deposited1;
        returnButton.hidden = !canReturnToLobby(match, ownDeposit);
        const stageLabel = match.phase === "funding" ? "Esperando depósitos confirmados" : match.phase === "cancelled" ? "Plazo de depósitos vencido" : match.phase === "preparation" ? "Preparación on-chain" : match.phase === "countdown" ? "Cuenta regresiva" : match.done ? "Partida finalizada" : `En partida · jugador ${playerId + 1}`;
        const connectionState = match.done ? "done" : ["funding", "cancelled", "preparation", "countdown"].includes(match.phase) ? "waiting" : "live";
        if (status.textContent !== stageLabel || status.dataset.state !== connectionState) setConnection(stageLabel, connectionState);
        const identity = authenticatedWallet ? `Wallet testnet verificada · ${authenticatedWallet.name}` : connectedWallet ? `Wallet local · ${connectedWallet.name} · no verificada` : "Invitado";
        $("#match-message").textContent = match.done ? (onchainMatch ? "Resultado on-chain local · claims y settlement requieren el escrow financiado" : "Resultado casual · sin declaraciones ni fondos en juego") : match.phase === "funding" ? "Aportes 1 ADA + 2 ADA de garantía por jugador · solo ADA de prueba" : match.phase === "cancelled" ? "El escrow no se financió a tiempo · no se inicia combate" : match.phase === "preparation" ? "Preparación on-chain · loadout cosmético sincronizado" : match.phase === "countdown" ? "Equipamiento bloqueado · comienza la pelea" : `${identity} · jugador ${playerId + 1} · región de prueba`;
        if (match.done && !wasDone) hubUI.recordMatch(match, playerId);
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
        syncWalletButtons();
        authenticatedWallet = null;
        for (const button of Object.values(modeButtons)) button.disabled = false;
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

function showLobby(message = "Elegí modo casual o escrow local de prueba; no uses fondos reales.") {
  resumeToken = null;
  reconnectDeadline = 0;
  clearTimeout(reconnectTimer);
  seeking = false;
  queueReady = false;
  queueStartedAt = 0;
  queueTime.textContent = "00:00";
  matchActive = false;
  authenticatedWallet = null;
  match = null;
  playerId = null;
  walletStatus.textContent = selectedMode === "onchain"
    ? connectedWallet ? `Wallet ${connectedWallet.name} conectada; firmá el desafío al buscar.` : "Conectá una wallet testnet para entrar al modo on-chain."
    : "En casual, la wallet es opcional y no se envía al servidor.";
  syncWalletButtons();
  for (const button of Object.values(modeButtons)) button.disabled = false;
  appearanceSelector.setPlayer(null);
  appearanceSelector.setLocked(false);
  hubUI.setLocked(false);
  hubUI.returnToHub();
  if (wardrobe.parentElement !== lobbyWardrobeParent) lobbyWardrobeParent.append(wardrobe);
  phasePanel.hidden = true;
  onchainOperations.hidden = true;
  delete phasePanel.dataset.stage;
  delete arenaScreen.dataset.stage;
  sentAppearance = "";
  renderedOpponentAppearance = "";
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
setInterval(updatePhaseUI, 250);
setInterval(() => {
  if (((seeking && queueReady) || match?.done || (match?.mode === "onchain" && ["funding", "cancelled", "preparation", "countdown"].includes(match.phase))) && socket?.readyState === WebSocket.OPEN) socket.send('{"type":"keepalive"}');
}, 10_000);
setInterval(() => {
  if (seeking && queueStartedAt) {
    const seconds = Math.floor((Date.now() - queueStartedAt) / 1000);
    queueTime.textContent = `${String(Math.floor(seconds / 60)).padStart(2, "0")}:${String(seconds % 60).padStart(2, "0")}`;
  }
}, 1000);

function updateHud(state) {
  for (const [i, player] of state.players.entries()) {
    stats[i].stocks.textContent = `${"◆ ".repeat(Math.max(0, player.stocks)) || "—"}`.trim();
    stats[i].stocks.setAttribute("aria-label", `${player.stocks} stocks`);
    stats[i].damage.textContent = `${player.damage}%`;
    stats[i].meter.style.width = `${Math.min(player.damage / 180, 1) * 100}%`;
    stats[i].meter.dataset.danger = player.damage >= 100 ? "true" : "false";
  }
  if (state.done) {
    const winner = state.result?.winner;
    resultsMode.textContent = state.mode === "onchain" ? "ON-CHAIN LOCAL · ESCROW DE PRUEBA" : "PELEA CASUAL · RESULTADO OFF-CHAIN";
    resultsTitle.textContent = winner == null ? "EMPATE" : winner === playerId ? "¡VICTORIA!" : "DERROTA";
    resultsSummary.textContent = winner == null ? "La pelea termina igualada." : `Jugador ${winner + 1} gana el enfrentamiento.`;
    resultCards.forEach(({ card, status: label, stocks: remainingStocks, damage }, id) => {
      const player = state.players[id];
      card.dataset.winner = String(winner === id);
      label.textContent = winner == null ? "EMPATE" : winner === id ? "GANADOR" : "RIVAL";
      remainingStocks.textContent = player.stocks;
      damage.textContent = `${player.damage}%`;
    });
    round.textContent = winner == null ? "EMPATE" : `JUGADOR ${winner + 1} GANA`;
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
  stage.render(match?.players ?? [], delta);
}

render();
