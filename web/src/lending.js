import { LOAN_RULES, liquidateLoan, loanDebt, openLoan, repayLoan } from "../../simulation/loans.mjs";
import { fetchPreprodLoanOffers } from "./onchain.js";

export function parseUnits(value, precision = 6) {
  if (typeof value !== "string" || !Number.isInteger(precision) || precision < 0 || precision > 18) throw new TypeError("invalid amount");
  const match = new RegExp(`^(0|[1-9]\\d*)(?:\\.(\\d{1,${precision}}))?$`).exec(value.trim());
  if (!match) throw new RangeError(`use a non-negative number with at most ${precision} decimals`);
  const scale = 10n ** BigInt(precision);
  return BigInt(match[1]) * scale + BigInt((match[2] || "").padEnd(precision, "0") || "0");
}

export function formatUnits(value, precision = 6) {
  const scale = 10n ** BigInt(precision);
  const whole = value / scale;
  const fraction = String(value % scale).padStart(precision, "0").replace(/0+$/, "");
  return fraction ? `${whole}.${fraction}` : String(whole);
}

const shortAddress = (address) => `${address.slice(0, 12)}…${address.slice(-8)}`;

function renderOffers(list, offers) {
  list.replaceChildren();
  if (!offers.length) {
    const empty = document.createElement("p");
    empty.className = "activity-empty";
    empty.textContent = "No hay ofertas vigentes en el validator configurado de Preprod.";
    list.append(empty);
    return;
  }
  for (const { lender, principal, repayment, dueAt, utxo } of offers) {
    const card = document.createElement("article");
    card.className = "loan-offer";
    const title = document.createElement("h3");
    title.textContent = `Prestamista ${shortAddress(lender)}`;
    const terms = document.createElement("p");
    terms.textContent = `${formatUnits(principal)} stablecoin · devolución total ${formatUnits(repayment)} stablecoin`;
    const expiry = document.createElement("p");
    expiry.textContent = `Vence ${new Date(dueAt).toLocaleString()} · tx ${shortAddress(utxo.input.txHash)}`;
    const take = document.createElement("button");
    take.type = "button";
    take.className = "text-button";
    take.disabled = true;
    take.textContent = "Tomar oferta · bloqueado";
    take.title = "La apertura sigue requiriendo una firma de publisher y el precio no está autenticado en cadena.";
    card.append(title, terms, expiry, take);
    list.append(card);
  }
}

export function createLendingUI(root, { getWallet = () => null, onConnectWallet = () => {}, loadOffers = fetchPreprodLoanOffers } = {}) {
  const form = root.querySelector("#loan-open-form");
  const priceInput = root.querySelector("#loan-price");
  const priceAgeInput = root.querySelector("#loan-price-age");
  const repaymentInput = root.querySelector("#loan-repayment");
  const message = root.querySelector("#loan-message");
  const offerList = root.querySelector("#loan-offers");
  const offersStatus = root.querySelector("#loan-offers-status");
  const walletStatus = root.querySelector("#loan-wallet-status");
  const connectButton = root.querySelector("#loan-wallet-connect");
  const refreshButton = root.querySelector("#loan-refresh-offers");
  let loan = null;

  const syncWallet = () => {
    const wallet = getWallet();
    connectButton.textContent = wallet ? `${wallet.name} conectada` : "Conectar wallet existente";
    connectButton.disabled = Boolean(wallet);
    walletStatus.textContent = !wallet
      ? "La lista es pública; conectá la misma wallet CIP-30 del juego para preparar futuras acciones."
      : wallet.networkId === 0
        ? `${wallet.name} conectada. CIP-30 informa testnet, pero no distingue Preprod, Preview ni Yaci.`
        : `${wallet.name} está en mainnet; el mercado solo lee Preprod.`;
  };

  const refreshOffers = async () => {
    refreshButton.disabled = true;
    offersStatus.textContent = "Consultando ofertas en Cardano Preprod…";
    try {
      const offers = await loadOffers();
      renderOffers(offerList, offers);
      offersStatus.textContent = `${offers.length} oferta${offers.length === 1 ? "" : "s"} vigente${offers.length === 1 ? "" : "s"} en Preprod.`;
    } catch (error) {
      offerList.replaceChildren();
      offersStatus.textContent = `No se pudieron consultar ofertas: ${error.message}`;
    } finally {
      refreshButton.disabled = false;
    }
  };

  const quote = (now) => {
    const ageMinutes = Number(priceAgeInput.value);
    if (!Number.isSafeInteger(ageMinutes) || ageMinutes < 0) throw new RangeError("La antigüedad debe ser un número entero de minutos.");
    return { stableUnitsPerAda: parseUnits(priceInput.value), observedAt: now - ageMinutes * 60 };
  };

  const render = () => {
    const open = loan?.status === "open";
    const now = Math.floor(Date.now() / 1000);
    const debt = open ? loanDebt(loan, now) : 0n;
    root.querySelector("#loan-state").textContent = loan ? loan.status === "open" ? "Abierto · local" : loan.status === "repaid" ? "Pagado · local" : "Liquidado · local" : "Sin préstamo";
    root.querySelector("#loan-debt").textContent = open ? `${formatUnits(debt)} stablecoin` : "—";
    root.querySelector("#loan-collateral").textContent = open ? `${formatUnits(loan.collateralLovelace)} ADA` : "—";
    let ltv = "—";
    if (open) {
      try {
        const value = loan.collateralLovelace * parseUnits(priceInput.value) / LOAN_RULES.lovelacePerAda;
        ltv = value ? `${formatUnits(debt * 10_000n / value, 2)}%` : "—";
      } catch { /* Leave the estimate blank while the editable quote is invalid. */ }
    }
    root.querySelector("#loan-ltv").textContent = ltv;
    form.querySelector("button[type=submit]").disabled = open;
    root.querySelector("#loan-repay").disabled = !open;
    root.querySelector("#loan-repay-all").disabled = !open;
    root.querySelector("#loan-liquidate").disabled = !open;
  };

  connectButton.addEventListener("click", onConnectWallet);
  refreshButton.addEventListener("click", () => { void refreshOffers(); });
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    try {
      if (loan?.status === "open") throw new RangeError("Primero pagá o liquidá el préstamo abierto.");
      const now = Math.floor(Date.now() / 1000);
      const fields = new FormData(form);
      const days = Number(fields.get("duration"));
      if (!Number.isSafeInteger(days) || days < 1 || days > 365) throw new RangeError("El plazo debe ser de 1 a 365 días.");
      const interestBps = Number(parseUnits(String(fields.get("interest")), 2));
      if (interestBps > 10_000) throw new RangeError("El interés del plazo no puede superar 100%.");
      loan = openLoan({
        collateralLovelace: parseUnits(String(fields.get("collateral"))),
        principal: parseUnits(String(fields.get("principal"))),
        interestBps,
        durationSeconds: days * 86_400,
        now,
        price: quote(now),
      });
      message.textContent = "Préstamo creado solo en memoria. ADA y stablecoin son valores ficticios; nada se envió a una wallet.";
    } catch (error) {
      message.textContent = `No se pudo abrir: ${error.message}`;
    }
    render();
  });

  root.querySelector("#loan-repay").addEventListener("click", () => {
    try {
      const result = repayLoan(loan, parseUnits(repaymentInput.value), Math.floor(Date.now() / 1000));
      message.textContent = result.status === "repaid" ? `Préstamo pagado. Se devolverían ${formatUnits(result.adaReturned)} ADA en el modelo.` : `Pago simulado: ${formatUnits(result.stablePaid)} stablecoin; deuda restante ${formatUnits(result.debtRemaining)}.`;
    } catch (error) { message.textContent = `No se pudo pagar: ${error.message}`; }
    render();
  });

  root.querySelector("#loan-repay-all").addEventListener("click", () => {
    try {
      const now = Math.floor(Date.now() / 1000);
      const result = repayLoan(loan, loanDebt(loan, now), now);
      message.textContent = `Préstamo pagado. Se devolverían ${formatUnits(result.adaReturned)} ADA en el modelo.`;
    } catch (error) { message.textContent = `No se pudo pagar: ${error.message}`; }
    render();
  });

  root.querySelector("#loan-liquidate").addEventListener("click", () => {
    try {
      const now = Math.floor(Date.now() / 1000);
      const result = liquidateLoan(loan, { price: quote(now), now });
      message.textContent = result.kind === "partial"
        ? `Liquidación parcial simulada: el liquidador pagaría ${formatUnits(result.stablePaid)} stablecoin y recibiría ${formatUnits(result.adaToLiquidator)} ADA.`
        : `Liquidación total simulada: ${formatUnits(result.stablePaid)} stablecoin recuperada; ${formatUnits(result.adaToLiquidator)} ADA al liquidador; pérdida del prestamista ${formatUnits(result.lenderLoss)} stablecoin.`;
    } catch (error) { message.textContent = `No se pudo liquidar: ${error.message}`; }
    render();
  });

  root.querySelectorAll("#loan-price, #loan-price-age").forEach((input) => input.addEventListener("input", render));
  render();
  return { refreshOffers, syncWallet };
}
