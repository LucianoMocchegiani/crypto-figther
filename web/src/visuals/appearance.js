export const WARDROBE = Object.freeze({
  body: Object.freeze([
    Object.freeze({ id: "masculine", label: "Masculino" }),
    Object.freeze({ id: "feminine", label: "Femenino" }),
  ]),
  head: Object.freeze([
    Object.freeze({ id: "crest", label: "Cresta" }),
    Object.freeze({ id: "horns", label: "Cuernos" }),
    Object.freeze({ id: null, label: "Sin adorno" }),
  ]),
  torso: Object.freeze([
    Object.freeze({ id: "tunic", label: "Túnica" }),
    Object.freeze({ id: "jacket", label: "Chaqueta" }),
    Object.freeze({ id: null, label: "Sin prenda" }),
  ]),
  legs: Object.freeze([
    Object.freeze({ id: "pants", label: "Pantalón" }),
    Object.freeze({ id: "greaves", label: "Grebas" }),
    Object.freeze({ id: null, label: "Sin prenda" }),
  ]),
  accessory: Object.freeze([
    Object.freeze({ id: "cape", label: "Capa" }),
    Object.freeze({ id: "wings", label: "Alas" }),
    Object.freeze({ id: "pauldron", label: "Hombrera" }),
    Object.freeze({ id: null, label: "Sin accesorio" }),
  ]),
  weapon: Object.freeze([
    Object.freeze({ id: "sunblade", label: "Espada solar" }),
    Object.freeze({ id: null, label: "Arma base" }),
  ]),
  jewelry: Object.freeze([
    Object.freeze({ id: "moon-pendant", label: "Colgante lunar" }),
    Object.freeze({ id: null, label: "Sin joyería" }),
  ]),
});

export const DEFAULT_LOADOUT = Object.freeze({
  version: 1,
  body: "masculine",
  head: "crest",
  torso: "tunic",
  legs: "pants",
  accessory: "cape",
  weapon: null,
  jewelry: null,
});

const STORAGE_KEY = "crypto-fighter.appearance";
const validId = (slot, id) => WARDROBE[slot].some((item) => item.id === id);

export function normalizeLoadout(value) {
  if (typeof value === "string") {
    value = { head: value === "ember" ? "horns" : value === "sky" ? "crest" : value };
  }
  if (!value || typeof value !== "object" || Array.isArray(value)) return { ...DEFAULT_LOADOUT };
  return {
    version: 1,
    ...Object.fromEntries(Object.keys(WARDROBE).map((slot) => [
      slot,
      validId(slot, value[slot]) ? value[slot] : DEFAULT_LOADOUT[slot],
    ])),
  };
}

function readLoadout() {
  try {
    const stored = localStorage.getItem(STORAGE_KEY);
    if (!stored) return { ...DEFAULT_LOADOUT };
    try { return normalizeLoadout(JSON.parse(stored)); } catch { return normalizeLoadout(stored); }
  } catch {
    return { ...DEFAULT_LOADOUT };
  }
}

export function createAppearanceSelector(fighters, root = document.querySelector("#wardrobe"), preview = null) {
  let selected = readLoadout();
  let player = null;
  let locked = false;
  const controls = [...root.querySelectorAll("[data-wardrobe-slot]")];
  const apply = () => {
    controls.forEach((control) => { control.value = selected[control.dataset.wardrobeSlot] ?? ""; });
    fighters[player]?.setLoadout(selected);
    preview?.setLoadout(selected);
  };
  root.addEventListener("change", (event) => {
    const control = event.target.closest("[data-wardrobe-slot]");
    const slot = control?.dataset.wardrobeSlot;
    if (!control || !root.contains(control) || !WARDROBE[slot]) return;
    selected = normalizeLoadout({ ...selected, [slot]: control.value === "" ? null : control.value });
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(selected)); } catch { /* Keep the choice for this session. */ }
    apply();
  });
  root.querySelector("[data-reset-loadout]")?.addEventListener("click", () => {
    selected = { ...DEFAULT_LOADOUT };
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(selected)); } catch { /* Keep the choice for this session. */ }
    apply();
  });
  const resetButton = root.querySelector("[data-reset-loadout]");
  apply();

  return {
    setPlayer(id) {
      player = Number.isInteger(id) && id >= 0 && id < fighters.length ? id : null;
      apply();
    },
    getLoadout() { return { ...selected }; },
    setLoadout(value) {
      selected = normalizeLoadout(value);
      apply();
      try { localStorage.setItem(STORAGE_KEY, JSON.stringify(selected)); } catch { /* Keep the choice for this session. */ }
    },
    setLocked(value) {
      if (locked === value) return;
      locked = value;
      controls.forEach((control) => { control.disabled = locked; });
      if (resetButton) resetButton.disabled = locked;
    },
  };
}
