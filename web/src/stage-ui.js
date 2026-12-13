const stageDetails = {
  funding: { title: "DEPÓSITOS", step: 0, timed: true, description: "Revisá los aportes y esperá la confirmación de ambos en la red de prueba configurada. La aprobación de wallet no confirma un depósito." },
  preparation: { title: "PREPARACIÓN", step: 1, timed: true, description: "Revisá el equipamiento de ambos jugadores. Podés cambiar el tuyo antes de que termine esta etapa." },
  countdown: { title: "CUENTA REGRESIVA", step: 2, timed: true, description: "La preparación terminó. El combate comienza cuando el contador llegue a cero." },
  combat: { title: "COMBATE", step: 2, timed: false, description: "Combate activo. Usá el HUD y los controles de la arena." },
  result: { title: "RESULTADO", step: 3, timed: false, description: "La partida terminó. Revisá el resultado antes de realizar operaciones on-chain." },
  cancelled: { title: "PLAZO VENCIDO", step: 0, timed: false, description: "No se confirmaron ambos depósitos a tiempo. El combate no comenzará." },
};

export function canReturnToLobby(match, ownDeposit) {
  return match.done || (match.phase === "cancelled" && ownDeposit !== true);
}

export function getMatchStage(match) {
  if (!match) return null;
  const name = match.done ? "result" : match.phase === "cancelled" ? "cancelled" : ["funding", "preparation", "countdown"].includes(match.phase) ? match.phase : "combat";
  return { name, onchain: match.mode === "onchain", ...stageDetails[name] };
}
