import { DEFAULT_LOADOUT } from "./visuals/appearance.js";
import { createLendingUI } from "./lending.js";

export const HISTORY_KEY = "crypto-fighter.activity";
const armorItems = {
  "armor-guardian": { head: "crest", torso: "tunic", legs: "pants", label: "Armadura del guardián" },
  "armor-scout": { head: "horns", torso: "jacket", legs: "greaves", label: "Armadura exploradora" },
  "armor-vanguard": { head: "crest", torso: "jacket", legs: "greaves", label: "Armadura de vanguardia" },
};
const itemSlots = {
  ...Object.fromEntries(Object.keys(armorItems).map((id) => [id, "armor"])),
  cape: "cape", wings: "cape", "sunblade": "weapon", "moon-pendant": "jewelry",
};
const slotLabels = { armor: "armadura completa", cape: "capa o alas", weapon: "artefacto (arma)", jewelry: "joyería" };
const safeNumber = (value) => Number.isFinite(value) && value >= 0 ? value : 0;

export function getEquipped(loadout) {
  return {
    armor: Object.keys(armorItems).find((id) => ["head", "torso", "legs"].every((slot) => loadout[slot] === armorItems[id][slot])) || null,
    cape: ["cape", "wings"].includes(loadout.accessory) ? loadout.accessory : null,
    weapon: loadout.weapon,
    jewelry: loadout.jewelry,
  };
}

export function equipItem(loadout, slot, itemId) {
  if (itemSlots[itemId] !== slot) return null;
  if (slot === "armor") {
    const { label, ...appearance } = armorItems[itemId];
    return { ...loadout, ...appearance };
  }
  if (slot === "cape" && ["cape", "wings"].includes(itemId)) return { ...loadout, accessory: itemId };
  if (slot === "weapon" && itemId === "sunblade") return { ...loadout, weapon: itemId };
  if (slot === "jewelry" && itemId === "moon-pendant") return { ...loadout, jewelry: itemId };
  return null;
}

export function unequipSlot(loadout, slot) {
  if (slot === "armor") return { ...loadout, head: DEFAULT_LOADOUT.head, torso: DEFAULT_LOADOUT.torso, legs: DEFAULT_LOADOUT.legs };
  if (slot === "cape") return { ...loadout, accessory: null };
  if (slot === "weapon") return { ...loadout, weapon: null };
  if (slot === "jewelry") return { ...loadout, jewelry: null };
  return null;
}

export function makeMatchRecord(match, playerId, finishedAt = Date.now()) {
  if (!match?.done || !Array.isArray(match.players) || match.players.length !== 2) return null;
  const winner = match.result?.winner;
  return {
    id: String(match.matchId || finishedAt),
    at: safeNumber(finishedAt),
    mode: match.mode === "onchain" ? "onchain" : "casual",
    outcome: winner == null ? "draw" : winner === playerId ? "win" : "loss",
    duration: Math.floor(safeNumber(match.tick) / 60),
    players: match.players.map((player) => ({ stocks: safeNumber(player.stocks), damage: safeNumber(player.damage) })),
  };
}

export function readMatchHistory(storage) {
  try {
    const parsed = JSON.parse((storage ?? globalThis.localStorage).getItem(HISTORY_KEY) || "[]");
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((entry) => entry && typeof entry.id === "string" && Number.isFinite(entry.at) && Number.isFinite(entry.duration) && entry.duration >= 0 && ["casual", "onchain"].includes(entry.mode) && ["win", "loss", "draw"].includes(entry.outcome) && Array.isArray(entry.players) && entry.players.length === 2 && entry.players.every((player) => player && Number.isFinite(player.stocks) && player.stocks >= 0 && Number.isFinite(player.damage) && player.damage >= 0)).slice(0, 50);
  } catch {
    return [];
  }
}

export function saveMatchRecord(record, storage) {
  if (!record) return false;
  try {
    const target = storage ?? globalThis.localStorage;
    target.setItem(HISTORY_KEY, JSON.stringify([record, ...readMatchHistory(target).filter((entry) => entry.id !== record.id)].slice(0, 50)));
    return true;
  } catch {
    return false;
  }
}

export function createHubUI({ appearance, onLoadoutChange = () => {}, getWallet, onConnectWallet }) {
  const nav = document.querySelector("#hub-nav");
  const panels = [...document.querySelectorAll("[data-view-panel]")];
  const wardrobe = document.querySelector("#wardrobe");
  const inventory = wardrobe.querySelector(".inventory-grid");
  const message = document.querySelector("#equipment-message");
  const activityList = document.querySelector("#activity-list");
  const lendingUI = createLendingUI(document.querySelector('[data-view-panel="lending"]'), { getWallet, onConnectWallet });
  let selectedItem = null;
  let locked = false;
  let activeView = "play";

  const renderEquipment = () => {
    const equipped = getEquipped(appearance.getLoadout());
    for (const slot of wardrobe.querySelectorAll("[data-equipment-slot]")) {
      const name = slot.dataset.equipmentSlot;
      const label = slot.querySelector("[data-equipped-label]");
      const item = equipped[name];
      slot.draggable = Boolean(item) && !locked;
      slot.dataset.equipped = item || "";
      slot.classList.toggle("is-equipped", Boolean(item));
      slot.classList.toggle("is-compatible", selectedItem && itemSlots[selectedItem] === name);
      slot.setAttribute("aria-label", `${slot.querySelector("strong").textContent}. ${label.textContent}${item ? ". Arrastrá al inventario para desequipar" : ""}`);
    }
    inventory.querySelectorAll("[data-item-id]").forEach((item) => {
      const id = item.dataset.itemId;
      const isEquipped = Object.values(equipped).includes(id);
      item.hidden = false;
      item.disabled = locked;
      item.querySelector("[data-item-state]").textContent = isEquipped ? "Equipado" : "Disponible";
      item.classList.toggle("is-equipped", isEquipped);
      item.setAttribute("aria-pressed", String(id === selectedItem));
      item.classList.toggle("is-selected", id === selectedItem);
      item.draggable = !locked;
    });
    wardrobe.querySelector('[data-wardrobe-slot="body"]').disabled = locked;
    wardrobe.querySelector("[data-reset-loadout]").disabled = locked;
    const labels = { cape: "Capa del guardián", wings: "Alas del vendaval", sunblade: "Espada solar", "moon-pendant": "Colgante lunar" };
    for (const [slot, item] of Object.entries(equipped)) {
      const label = wardrobe.querySelector(`[data-equipped-label='${slot}']`);
      if (label) label.textContent = item ? (slot === "armor" ? armorItems[item].label : labels[item]) : "Vacío";
    }
    message.textContent = selectedItem
      ? `Objeto seleccionado. Elegí el slot resaltado de ${slotLabels[itemSlots[selectedItem]]}.`
      : "Objetos cosméticos gratuitos. Tu apariencia se comparte al entrar a una partida; no acredita propiedad de NFT.";
  };

  const setView = (view) => {
    if (!panels.some((panel) => panel.dataset.viewPanel === view)) return;
    activeView = view;
    panels.forEach((panel) => { panel.hidden = panel.dataset.viewPanel !== view; });
    nav.querySelectorAll("[data-view]").forEach((button) => {
      if (button.dataset.view === view) button.setAttribute("aria-current", "page");
      else button.removeAttribute("aria-current");
    });
    if (view === "activity") renderActivity();
  };

  const renderActivity = () => {
    const records = readMatchHistory();
    activityList.replaceChildren();
    if (!records.length) {
      const empty = document.createElement("p");
      empty.className = "activity-empty";
      empty.textContent = "No hay partidas finalizadas en el historial de este dispositivo.";
      activityList.append(empty);
      return;
    }
    for (const record of records) {
      const card = document.createElement("article");
      card.className = "activity-entry";
      const title = document.createElement("h2");
      title.textContent = record.outcome === "win" ? "Victoria" : record.outcome === "loss" ? "Derrota" : "Empate";
      const meta = document.createElement("p");
      meta.textContent = `${new Date(record.at).toLocaleString()} · ${record.mode === "onchain" ? "On-chain · Yaci local · reportado por la sala" : "Casual · reportado por la sala"}`;
      const detail = document.createElement("p");
      detail.textContent = `Duración aprox. ${Math.floor(record.duration / 60)}:${String(record.duration % 60).padStart(2, "0")} · stocks: ${record.players.map((player) => player.stocks).join("–")} · daño: ${record.players.map((player) => `${player.damage}%`).join("–")}`;
      card.append(title, meta, detail);
      activityList.append(card);
    }
  };

  const applyItem = (slot, itemId) => {
    if (locked) return;
    const next = equipItem(appearance.getLoadout(), slot, itemId);
    if (!next) {
      message.textContent = "Ese objeto no es compatible con este espacio; el equipamiento no cambió.";
      return;
    }
    appearance.setLoadout(next);
    selectedItem = null;
    renderEquipment();
    onLoadoutChange();
  };

  nav.addEventListener("click", (event) => {
    const button = event.target.closest("[data-view]");
    if (button) setView(button.dataset.view);
  });
  document.querySelectorAll("[data-go-view]").forEach((button) => button.addEventListener("click", () => setView(button.dataset.goView)));
  inventory.addEventListener("click", (event) => {
    const item = event.target.closest("[data-item-id]");
    if (!item || item.disabled) return;
    selectedItem = selectedItem === item.dataset.itemId ? null : item.dataset.itemId;
    renderEquipment();
    if (selectedItem) message.textContent = `Seleccionado: ${item.querySelector("strong").textContent}. Elegí el slot compatible.`;
  });
  wardrobe.addEventListener("click", (event) => {
    const slot = event.target.closest("[data-equipment-slot]");
    if (slot && selectedItem) applyItem(slot.dataset.equipmentSlot, selectedItem);
    else if (slot?.dataset.equipped && !locked) {
      const next = unequipSlot(appearance.getLoadout(), slot.dataset.equipmentSlot);
      if (next) {
        appearance.setLoadout(next);
        renderEquipment();
        onLoadoutChange();
        message.textContent = "Objeto retirado y devuelto al inventario.";
      }
    }
    if (event.target.closest("[data-reset-loadout]") && !locked) {
      selectedItem = null;
      renderEquipment();
      onLoadoutChange();
    }
    if (event.target.matches('[data-wardrobe-slot="body"]')) renderEquipment();
  });
  wardrobe.addEventListener("dragstart", (event) => {
    const item = event.target.closest("[data-item-id], [data-equipment-slot]");
    if (!item || locked) return;
    const payload = item.dataset.itemId ? item.dataset.itemId : `unequip:${item.dataset.equipmentSlot}`;
    if (payload.startsWith("unequip:") && !item.dataset.equipped) { event.preventDefault(); return; }
    event.dataTransfer.setData("text/plain", payload);
    event.dataTransfer.effectAllowed = "move";
  });
  wardrobe.addEventListener("dragover", (event) => {
    if (event.target.closest("[data-equipment-slot], .inventory-grid")) event.preventDefault();
  });
  wardrobe.addEventListener("drop", (event) => {
    const target = event.target.closest("[data-equipment-slot], .inventory-grid");
    if (!target || locked) return;
    event.preventDefault();
    const payload = event.dataTransfer.getData("text/plain");
    if (target.matches(".inventory-grid") && payload.startsWith("unequip:")) {
      const slot = payload.slice("unequip:".length);
      const next = unequipSlot(appearance.getLoadout(), slot);
      if (next) { appearance.setLoadout(next); renderEquipment(); onLoadoutChange(); }
      return;
    }
    if (target.matches("[data-equipment-slot]") && !payload.startsWith("unequip:")) applyItem(target.dataset.equipmentSlot, payload);
  });
  renderEquipment();
  setView(activeView);
  document.querySelector("#clear-activity").addEventListener("click", () => {
    if (!readMatchHistory().length || !window.confirm("¿Borrar el historial local de partidas de este dispositivo?")) return;
    try { localStorage.removeItem(HISTORY_KEY); } catch { /* The browser may block local storage. */ }
    renderActivity();
  });
  wardrobe.addEventListener("change", (event) => {
    if (event.target.matches('[data-wardrobe-slot="body"]')) renderEquipment();
  });

  return {
    setView,
    syncWallet: lendingUI.syncWallet,
    enterMatch() { nav.hidden = true; panels.forEach((panel) => { panel.hidden = true; }); },
    returnToHub() { nav.hidden = false; setView("play"); },
    setLocked(value) { locked = value; renderEquipment(); },
    recordMatch(match, playerId) {
      const record = makeMatchRecord(match, playerId);
      const saved = saveMatchRecord(record);
      if (saved) renderActivity();
      return saved;
    },
  };
}
