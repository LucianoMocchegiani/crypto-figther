import { LOAN_RULES, liquidateLoan, loanDebt, openLoan, repayLoan } from "../../simulation/loans.mjs";
import { acceptPreprodLoanOffer, cancelLendingOffer, fetchPreprodLoanOffers, lendingOperationsStatus, submitLendingOffer } from "./onchain.js";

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

export function parseOfferTerms(fields, now = Date.now()) {
  const principal = parseUnits(String(fields.get("principal")));
  const repayment = parseUnits(String(fields.get("repayment")));
  const days = Number(fields.get("duration"));
  if (principal <= 0n) throw new RangeError("El préstamo debe ser mayor que cero.");
  if (repayment < principal) throw new RangeError("La devolución total no puede ser menor que el importe prestado.");
  if (!Number.isSafeInteger(days) || days < 1 || days > 365) throw new RangeError("El plazo debe ser de 1 a 365 días.");
  const dueAt = now + days * 86_400_000;
  if (!Number.isSafeInteger(dueAt)) throw new RangeError("La fecha de vencimiento no es válida.");
  return { principal, repayment, dueAt };
}

// Matches the on-chain `origination_fee_bps = 100` the borrower pays on top of the principal.
export const originationFee = (principal) => principal / 100n;

/** Turns the Mesh coin-selection / ledger errors into something a borrower can act on. */
export function describeLendingError(error, principal) {
  const text = String(error?.message ?? error);
  const missing = /(\d+) of [0-9a-f]{56,} are missing: the transaction takes (\d+), and (\d+) are available/.exec(text);
  if (missing) {
    const shortfall = BigInt(missing[2]) - BigInt(missing[3]);
    const fee = principal === undefined ? "" : ` (1 % del principal: ${formatUnits(originationFee(principal))})`;
    return `Faltan ${formatUnits(shortfall)} stablecoin para el fee de originación${fee}, que se paga con saldo propio además del colateral. Enviá al menos ${formatUnits(shortfall)} a esta wallet y reintentá.`;
  }
  if (/ledger refused|refused the transaction|CoinSelection/.test(text)) {
    return "El ledger rechazó la transacción: probablemente la wallet reusó UTxOs ya gastados o un precio vencido. Recargá la página, hacé clic una sola vez y esperá a que la transacción entre antes de reintentar.";
  }
  return text;
}

const shortAddress = (address) => `${address.slice(0, 12)}…${address.slice(-8)}`;

function renderOffers(list, offers, { lender, ready, busy, onCancel, onAccept }) {
  list.replaceChildren();
  if (!offers.length) {
    const empty = document.createElement("p");
    empty.className = "activity-empty";
    empty.textContent = lender ? "Esta wallet todavía no tiene ofertas vigentes." : "No se encontraron ofertas vigentes en Cardano Preprod.";
    list.append(empty);
    return;
  }
  for (const offer of offers) {
    const card = document.createElement("article");
    card.className = "loan-offer";
    const title = document.createElement("h3");
    const own = lender && offer.lender === lender;
    title.textContent = own ? "Tu oferta" : `Prestamista ${shortAddress(offer.lender)}`;
    const terms = document.createElement("p");
    terms.textContent = `${formatUnits(offer.principal)} stablecoin · devolución total ${formatUnits(offer.repayment)} stablecoin`;
    const expiry = document.createElement("p");
    expiry.textContent = `Vence ${new Date(offer.dueAt).toLocaleString()} · tx ${shortAddress(offer.utxo.input.txHash)}`;
    card.append(title, terms, expiry);
    if (own) {
      const cancel = document.createElement("button");
      cancel.type = "button";
      cancel.className = "text-button";
      cancel.disabled = !ready || busy;
      cancel.textContent = "Cancelar oferta y recuperar fondos";
      cancel.title = ready ? "Retira la oferta; recuperás el principal y la reserva ADA, y la wallet paga el fee de red aparte." : "Falta completar la configuración de lending para habilitar transacciones.";
      cancel.addEventListener("click", () => onCancel(offer, cancel));
      card.append(cancel);
    } else if (onAccept) {
      const collateral = document.createElement("input");
      collateral.type = "number";
      collateral.min = "0.000001";
      collateral.step = "0.000001";
      collateral.value = "100";
      collateral.placeholder = "Colateral en ADA";
      collateral.setAttribute("aria-label", "Colateral en ADA para aceptar la oferta");
      const accept = document.createElement("button");
      accept.type = "button";
      accept.className = "text-button";
      accept.disabled = !ready || busy;
      accept.textContent = "Aceptar oferta";
      accept.title = "El oráculo co-firma la apertura; tu wallet firma y envía la transacción.";
      accept.addEventListener("click", () => onAccept(offer, collateral.value, accept));
      const costs = document.createElement("p");
      costs.className = "activity-chain-note";
      costs.textContent = `Al aceptar: recibís ${formatUnits(offer.principal)} stablecoin y pagás ${formatUnits(originationFee(offer.principal))} stablecoin de fee de originación (1 %) con saldo propio, además del colateral en ADA y del fee de red.`;
      card.append(collateral, accept, costs);
    }
    list.append(card);
  }
}

export function createLendingUI(root, {
  getWallet = () => null,
  onConnectWallet = () => {},
  loadOffers = fetchPreprodLoanOffers,
  createOffer = submitLendingOffer,
  cancelOffer = cancelLendingOffer,
  acceptOffer = acceptPreprodLoanOffer,
  getSetupStatus = lendingOperationsStatus,
  confirmAction = (message) => window.confirm(message),
} = {}) {
  const form = root.querySelector("#loan-open-form");
  const offerForm = root.querySelector("#loan-create-offer-form");
  const priceInput = root.querySelector("#loan-price");
  const priceAgeInput = root.querySelector("#loan-price-age");
  const repaymentInput = root.querySelector("#loan-repayment");
  const message = root.querySelector("#loan-message");
  const offerMessage = root.querySelector("#loan-create-message");
  const offerList = root.querySelector("#loan-offers");
  const offersStatus = root.querySelector("#loan-offers-status");
  const setupStatus = root.querySelector("#loan-setup-status");
  const walletStatus = root.querySelector("#loan-wallet-status");
  const connectButton = root.querySelector("#loan-wallet-connect");
  const refreshButton = root.querySelector("#loan-refresh-offers");
  let loan = null;
  let busy = false;

  const setup = () => getSetupStatus();
  const syncWallet = () => {
    const wallet = getWallet();
    const operations = setup();
    connectButton.textContent = wallet ? `${wallet.name} conectada` : "Conectar wallet existente";
    connectButton.disabled = Boolean(wallet);
    walletStatus.textContent = !wallet
      ? "La lista es pública; conectá la wallet CIP-30 que financiará las ofertas."
      : wallet.networkId === 0
        ? `${wallet.name} conectada. Antes de firmar se verifican fondos y red contra Preprod.`
        : `${wallet.name} está en mainnet; el mercado opera solo en Preprod.`;
    setupStatus.textContent = operations.stableUnit ? `${operations.message} Activo stablecoin (policy + nombre en hex): ${operations.stableUnit}.` : operations.message;
    offerForm.querySelector("button[type=submit]").disabled = busy || !wallet || wallet.networkId !== 0 || !operations.ready;
    void refreshOffers();
  };

  const refreshOffers = async () => {
    refreshButton.disabled = true;
    offersStatus.textContent = "Consultando ofertas en Cardano Preprod…";
    try {
      const offers = await loadOffers();
      const wallet = getWallet();
      const lender = wallet?.api ? await wallet.api.getChangeAddress() : null;
      renderOffers(offerList, offers, {
        lender,
        ready: setup().ready && wallet?.networkId === 0,
        busy,
        onAccept: async (offer, collateralText, button) => {
          if (busy || !wallet?.api || wallet.networkId !== 0) {
            offerMessage.textContent = "Conectá una wallet testnet para aceptar la oferta.";
            return;
          }
          let collateral;
          try { collateral = parseUnits(collateralText, 6); }
          catch { offerMessage.textContent = "Revisá el colateral: número positivo en ADA (hasta 6 decimales)."; return; }
          if (collateral <= 0n) { offerMessage.textContent = "El colateral debe ser positivo."; return; }
          if (!confirmAction(`Aceptar la oferta: recibís ${formatUnits(offer.principal)} stablecoin y bloqueás ${formatUnits(collateral)} ADA de colateral. La devolución total es ${formatUnits(offer.repayment)} stablecoin. Pagás ${formatUnits(originationFee(offer.principal))} stablecoin de fee de originación (1 %) con saldo propio, además del fee de red. El oráculo co-firma la apertura; tu wallet firma el resto.`)) return;
          busy = true;
          button.disabled = true;
          button.setAttribute("aria-busy", "true");
          offerMessage.textContent = "Pidiendo la co-firma del oráculo… después tu wallet firma y la red la envía. No hace falta otro clic.";
          try {
            const txHash = await acceptOffer(wallet.api, offer.utxo, collateral);
            offerMessage.textContent = `Oferta aceptada · tx ${txHash}. El préstamo se mostrará cuando Preprod lo confirme.`;
          } catch (error) {
            offerMessage.textContent = `No se pudo aceptar la oferta: ${describeLendingError(error, offer.principal)}`;
          } finally {
            busy = false;
            syncWalletControls();
            void refreshOffers();
          }
        },
        onCancel: async (offer, button) => {
          if (busy || !wallet?.api || wallet.networkId !== 0) {
            offerMessage.textContent = "Conectá una wallet testnet para cancelar tu oferta.";
            return;
          }
          if (!confirmAction(`Cancelar ${formatUnits(offer.principal)} del activo ${setup().stableUnit}. Recuperás el principal y la reserva de 2 ADA; la wallet paga el fee de red aparte.`)) return;
          busy = true;
          button.disabled = true;
          button.setAttribute("aria-busy", "true");
          offerMessage.textContent = "Esperando la firma de la wallet… después la red la envía. No hace falta otro clic.";
          try {
            const txHash = await cancelOffer(wallet.api, offer.utxo);
            offerMessage.textContent = `Cancelación enviada · tx ${txHash}. La devolución queda sujeta a confirmación en Preprod.`;
          } catch (error) {
            offerMessage.textContent = `No se pudo cancelar: ${describeLendingError(error)}`;
          } finally {
            busy = false;
            syncWalletControls();
            void refreshOffers();
          }
        },
      });
      offersStatus.textContent = `${offers.length} oferta${offers.length === 1 ? "" : "s"} vigente${offers.length === 1 ? "" : "s"} en Preprod.`;
    } catch (error) {
      offerList.replaceChildren();
      offersStatus.textContent = `No se pudieron consultar ofertas: ${error.message}`;
    } finally {
      refreshButton.disabled = false;
    }
  };

  const syncWalletControls = () => {
    const wallet = getWallet();
    offerForm.querySelector("button[type=submit]").disabled = busy || !wallet || wallet.networkId !== 0 || !setup().ready;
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
    root.querySelector("#loan-state").textContent = loan ? loan.status === "open" ? "Abierto · simulación" : loan.status === "repaid" ? "Pagado · simulación" : "Liquidado · simulación" : "Sin préstamo";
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
  offerForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    const wallet = getWallet();
    if (!wallet?.api || wallet.networkId !== 0) {
      offerMessage.textContent = "Conectá una wallet CIP-30 testnet antes de publicar una oferta.";
      return;
    }
    let terms;
    try { terms = parseOfferTerms(new FormData(offerForm)); }
    catch (error) { offerMessage.textContent = `Revisá los términos: ${error.message}`; return; }
    if (!setup().ready) { offerMessage.textContent = setup().message; return; }
    if (!confirmAction(`Publicar oferta: ${formatUnits(terms.principal)} del activo ${setup().stableUnit}; devolución total ${formatUnits(terms.repayment)} de ese mismo activo. Se bloquean principal + reserva de 2 ADA; el fee de red se paga aparte.`)) return;
    busy = true;
    syncWalletControls();
    const submitButton = offerForm.querySelector("button[type=submit]");
    submitButton.setAttribute("aria-busy", "true");
    offerMessage.textContent = "Esperando la firma de la wallet… después la red la envía. No hace falta otro clic.";
    try {
      const txHash = await createOffer(wallet.api, terms);
      offerMessage.textContent = `Oferta enviada · tx ${txHash}. Se mostrará cuando Preprod confirme e indexe la transacción.`;
    } catch (error) {
      offerMessage.textContent = `No se pudo publicar la oferta: ${describeLendingError(error)}`;
    } finally {
      busy = false;
      submitButton.setAttribute("aria-busy", "false");
      syncWalletControls();
      void refreshOffers();
    }
  });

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
      message.textContent = "Préstamo simulado. Los valores son ilustrativos; no se enviaron activos ni transacciones.";
    } catch (error) {
      message.textContent = `No se pudo abrir: ${error.message}`;
    }
    render();
  });

  root.querySelector("#loan-repay").addEventListener("click", () => {
    try {
      const result = repayLoan(loan, parseUnits(repaymentInput.value), Math.floor(Date.now() / 1000));
      message.textContent = result.status === "repaid" ? `Simulación completada. Se devolverían ${formatUnits(result.adaReturned)} ADA.` : `Pago simulado: ${formatUnits(result.stablePaid)} stablecoin; deuda restante ${formatUnits(result.debtRemaining)}.`;
    } catch (error) { message.textContent = `No se pudo pagar: ${error.message}`; }
    render();
  });

  root.querySelector("#loan-repay-all").addEventListener("click", () => {
    try {
      const now = Math.floor(Date.now() / 1000);
      const result = repayLoan(loan, loanDebt(loan, now), now);
      message.textContent = `Simulación completada. Se devolverían ${formatUnits(result.adaReturned)} ADA.`;
    } catch (error) { message.textContent = `No se pudo pagar: ${error.message}`; }
    render();
  });

  root.querySelector("#loan-liquidate").addEventListener("click", () => {
    try {
      const now = Math.floor(Date.now() / 1000);
      const result = liquidateLoan(loan, { price: quote(now), now });
      message.textContent = result.kind === "partial"
        ? `Liquidación parcial simulada: se pagarían ${formatUnits(result.stablePaid)} stablecoin y se recibirían ${formatUnits(result.adaToLiquidator)} ADA.`
        : `Liquidación total simulada: ${formatUnits(result.stablePaid)} stablecoin recuperada; ${formatUnits(result.adaToLiquidator)} ADA recibidas; pérdida del prestamista ${formatUnits(result.lenderLoss)} stablecoin.`;
    } catch (error) { message.textContent = `No se pudo liquidar: ${error.message}`; }
    render();
  });

  root.querySelectorAll("#loan-price, #loan-price-age").forEach((input) => input.addEventListener("input", render));
  render();
  syncWallet();
  return { refreshOffers, syncWallet };
}
