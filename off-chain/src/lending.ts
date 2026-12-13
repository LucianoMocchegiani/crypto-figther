import {
  applyParamsToScript,
  deserializeAddress,
  deserializeDatum,
  type Data,
  guard,
  mConStr0,
  mConStr1,
  mConStr2,
  mConStr3,
  networkConfig,
  output,
  referenceInput,
  serializeAddressObj,
  pubKeyAddress,
  spend,
  TxBuilder,
  type BuiltTx,
  type NetworkInput,
  type TxWallet,
  type UTxO,
  validity,
} from "@meshsdk/core";

import { bundledBlueprint } from "./blueprint.generated.js";
import { chainTime } from "./chain.js";
import { findValidator, LANGUAGE_VERSION, type Blueprint, type GiftCardProvider, type SettingsRef } from "./contract.js";
import { findSettingsUtxo } from "./contract.js";

const RESERVE = 2_000_000n;
const MAX_PRICE_AGE_MS = 300_000;
const GRACE_MS = 86_400_000;
const BPS = 10_000n;
const LOVELACE_PER_ADA = 1_000_000n;
const LIQUIDATOR_BONUS_BPS = 1_000n;
const PARTIAL_LTV_BPS = 6_000n;
const FULL_LTV_BPS = 7_500n;
const TARGET_LTV_BPS = 5_000n;
const MAX_PARTIAL_PAYMENT_BPS = 5_000n;

type PlutusJson = { bytes?: string; int?: bigint | number | string; constructor?: bigint | number | string; fields?: PlutusJson[] };
export type LoanDatum =
  | { kind: "offer"; lender: string; principal: bigint; repayment: bigint; dueAt: number }
  | { kind: "active"; lender: string; borrower: string; debt: bigint; collateral: bigint; dueAt: number };
export type LoanPrice = { stableUnitsPerAda: bigint; observedAt: number };

const indexOf = (value: PlutusJson | undefined) => Number(value?.constructor);
const integer = (value: PlutusJson | undefined) => {
  const n = value?.int;
  if (n === undefined) throw new Error("El datum del préstamo contiene un entero inválido.");
  return BigInt(n);
};

function addressData(address: string): Data {
  const parsed = deserializeAddress(address);
  if (!parsed.pubKeyHash || parsed.scriptHash) throw new Error("El prestamista, prestatario y liquidador deben usar una wallet.");
  const payment = mConStr0([parsed.pubKeyHash]);
  const stakeHash = parsed.stakeCredentialHash || parsed.stakeScriptCredentialHash;
  const stake = stakeHash
    ? mConStr0([mConStr0([parsed.stakeScriptCredentialHash ? mConStr1([stakeHash]) : mConStr0([stakeHash])])])
    : mConStr1([]);
  return mConStr0([payment, stake]);
}

function addressFromData(value: PlutusJson | undefined, networkId: number): string {
  if (indexOf(value) !== 0 || value?.fields?.length !== 2) throw new Error("El datum del préstamo contiene una dirección inválida.");
  const [payment, stake] = value.fields;
  if (indexOf(payment) !== 0 || !payment?.fields?.[0]?.bytes) throw new Error("El datum del préstamo requiere una dirección de wallet.");
  let stakeHash = "";
  let stakeIsScript = false;
  if (indexOf(stake) === 0 && stake?.fields?.length === 1) {
    const inner = stake.fields[0];
    const credential = inner?.fields?.[0];
    if (indexOf(inner) !== 0 || inner?.fields?.length !== 1 || (indexOf(credential) !== 0 && indexOf(credential) !== 1) || !credential?.fields?.[0]?.bytes) {
      throw new Error("El datum del préstamo contiene una credencial de stake no compatible.");
    }
    stakeHash = credential.fields[0].bytes;
    stakeIsScript = indexOf(credential) === 1;
  } else if (indexOf(stake) !== 1 || stake?.fields?.length !== 0) {
    throw new Error("El datum del préstamo contiene una credencial de stake no compatible.");
  }
  return serializeAddressObj(pubKeyAddress(payment.fields[0].bytes, stakeHash || undefined, stakeIsScript), networkId);
}

export function encodeLoanDatum(datum: LoanDatum): Data {
  if (!Number.isSafeInteger(datum.dueAt) || datum.dueAt <= 0) throw new Error("La fecha de vencimiento debe ser un entero POSIX positivo.");
  if (datum.kind === "offer") {
    if (datum.principal <= 0n || datum.repayment < datum.principal) throw new Error("La oferta debe tener principal positivo y repayment no menor al principal.");
    return mConStr0([addressData(datum.lender), datum.principal, datum.repayment, datum.dueAt]);
  }
  if (datum.debt <= 0n || datum.collateral <= 0n) throw new Error("El préstamo activo debe tener deuda y colateral positivos.");
  return mConStr1([addressData(datum.lender), addressData(datum.borrower), datum.debt, datum.collateral, datum.dueAt]);
}

export function decodeLoanDatum(cbor: string, networkId = 0): LoanDatum {
  const data = deserializeDatum<PlutusJson>(cbor);
  const fields = data.fields ?? [];
  if (indexOf(data) === 0 && fields.length === 4) {
    const dueAt = Number(integer(fields[3]));
    const datum = { kind: "offer" as const, lender: addressFromData(fields[0], networkId), principal: integer(fields[1]), repayment: integer(fields[2]), dueAt };
    encodeLoanDatum(datum);
    return datum;
  }
  if (indexOf(data) === 1 && fields.length === 5) {
    const dueAt = Number(integer(fields[4]));
    const datum = { kind: "active" as const, lender: addressFromData(fields[0], networkId), borrower: addressFromData(fields[1], networkId), debt: integer(fields[2]), collateral: integer(fields[3]), dueAt };
    encodeLoanDatum(datum);
    return datum;
  }
  throw new Error("El UTxO no contiene un datum de préstamo válido.");
}

export function decodeLoanPrice(cbor: string): LoanPrice {
  const data = deserializeDatum<PlutusJson>(cbor);
  if (indexOf(data) !== 0 || data.fields?.length !== 2) throw new Error("El UTxO no contiene un datum PriceDatum válido.");
  const stableUnitsPerAda = integer(data.fields[0]);
  const observedAt = Number(integer(data.fields[1]));
  if (stableUnitsPerAda <= 0n || !Number.isSafeInteger(observedAt) || observedAt <= 0) throw new Error("El precio del préstamo no es válido.");
  return { stableUnitsPerAda, observedAt };
}

const ceilDiv = (n: bigint, d: bigint) => (n + d - 1n) / d;
const ltvReached = (debt: bigint, collateral: bigint, price: bigint, threshold: bigint) =>
  debt * BPS * LOVELACE_PER_ADA >= collateral * price * threshold;

export function liquidationAmounts(debt: bigint, collateral: bigint, price: bigint, full: boolean) {
  if (debt <= 0n || collateral <= 0n || price <= 0n) throw new Error("Deuda, colateral y precio deben ser positivos.");
  const maxPayment = collateral * price * BPS / (LOVELACE_PER_ADA * (BPS + LIQUIDATOR_BONUS_BPS));
  if (full) {
    const paid = debt < maxPayment ? debt : maxPayment;
    if (paid <= 0n) throw new Error("El colateral no respalda una liquidación positiva.");
    const adaReward = paid === debt ? ceilDiv(paid * (BPS + LIQUIDATOR_BONUS_BPS) * LOVELACE_PER_ADA, price * BPS) : collateral;
    return { paid, adaReward };
  }
  const value = collateral * price / LOVELACE_PER_ADA;
  const numerator = debt * BPS * BPS - TARGET_LTV_BPS * BPS * value;
  const denominator = BPS * BPS - TARGET_LTV_BPS * (BPS + LIQUIDATOR_BONUS_BPS);
  const targetPayment = ceilDiv(numerator, denominator);
  const paid = [targetPayment, debt * MAX_PARTIAL_PAYMENT_BPS / BPS, maxPayment].reduce((a, b) => a < b ? a : b);
  const adaReward = ceilDiv(paid * (BPS + LIQUIDATOR_BONUS_BPS) * LOVELACE_PER_ADA, price * BPS);
  if (paid <= 0n || paid >= debt || adaReward > collateral) throw new Error("No se puede construir una liquidación parcial válida con estos términos.");
  return { paid, adaReward };
}

export type LendingContractInput = {
  provider: GiftCardProvider;
  network: NetworkInput;
  wallet: TxWallet;
  stablePolicy: string;
  stableTokenName: string;
  oraclePublisher: string;
  settings: SettingsRef;
  blueprint?: Blueprint;
};

export class LendingContract {
  private readonly provider: GiftCardProvider;
  private readonly wallet: TxWallet;
  private readonly network: NetworkInput;
  private readonly builder: TxBuilder;
  private readonly script: string;
  private readonly stablePolicy: string;
  private readonly stableTokenName: string;
  private readonly stableUnit: string;
  private readonly publisher: string;
  private readonly networkId: number;
  readonly address: string;

  constructor(input: LendingContractInput) {
    if (!/^[0-9a-f]{56}$/i.test(input.stablePolicy) || !/^(?:[0-9a-f]{2}){0,16}$/i.test(input.stableTokenName)) throw new Error("La policy y el nombre de la stablecoin deben estar en hexadecimal válido.");
    const publisher = deserializeAddress(input.oraclePublisher);
    if (!publisher.pubKeyHash || publisher.scriptHash) throw new Error("El publisher del precio debe ser una dirección de wallet.");
    const blueprint = input.blueprint ?? bundledBlueprint;
    if (blueprint === null) throw new Error("No hay blueprint compilado; primero construí on-chain/.");
    this.provider = input.provider;
    this.wallet = input.wallet;
    this.network = input.network;
    this.stablePolicy = input.stablePolicy.toLowerCase();
    this.stableTokenName = input.stableTokenName.toLowerCase();
    this.stableUnit = this.stablePolicy + this.stableTokenName;
    this.publisher = input.oraclePublisher;
    this.networkId = networkConfig(input.network).networkId;
    this.builder = new TxBuilder({ network: input.network, provider: input.provider });
    this.script = applyParamsToScript(findValidator(blueprint, "lending.spend"), [
      this.stablePolicy,
      this.stableTokenName,
      publisher.pubKeyHash,
      input.settings.policyId,
      input.settings.tokenName,
    ]);
    this.address = this.builder.scriptAddress({ code: this.script, version: LANGUAGE_VERSION });
    this.settings = input.settings;
  }

  private readonly settings: SettingsRef;

  findLoan = async (txHash: string): Promise<{ utxo: UTxO; datum: LoanDatum } | undefined> => {
    const utxos = await this.provider.fetchUTxOs(txHash);
    const match = utxos.flatMap((utxo) => {
      if (!utxo.output.plutusData) return [];
      try { return [{ utxo, datum: decodeLoanDatum(utxo.output.plutusData, this.networkId) }]; } catch { return []; }
    });
    if (match.length > 1) throw new Error("La transacción produjo más de un UTxO de préstamo; se bloqueó la operación.");
    return match[0];
  };

  createOffer = async (input: { principal: bigint; repayment: bigint; dueAt: number }): Promise<BuiltTx> => {
    const lender = await this.wallet.getChangeAddress();
    const now = await chainTime(this.provider);
    const datum: LoanDatum = { kind: "offer", lender, ...input };
    encodeLoanDatum(datum);
    if (input.dueAt <= now) throw new Error("La oferta debe vencer en el futuro según la cadena.");
    return this.builder.build([
      output({ address: this.address, value: { lovelace: RESERVE, [this.stableUnit]: input.principal }, datum: { type: "inline", data: encodeLoanDatum(datum) }, label: "loanOffer" }),
    ], { payer: this.wallet });
  };

  cancelOffer = async (utxo: UTxO): Promise<BuiltTx> => {
    const datum = this.requireDatum(utxo, "offer");
    if (await this.wallet.getChangeAddress() !== datum.lender) throw new Error("Solo el prestamista puede cancelar esta oferta.");
    return this.builder.build([
      this.spend(utxo, mConStr0([])),
      output({ address: datum.lender, value: { lovelace: RESERVE, [this.stableUnit]: datum.principal }, label: "loanOfferRefund" }),
    ], { payer: this.wallet });
  };

  openOffer = async (utxo: UTxO, input: { collateral: bigint; priceUtxo: UTxO }): Promise<BuiltTx> => {
    const offer = this.requireDatum(utxo, "offer");
    const borrower = await this.wallet.getChangeAddress();
    if (borrower === offer.lender) throw new Error("El prestamista no puede aceptar su propia oferta.");
    if (input.collateral <= 0n) throw new Error("El colateral debe ser positivo.");
    const price = this.requirePrice(input.priceUtxo);
    const now = await chainTime(this.provider);
    const settings = await findSettingsUtxo(this.provider, this.settings);
    if (!settings) throw new Error(`Settings UTxO no encontrado en ${this.settings.address}; iniciá Settings antes de abrir préstamos.`);
    const bounds = priceBounds(price, now);
    const datum: LoanDatum = { kind: "active", lender: offer.lender, borrower, debt: offer.repayment, collateral: input.collateral, dueAt: offer.dueAt };
    return this.builder.build([
      this.spend(utxo, mConStr1([addressData(borrower)])),
      referenceInput({ utxo: settings, label: "settings" }),
      referenceInput({ utxo: input.priceUtxo, label: "loanPrice" }),
      output({ address: this.address, value: { lovelace: input.collateral + RESERVE }, datum: { type: "inline", data: encodeLoanDatum(datum) }, label: "activeLoan" }),
      output({ address: borrower, value: { [this.stableUnit]: offer.principal }, label: "loanPrincipal" }),
      guard.pubKey({ address: offer.lender }),
      guard.pubKey({ address: borrower }),
      guard.pubKey({ address: this.publisher }),
      validity(bounds),
    ], { payer: this.wallet });
  };

  repay = async (utxo: UTxO, amount: bigint): Promise<BuiltTx> => {
    const loan = this.requireDatum(utxo, "active");
    if (await this.wallet.getChangeAddress() !== loan.borrower) throw new Error("Solo el prestatario puede repagar este préstamo.");
    if (amount <= 0n || amount > loan.debt) throw new Error("El repago debe ser positivo y no superar la deuda.");
    const parts = [this.spend(utxo, mConStr2([amount])), guard.pubKey({ address: loan.borrower })];
    if (amount === loan.debt) {
      parts.push(output({ address: loan.borrower, value: { lovelace: loan.collateral }, label: "collateralReturn" }) as never);
      parts.push(output({ address: loan.lender, value: { lovelace: RESERVE, [this.stableUnit]: amount }, label: "lenderRepayment" }) as never);
    } else {
      const next: LoanDatum = { ...loan, debt: loan.debt - amount };
      parts.push(output({ address: this.address, value: { lovelace: loan.collateral + RESERVE }, datum: { type: "inline", data: encodeLoanDatum(next) }, label: "activeLoan" }) as never);
      parts.push(output({ address: loan.lender, value: { [this.stableUnit]: amount }, label: "lenderRepayment" }) as never);
    }
    return this.builder.build(parts, { payer: this.wallet });
  };

  liquidate = async (utxo: UTxO, priceUtxo: UTxO): Promise<BuiltTx> => {
    const loan = this.requireDatum(utxo, "active");
    const liquidator = await this.wallet.getChangeAddress();
    if (liquidator === loan.lender || liquidator === loan.borrower) throw new Error("El liquidador debe ser distinto del prestamista y del prestatario.");
    const price = this.requirePrice(priceUtxo);
    const now = await chainTime(this.provider);
    const full = now > loan.dueAt + GRACE_MS || ltvReached(loan.debt, loan.collateral, price.stableUnitsPerAda, FULL_LTV_BPS);
    if (!full && !ltvReached(loan.debt, loan.collateral, price.stableUnitsPerAda, PARTIAL_LTV_BPS)) throw new Error("El préstamo todavía no alcanza el umbral de liquidación.");
    const { paid, adaReward } = liquidationAmounts(loan.debt, loan.collateral, price.stableUnitsPerAda, full);
    const bounds = priceBounds(price, now, full && now > loan.dueAt + GRACE_MS ? loan.dueAt + GRACE_MS + 1 : now);
    const parts = [
      this.spend(utxo, mConStr3([addressData(liquidator)])),
      referenceInput({ utxo: priceUtxo, label: "loanPrice" }),
      output({ address: loan.lender, value: { lovelace: RESERVE, [this.stableUnit]: paid }, label: "liquidationPayment" }),
      output({ address: liquidator, value: { lovelace: adaReward }, label: "liquidatorReward" }),
      guard.pubKey({ address: liquidator }),
      guard.pubKey({ address: this.publisher }),
      validity(bounds),
    ];
    if (full) {
      if (adaReward < loan.collateral) parts.push(output({ address: loan.borrower, value: { lovelace: loan.collateral - adaReward }, label: "collateralRemainder" }));
    } else {
      const next: LoanDatum = { ...loan, debt: loan.debt - paid, collateral: loan.collateral - adaReward };
      parts.push(output({ address: this.address, value: { lovelace: next.collateral + RESERVE }, datum: { type: "inline", data: encodeLoanDatum(next) }, label: "activeLoan" }));
    }
    return this.builder.build(parts, { payer: this.wallet });
  };

  private requireDatum(utxo: UTxO, kind: "offer"): Extract<LoanDatum, { kind: "offer" }>;
  private requireDatum(utxo: UTxO, kind: "active"): Extract<LoanDatum, { kind: "active" }>;
  private requireDatum(utxo: UTxO, kind: LoanDatum["kind"]): LoanDatum {
    if (!utxo.output.plutusData) throw new Error("El UTxO no contiene un datum inline de préstamo.");
    const datum = decodeLoanDatum(utxo.output.plutusData, this.networkId);
    if (datum.kind !== kind) throw new Error(`Se esperaba un datum de tipo ${kind}.`);
    if (utxo.output.address !== this.address) throw new Error("El UTxO no pertenece al validator de lending configurado.");
    return datum;
  }

  private requirePrice(utxo: UTxO): LoanPrice {
    if (!utxo.output.plutusData) throw new Error("El UTxO de precio debe tener datum inline.");
    return decodeLoanPrice(utxo.output.plutusData);
  }

  private spend(utxo: UTxO, redeemer: Data) {
    return spend.plutus({ utxo, script: { code: this.script, version: LANGUAGE_VERSION }, redeemer: { data: redeemer }, label: "lending" });
  }
}

function priceBounds(price: LoanPrice, now: number, from = now) {
  const validFrom = Math.max(from, price.observedAt + 1);
  const until = Math.min(now + 30_000, price.observedAt + MAX_PRICE_AGE_MS - 1);
  if (validFrom >= until || now > price.observedAt + MAX_PRICE_AGE_MS) throw new Error("El precio de referencia está vencido o su ventana de validez ya pasó.");
  return { from: validFrom, until };
}
