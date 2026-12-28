import { blake2b } from "blakejs";

import {
  applyCborEncoding,
  applyParamsToScript,
  deserializeAddress,
  deserializeDatum,
  type Data,
  guard,
  mConStr0,
  mConStr1,
  mConStr2,
  mConStr3,
  metadata,
  mint,
  networkConfig,
  output,
  referenceInput,
  resolveScriptHash,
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
import { artifactNftMetadata, deriveArtifactAttributes } from "./artifact-attributes.js";
import { artifactImage } from "./artifact-image.js";
import { artifactOracleMessage, type ArtifactOracleReport } from "./artifact-oracle.js";
import { deriveArtifactRequestMarker, deriveArtifactSeed } from "./artifact-randomness.js";
import { chainTime } from "./chain.js";
import { findValidator, LANGUAGE_VERSION, type Blueprint, type ChainProvider, type SettingsRef } from "./contract.js";
import { findSettingsUtxo } from "./contract.js";
import { settingsRefFor } from "./settings.js";
export { settingsRefFor } from "./settings.js";

const RESERVE = 2_000_000n;
// El output del artifactRequest lleva datum inline + token: el ledger pide ~2.198.100 lovelace.
const ARTIFACT_RESERVE = 3_000_000n;
export const MAX_PRICE_AGE_MS = 300_000;
const GRACE_MS = 86_400_000;
const BPS = 10_000n;
const LOVELACE_PER_ADA = 1_000_000n;
const LIQUIDATOR_BONUS_BPS = 1_000n;
const PARTIAL_LTV_BPS = 6_000n;
const FULL_LTV_BPS = 7_500n;
const TARGET_LTV_BPS = 5_000n;
export const ORIGINATION_FEE_BPS = 100n;
export const originationFee = (amount: bigint) => amount * ORIGINATION_FEE_BPS / BPS;
const MAX_PARTIAL_PAYMENT_BPS = 5_000n;

type PlutusJson = { bytes?: string; int?: bigint | number | string; constructor?: bigint | number | string; fields?: PlutusJson[] };
export type LoanDatum =
  | { kind: "offer"; lender: string; principal: bigint; repayment: bigint; dueAt: number }
  | { kind: "active"; lender: string; borrower: string; loanId: string; rewardPolicy: string; debt: bigint; collateral: bigint; dueAt: number };
export type LoanPrice = { stableUnitsPerAda: bigint; observedAt: number };

const LOAN_ID_DOMAIN = new TextEncoder().encode("crypto-fighter/loan-id/v1");
const REWARD_DOMAIN = new TextEncoder().encode("crypto-fighter/loan-reward/v1");
const hexBytes = (hex: string, field: string) => {
  if (!/^(?:[0-9a-f]{2})+$/i.test(hex)) throw new Error(`${field} debe ser hexadecimal válido.`);
  return Uint8Array.from(hex.match(/.{2}/g)!, (byte) => Number.parseInt(byte, 16));
};
const toHex = (value: Uint8Array) => Array.from(value, (byte) => byte.toString(16).padStart(2, "0")).join("");

export function deriveLoanId(txHash: string, outputIndex: number): string {
  if (!/^[0-9a-f]{64}$/i.test(txHash) || !Number.isSafeInteger(outputIndex) || outputIndex < 0) throw new Error("La referencia de la oferta para crear el loan ID no es válida.");
  const index = new Uint8Array(8);
  let n = BigInt(outputIndex);
  for (let i = 7; i >= 0; i--) { index[i] = Number(n & 0xffn); n >>= 8n; }
  return toHex(blake2b(new Uint8Array([...LOAN_ID_DOMAIN, ...hexBytes(txHash, "txHash"), ...index]), undefined, 32));
}

/** Aiken `Bool`: True = Constr 1 [], False = Constr 0 []. Invertirlo hace fallar el mint en la rama equivocada. */
export function closeLoanRedeemer(loanId: string, borrowerReward: boolean, lenderReward: boolean): Data {
  const bool = (value: boolean) => (value ? mConStr1([]) : mConStr0([]));
  return mConStr1([loanId, bool(borrowerReward), bool(lenderReward)]);
}

export function deriveRewardTokenName(loanId: string, role: "borrower" | "lender"): string {
  if (!/^[0-9a-f]{64}$/i.test(loanId)) throw new Error("El loan ID de la recompensa debe tener 32 bytes.");
  return toHex(blake2b(new Uint8Array([...REWARD_DOMAIN, ...hexBytes(loanId, "loanId"), role === "borrower" ? 0 : 1]), undefined, 32));
}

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
  if (datum.debt <= 0n || datum.collateral <= 0n || !/^[0-9a-f]{64}$/i.test(datum.loanId) || !/^[0-9a-f]{56}$/i.test(datum.rewardPolicy)) throw new Error("El préstamo activo requiere deuda, colateral y marcadores válidos.");
  return mConStr1([addressData(datum.lender), addressData(datum.borrower), datum.loanId.toLowerCase(), datum.rewardPolicy.toLowerCase(), datum.debt, datum.collateral, datum.dueAt]);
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
  if (indexOf(data) === 1 && fields.length === 7) {
    const loanId = fields[2]?.bytes;
    const rewardPolicy = fields[3]?.bytes;
    if (!loanId || !/^[0-9a-f]{64}$/i.test(loanId) || !rewardPolicy || !/^[0-9a-f]{56}$/i.test(rewardPolicy)) throw new Error("El datum del préstamo contiene marcadores inválidos.");
    const dueAt = Number(integer(fields[6]));
    const datum = { kind: "active" as const, lender: addressFromData(fields[0], networkId), borrower: addressFromData(fields[1], networkId), loanId: loanId.toLowerCase(), rewardPolicy: rewardPolicy.toLowerCase(), debt: integer(fields[4]), collateral: integer(fields[5]), dueAt };
    encodeLoanDatum(datum);
    return datum;
  }
  throw new Error("El UTxO no contiene un datum de préstamo válido.");
}

export function encodeArtifactRequestDatum(datum: ArtifactRequestDatum): Data {
  if (!/^[0-9a-f]{64}$/i.test(datum.requestId) || !/^[0-9a-f]{56}$/i.test(datum.rewardPolicy) || !/^[0-9a-f]{56}$/i.test(datum.requestPolicy) ||
      !/^[0-9a-f]{64}$/i.test(datum.oracleKey) || !Number.isInteger(datum.networkId) || datum.networkId < 0 || datum.networkId > 15 ||
      datum.targetSlot < 0n || datum.targetSlot > 0xffff_ffff_ffff_ffffn || !Number.isSafeInteger(datum.targetTime) ||
      datum.targetTime <= 0 || !Number.isSafeInteger(datum.reportDeadline) || datum.reportDeadline !== datum.targetTime + 1_800_000) {
    throw new Error("Los campos de solicitud de artefacto no son válidos.");
  }
  return mConStr0([
    datum.requestId.toLowerCase(),
    addressData(datum.beneficiary),
    datum.rewardPolicy.toLowerCase(),
    datum.requestPolicy.toLowerCase(),
    datum.oracleKey.toLowerCase(),
    datum.networkId,
    datum.targetSlot,
    datum.targetTime,
    datum.reportDeadline,
  ]);
}

export function decodeArtifactRequest(cbor: string, expectedNetworkId: number): ArtifactRequestDatum {
  const data = deserializeDatum<PlutusJson>(cbor);
  const fields = data.fields ?? [];
  if (indexOf(data) !== 0 || fields.length !== 9) throw new Error("El datum de solicitud de artefacto tiene un formato inválido.");
  const requestId = fields[0]?.bytes;
  const rewardPolicy = fields[2]?.bytes;
  const requestPolicy = fields[3]?.bytes;
  const oracleKey = fields[4]?.bytes;
  const networkId = Number(integer(fields[5]));
  const targetSlot = integer(fields[6]);
  const targetTime = Number(integer(fields[7]));
  const reportDeadline = Number(integer(fields[8]));
  if (!requestId || !/^[0-9a-f]{64}$/i.test(requestId) || !rewardPolicy || !/^[0-9a-f]{56}$/i.test(rewardPolicy) || !requestPolicy || !/^[0-9a-f]{56}$/i.test(requestPolicy) ||
      !oracleKey || !/^[0-9a-f]{64}$/i.test(oracleKey) || networkId !== expectedNetworkId || targetSlot < 0n ||
      targetSlot > 0xffff_ffff_ffff_ffffn || !Number.isSafeInteger(targetTime) || targetTime <= 0 || !Number.isSafeInteger(reportDeadline) ||
      reportDeadline !== targetTime + 1_800_000) {
    throw new Error("El datum de solicitud de artefacto contiene campos inválidos o de otra red.");
  }
  return {
    requestId: requestId.toLowerCase(),
    beneficiary: addressFromData(fields[1], networkId),
    rewardPolicy: rewardPolicy.toLowerCase(),
    requestPolicy: requestPolicy.toLowerCase(),
    oracleKey: oracleKey.toLowerCase(),
    networkId,
    targetSlot,
    targetTime,
    reportDeadline,
  };
}

export function encodeLoanPrice(price: LoanPrice): Data {
  if (price.stableUnitsPerAda <= 0n || !Number.isSafeInteger(price.observedAt) || price.observedAt <= 0) throw new Error("El precio del préstamo no es válido.");
  return mConStr0([price.stableUnitsPerAda, price.observedAt]);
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

export type SignedArtifactOracleReport = ArtifactOracleReport & { signature: string };
export type ArtifactRequestDatum = {
  requestId: string;
  beneficiary: string;
  rewardPolicy: string;
  requestPolicy: string;
  oracleKey: string;
  networkId: number;
  targetSlot: bigint;
  targetTime: number;
  reportDeadline: number;
};

export type LendingContractInput = {
  provider: ChainProvider;
  network: NetworkInput;
  wallet: TxWallet;
  stablePolicy: string;
  stableTokenName: string;
  oraclePublisher: string;
  protocolTreasury: string;
  settings: SettingsRef;
  artifactOraclePublicKey?: string;
  blueprint?: Blueprint;
};

export class LendingContract {
  private readonly provider: ChainProvider;
  private readonly wallet: TxWallet;
  private readonly network: NetworkInput;
  private readonly builder: TxBuilder;
  private readonly script: string;
  private readonly rewardScript: string;
  private readonly policyId: string;
  private readonly stablePolicy: string;
  private readonly stableTokenName: string;
  private readonly stableUnit: string;
  private readonly publisher: string;
  private readonly treasury: string;
  private readonly networkId: number;
  private readonly blueprint: Blueprint;
  private readonly artifactOraclePublicKey?: string;
  readonly address: string;

  get rewardPolicyId(): string { return this.policyId; }
  get artifactRequestAddress(): string { return this.artifactScripts().requestAddress; }
  get artifactNftPolicyId(): string { return this.artifactScripts().policyId; }

  constructor(input: LendingContractInput) {
    if (!/^[0-9a-f]{56}$/i.test(input.stablePolicy) || !/^(?:[0-9a-f]{2}){0,16}$/i.test(input.stableTokenName)) throw new Error("La policy y el nombre de la stablecoin deben estar en hexadecimal válido.");
    if (input.artifactOraclePublicKey && !/^[0-9a-f]{64}$/i.test(input.artifactOraclePublicKey)) throw new Error("La clave pública Ed25519 del oráculo debe ser de 32 bytes hexadecimales.");
    const publisher = deserializeAddress(input.oraclePublisher);
    if (!publisher.pubKeyHash || publisher.scriptHash) throw new Error("El publisher del precio debe ser una dirección de wallet.");
    const treasury = deserializeAddress(input.protocolTreasury);
    if (!treasury.pubKeyHash || treasury.scriptHash) throw new Error("La tesorería del protocolo debe ser una dirección de wallet.");
    const blueprint = input.blueprint ?? bundledBlueprint;
    if (blueprint === null) throw new Error("No hay blueprint compilado; primero construí on-chain/.");
    this.provider = input.provider;
    this.blueprint = blueprint;
    this.artifactOraclePublicKey = input.artifactOraclePublicKey?.toLowerCase();
    this.wallet = input.wallet;
    this.network = input.network;
    this.stablePolicy = input.stablePolicy.toLowerCase();
    this.stableTokenName = input.stableTokenName.toLowerCase();
    this.stableUnit = this.stablePolicy + this.stableTokenName;
    this.publisher = input.oraclePublisher;
    this.treasury = input.protocolTreasury;
    this.networkId = networkConfig(input.network).networkId;
    this.builder = new TxBuilder({ network: input.network, provider: input.provider });
    this.script = applyParamsToScript(findValidator(blueprint, "lending.spend"), [
      this.stablePolicy,
      this.stableTokenName,
      publisher.pubKeyHash,
      input.settings.policyId,
      input.settings.tokenName,
      treasury.pubKeyHash,
    ]);
    this.address = this.builder.scriptAddress({ code: this.script, version: LANGUAGE_VERSION });
    const lendingScriptHash = resolveScriptHash(this.script, LANGUAGE_VERSION);
    this.rewardScript = applyParamsToScript(findValidator(blueprint, "loan_reward_policy.mint"), [lendingScriptHash]);
    this.policyId = resolveScriptHash(this.rewardScript, LANGUAGE_VERSION);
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
    const loanId = deriveLoanId(utxo.input.txHash, utxo.input.outputIndex);
    const datum: LoanDatum = { kind: "active", lender: offer.lender, borrower, loanId, rewardPolicy: this.policyId, debt: offer.repayment, collateral: input.collateral, dueAt: offer.dueAt };
    return this.builder.build([
      this.spend(utxo, mConStr1([addressData(borrower)])),
      mint.plutus({ script: { code: this.rewardScript, version: LANGUAGE_VERSION }, redeemer: { data: mConStr0([loanId]) }, assets: { [loanId]: 1n } }),
      referenceInput({ utxo: settings, label: "settings" }),
      referenceInput({ utxo: input.priceUtxo, label: "loanPrice" }),
      output({ address: this.address, value: { lovelace: input.collateral + RESERVE, [this.policyId + loanId]: 1n }, datum: { type: "inline", data: encodeLoanDatum(datum) }, label: "activeLoan" }),
      output({ address: borrower, value: { [this.stableUnit]: offer.principal }, label: "loanPrincipal" }),
      output({ address: this.treasury, value: { [this.stableUnit]: originationFee(offer.principal) }, label: "originationFee" }),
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
      const borrowerReward = deriveRewardTokenName(loan.loanId, "borrower");
      const lenderReward = deriveRewardTokenName(loan.loanId, "lender");
      parts.push(output({ address: loan.borrower, value: { lovelace: loan.collateral, [loan.rewardPolicy + borrowerReward]: 1n }, label: "collateralReturn" }) as never);
      parts.push(output({ address: loan.lender, value: { lovelace: RESERVE, [this.stableUnit]: amount, [loan.rewardPolicy + lenderReward]: 1n }, label: "lenderRepayment" }) as never);
      parts.push(mint.plutus({
        script: { code: this.rewardScript, version: LANGUAGE_VERSION },
        redeemer: { data: closeLoanRedeemer(loan.loanId, true, true) },
        assets: { [loan.loanId]: -1n, [borrowerReward]: 1n, [lenderReward]: 1n },
      }) as never);
    } else {
      const next: LoanDatum = { ...loan, debt: loan.debt - amount };
      parts.push(output({ address: this.address, value: { lovelace: loan.collateral + RESERVE, [this.policyId + loan.loanId]: 1n }, datum: { type: "inline", data: encodeLoanDatum(next) }, label: "activeLoan" }) as never);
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
    const lenderReward = deriveRewardTokenName(loan.loanId, "lender");
    const lenderValue = {
      lovelace: RESERVE,
      [this.stableUnit]: paid,
      ...(full && paid === loan.debt ? { [loan.rewardPolicy + lenderReward]: 1n } : {}),
    };
    const parts = [
      this.spend(utxo, mConStr3([addressData(liquidator)])),
      referenceInput({ utxo: priceUtxo, label: "loanPrice" }),
      output({ address: loan.lender, value: lenderValue, label: "liquidationPayment" }),
      output({ address: liquidator, value: { lovelace: adaReward }, label: "liquidatorReward" }),
      guard.pubKey({ address: liquidator }),
      guard.pubKey({ address: this.publisher }),
      validity(bounds),
    ];
    if (full) {
      if (adaReward < loan.collateral) parts.push(output({ address: loan.borrower, value: { lovelace: loan.collateral - adaReward }, label: "collateralRemainder" }));
      parts.push(mint.plutus({
        script: { code: this.rewardScript, version: LANGUAGE_VERSION },
        // En una liquidación el borrower nunca cobra ticket; el lender sólo si se cubrió toda la deuda.
        redeemer: { data: closeLoanRedeemer(loan.loanId, false, paid === loan.debt) },
        assets: paid === loan.debt
          ? { [loan.loanId]: -1n, [lenderReward]: 1n }
          : { [loan.loanId]: -1n },
      }) as never);
    } else {
      const next: LoanDatum = { ...loan, debt: loan.debt - paid, collateral: loan.collateral - adaReward };
      parts.push(output({ address: this.address, value: { lovelace: next.collateral + RESERVE, [this.policyId + loan.loanId]: 1n }, datum: { type: "inline", data: encodeLoanDatum(next) }, label: "activeLoan" }));
    }
    return this.builder.build(parts, { payer: this.wallet });
  };

  createArtifactRequest = async (
    ticket: UTxO,
    input: { loanId: string; role: "borrower" | "lender"; targetSlot: bigint; targetTime: number },
  ): Promise<BuiltTx> => {
    const scripts = this.artifactScripts();
    const requestId = deriveRewardTokenName(input.loanId, input.role);
    const ticketUnit = this.policyId + requestId;
    if (ticket.output.amount.filter(({ unit }) => unit === ticketUnit).reduce((sum, asset) => sum + BigInt(asset.quantity), 0n) !== 1n) {
      throw new Error("El UTxO no contiene el ticket de recompensa esperado.");
    }
    const beneficiary = ticket.output.address;
    addressData(beneficiary);
    const now = await chainTime(this.provider);
    if (input.targetSlot < 0n || input.targetSlot > 0xffff_ffff_ffff_ffffn || !Number.isSafeInteger(input.targetTime) || input.targetTime <= now + 600_000) {
      throw new Error("El bloque objetivo debe fijarse al menos diez minutos antes de producirse.");
    }
    const marker = deriveArtifactRequestMarker(requestId);
    const requestDatum = encodeArtifactRequestDatum({
      requestId,
      beneficiary,
      rewardPolicy: this.policyId,
      requestPolicy: scripts.policyId,
      oracleKey: this.artifactOraclePublicKey!,
      networkId: this.networkId,
      targetSlot: input.targetSlot,
      targetTime: input.targetTime,
      reportDeadline: input.targetTime + 1_800_000,
    });
    return this.builder.build([
      spend.pubKey({ utxo: ticket, label: "rewardTicket" }),
      mint.plutus({
        script: { code: this.rewardScript, version: LANGUAGE_VERSION },
        redeemer: { data: mConStr2([input.loanId, input.role === "borrower" ? "00" : "01", addressData(beneficiary)]) },
        assets: { [requestId]: -1n },
      }),
      mint.plutus({
        script: { code: scripts.policyScript, version: LANGUAGE_VERSION },
        redeemer: { data: mConStr0([requestId, addressData(beneficiary), input.targetSlot, input.targetTime]) },
        assets: { [marker]: 1n },
      }),
      output({
        address: scripts.requestAddress,
        value: { lovelace: ARTIFACT_RESERVE, [scripts.policyId + marker]: 1n },
        datum: { type: "inline", data: requestDatum },
        label: "artifactRequest",
      }),
      guard.pubKey({ address: beneficiary }),
      validity({ from: now, until: input.targetTime - 600_001 }),
    ], { payer: this.wallet });
  };

  finalizeArtifactRequest = async (utxo: UTxO, report: SignedArtifactOracleReport): Promise<BuiltTx> => {
    const request = this.requireArtifactRequest(utxo);
    const scripts = this.artifactScripts();
    if (request.requestPolicy !== scripts.policyId || report.networkId !== request.networkId || report.requestId.toLowerCase() !== request.requestId || report.targetSlot !== request.targetSlot) {
      throw new Error("El reporte no coincide con la solicitud on-chain.");
    }
    artifactOracleMessage(report);
    if (!/^[0-9a-f]{128}$/i.test(report.signature)) throw new Error("La firma Ed25519 del oráculo debe tener 64 bytes.");
    const now = await chainTime(this.provider);
    // chainTime es el tiempo del último bloque (hasta 20 s viejo en Preprod): 30 s no alcanzaban y la tx expiraba sin entrar.
    const until = Math.min(now + 120_000, request.reportDeadline - 1);
    if (until <= now || report.blockSlot < request.targetSlot) throw new Error("El reporte llegó tarde o informa un bloque anterior al objetivo.");
    const marker = deriveArtifactRequestMarker(request.requestId);
    const seed = deriveArtifactSeed(request.requestId, report.blockHash);
    const attributes = deriveArtifactAttributes(seed);
    return this.builder.build([
      spend.plutus({
        utxo,
        script: { code: scripts.requestValidator, version: LANGUAGE_VERSION },
        redeemer: { data: mConStr0([report.blockSlot, report.blockHeight, report.blockHash, report.signature]) },
        label: "artifactRequest",
      }),
      mint.plutus({
        script: { code: scripts.policyScript, version: LANGUAGE_VERSION },
        redeemer: { data: mConStr1([request.requestId, report.blockSlot, report.blockHeight, report.blockHash, report.signature]) },
        assets: { [marker]: -1n, [seed]: 1n },
      }),
      output({ address: request.beneficiary, value: { lovelace: ARTIFACT_RESERVE, [scripts.policyId + seed]: 1n }, label: "artifactNft" }),
      metadata({
        metadataLabel: 721,
        value: { [scripts.policyId]: { [seed]: artifactNftMetadata(attributes, artifactImage(seed, attributes.form) ?? undefined) } },
      }),
      guard.pubKey({ address: request.beneficiary }),
      validity({ from: now, until }),
    ], { payer: this.wallet });
  };

  cancelArtifactRequest = async (utxo: UTxO): Promise<BuiltTx> => {
    const request = this.requireArtifactRequest(utxo);
    const scripts = this.artifactScripts();
    if (request.requestPolicy !== scripts.policyId) throw new Error("La solicitud no pertenece a la policy oficial configurada.");
    const now = await chainTime(this.provider);
    if (now <= request.reportDeadline) throw new Error("La solicitud todavía está dentro de la ventana del oráculo.");
    const marker = deriveArtifactRequestMarker(request.requestId);
    return this.builder.build([
      spend.plutus({
        utxo,
        script: { code: scripts.requestValidator, version: LANGUAGE_VERSION },
        redeemer: { data: mConStr1([]) },
        label: "artifactRequest",
      }),
      mint.plutus({
        script: { code: scripts.policyScript, version: LANGUAGE_VERSION },
        redeemer: { data: mConStr2([request.requestId]) },
        assets: { [marker]: -1n },
      }),
      output({ address: request.beneficiary, value: { lovelace: ARTIFACT_RESERVE }, label: "cancelledArtifactRequest" }),
      validity({ from: now, until: now + 120_000 }),
    ], { payer: this.wallet });
  };

  private artifactScripts() {
    if (!this.artifactOraclePublicKey) throw new Error("Configurá artifactOraclePublicKey para habilitar las recompensas NFT.");
    const requestValidator = findValidator(this.blueprint, "artifact_request.spend");
    const policyScript = applyParamsToScript(findValidator(this.blueprint, "artifact_request_policy.mint"), [
      this.policyId,
      // El compiledCode de Aiken no trae el wrapper CBOR: hashearlo crudo da un script hash falso.
      resolveScriptHash(applyCborEncoding(requestValidator), LANGUAGE_VERSION),
      this.artifactOraclePublicKey,
      this.networkId,
    ]);
    return {
      requestValidator,
      requestAddress: this.builder.scriptAddress({ code: requestValidator, version: LANGUAGE_VERSION }),
      policyScript,
      policyId: resolveScriptHash(policyScript, LANGUAGE_VERSION),
    };
  }

  private requireArtifactRequest(utxo: UTxO): ArtifactRequestDatum {
    if (!utxo.output.plutusData) throw new Error("El UTxO no tiene el datum inline de una solicitud de artefacto.");
    const scripts = this.artifactScripts();
    if (utxo.output.address !== scripts.requestAddress) throw new Error("El UTxO no pertenece al validator de artefactos configurado.");
    const request = decodeArtifactRequest(utxo.output.plutusData, this.networkId);
    const marker = deriveArtifactRequestMarker(request.requestId);
    if (request.rewardPolicy !== this.policyId || request.requestPolicy !== scripts.policyId || !utxo.output.amount.some(({ unit, quantity }) => unit === scripts.policyId + marker && BigInt(quantity) === 1n)) {
      throw new Error("La solicitud no contiene el marcador único de la policy configurada.");
    }
    return request;
  }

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
  const until = Math.min(now + 120_000, price.observedAt + MAX_PRICE_AGE_MS - 1);
  if (validFrom >= until || now > price.observedAt + MAX_PRICE_AGE_MS) throw new Error("El precio de referencia está vencido o su ventana de validez ya pasó.");
  return { from: validFrom, until };
}
