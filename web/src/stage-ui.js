const stageDetails = {
  funding: { title: "DEPÓSITOS", step: 0, timed: true, description: "Revisá los aportes y esperá la confirmación de ambos en Yaci local. La aprobación de wallet no confirma un depósito." },
  preparation: { title: "PREPARACIÓN", step: 1, timed: true, description: "Elegí tu apariencia y observá en vivo la del rival. El equipamiento es cosmético y se bloquea al salir de esta etapa." },
  countdown: { title: "CUENTA REGRESIVA", step: 2, timed: true, description: "La preparación terminó. El combate comienza cuando el contador llegue a cero." },
  combat: { title: "COMBATE", step: 2, timed: false, description: "Combate activo. Usá el HUD y los controles de la arena." },
  result: { title: "RESULTADO", step: 3, timed: false, description: "La partida terminó. Revisá el resultado antes de realizar operaciones on-chain." },
  cancelled: { title: "PLAZO VENCIDO", step: 0, timed: false, description: "No se confirmaron ambos depósitos a tiempo. El combate no comenzará." },
};

export function getMatchStage(match) {
  if (!match) return null;
  const name = match.done ? "result" : match.phase === "cancelled" ? "cancelled" : ["funding", "preparation", "countdown"].includes(match.phase) ? match.phase : "combat";
  return { name, onchain: match.mode === "onchain", ...stageDetails[name] };
}
