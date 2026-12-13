import {
  BlockfrostProvider,
  type BuiltTx,
  applyParamsToScript,
  deserializeAddress,
  deserializeDatum,
  type Data,
  guard,
  mConStr,
  mConStr0,
  mConStr1,
  mConStr2,
  NetworkInput,
  output,
  pubKeyAddress,
  serializeAddressObj,
  spend,
  TxBuilder,
  TxWallet,
  UTxO,
  validity,
  YaciProvider,
} from "@meshsdk/core";

import { bundledBlueprint } from "./blueprint.generated.js";
import { findValidator, LANGUAGE_VERSION, type Blueprint, type GiftCardProvider } from "./contract.js";
import { chainTime } from "./chain.js";

export type MatchSeat = 0 | 1;
export type MatchOutcome = { type: "draw" } | { type: "winner"; seat: MatchSeat };
export type MatchFundingTerms = { player0: string; player1: string; treasury: string; fundingDeadline: number };
export type MatchDatum = {
  matchId: string;
  player0: string;
  player1: string;
  treasury: string;
  reserveOwner: MatchSeat;
  deposited0: boolean;
  deposited1: boolean;
  fundingDeadline: number;
  judgingStart: number;
  judgingDeadline: number;
};

type PlutusJson = { bytes?: string; int?: number | bigint | string; constructor?: number | string; fields?: PlutusJson[] };

const FUNDS = 1_000_000n;
const GUARANTEE = 2_000_000n;
const DEPOSIT = FUNDS + GUARANTEE;
// shortcut: reserve is still the Yaci estimate; derive it from live minimum-UTxO parameters before enabling Preprod deposits.
const INLINE_DATUM_RESERVE = 300_000n;
const JUDGING_START_DELAY = 6 * 60_000;
const JUDGING_DURATION = 10 * 60_000;
export const PLATFORM_TREASURY = "addr_test1qqe3y4mhhknw3pgz508gfc3truxq24xx3je84fzvc0pqt68mxzmnsw8lmd9a9kxude7twv30s4f4gdc3xksv50fnk8vsfvruem";
const constrIndex = (value: PlutusJson | undefined) => Number(value?.constructor);

function paymentAddressData(bech32: string): Data {
  const address = deserializeAddress(bech32);
  if (!address.pubKeyHash || address.scriptHash) throw new Error("El destino debe tener una credencial de pago de wallet.");
  const payment = mConStr0([address.pubKeyHash]);
  const stakeHash = address.stakeCredentialHash || address.stakeScriptCredentialHash;
  const stake = stakeHash
    ? mConStr0([mConStr0([address.stakeScriptCredentialHash ? mConStr1([stakeHash]) : mConStr0([stakeHash])])])
    : mConStr1([]);
  return mConStr0([payment, stake]);
}

function addressFromData(value: PlutusJson | undefined): string {
  if (!value || constrIndex(value) !== 0 || value.fields?.length !== 2) throw new Error("El escrow contiene una dirección inválida.");
  const [payment, stake] = value.fields;
  if (constrIndex(payment) !== 0 || !payment.fields?.[0]?.bytes) throw new Error("El escrow contiene una dirección de pago no compatible.");
  const paymentHash = payment.fields[0].bytes;
  let stakeHash = "";
  let stakeIsScript = false;
  if (constrIndex(stake) === 0 && stake.fields?.length === 1) {
    const inline = stake.fields[0];
    if (constrIndex(inline) !== 0 || inline.fields?.length !== 1) throw new Error("El escrow contiene una credencial de stake no compatible.");
    const credential = inline.fields[0];
    const index = constrIndex(credential);
    if ((index !== 0 && index !== 1) || !credential.fields?.[0]?.bytes) throw new Error("El escrow contiene una credencial de stake inválida.");
    stakeHash = credential.fields[0].bytes;
    stakeIsScript = index === 1;
  } else if (constrIndex(stake) !== 1 || stake.fields?.length !== 0) {
    throw new Error("El escrow contiene una opción de stake inválida.");
  }
  return serializeAddressObj(pubKeyAddress(paymentHash, stakeHash || undefined, stakeIsScript), 0);
}

function outcomeData(outcome: MatchOutcome): Data {
  if (outcome.type === "draw") return mConStr0([]);
  if (outcome.type === "winner" && (outcome.seat === 0 || outcome.seat === 1)) {
    return mConStr1([outcome.seat === 0 ? mConStr0([]) : mConStr1([])]);
  }
  throw new Error("El resultado de la partida no es válido.");
}

function boolFromData(value: PlutusJson | undefined): boolean {
  if (!value) throw new Error("El escrow contiene un estado de depósito inválido.");
  if (constrIndex(value) === 0 && value.fields?.length === 0) return false;
  if (constrIndex(value) === 1 && value.fields?.length === 0) return true;
  throw new Error("El escrow contiene un estado de depósito inválido.");
}

function seatFromData(value: PlutusJson | undefined): MatchSeat {
  if (value && value.fields?.length === 0 && (constrIndex(value) === 0 || constrIndex(value) === 1)) return constrIndex(value) as MatchSeat;
  throw new Error("El escrow contiene un titular de reserva inválido.");
}

export function decodeMatchDatum(cbor: string): MatchDatum {
  const datum = deserializeDatum<PlutusJson>(cbor);
  const [id, player0, player1, treasury, reserveOwner, deposited0, deposited1, fundingDeadline, judgingStart, judgingDeadline] = datum.fields ?? [];
  if (constrIndex(datum) !== 0 || datum.fields?.length !== 10 || !id?.bytes || fundingDeadline?.int === undefined || judgingStart?.int === undefined || judgingDeadline?.int === undefined) {
    throw new Error("El UTxO no contiene un datum MatchDatum válido.");
  }
  return {
    matchId: id.bytes,
    player0: addressFromData(player0),
    player1: addressFromData(player1),
    treasury: addressFromData(treasury),
    reserveOwner: seatFromData(reserveOwner),
    deposited0: boolFromData(deposited0),
    deposited1: boolFromData(deposited1),
    fundingDeadline: Number(fundingDeadline.int),
    judgingStart: Number(judgingStart.int),
    judgingDeadline: Number(judgingDeadline.int),
  };
}

export async function findMatchEscrow(provider: GiftCardProvider, network: NetworkInput, matchId: string, settlementKeyHash: string, blueprint?: Blueprint) {
  if (!/^[0-9a-f]{64}$/i.test(matchId)) throw new Error("El identificador de partida no es válido.");
  const source = blueprint ?? bundledBlueprint;
  if (source === null) throw new Error("No hay blueprint compilado; primero construí on-chain/.");
  const builder = new TxBuilder({ network, provider });
  if (!/^[0-9a-f]{56}$/i.test(settlementKeyHash)) throw new Error("La clave pública de settlement debe ser un hash de 28 bytes.");
  const script = applyParamsToScript(findValidator(source, "match_escrow.spend"), [{ bytes: settlementKeyHash.toLowerCase() }], "JSON");
  const address = builder.scriptAddress({ code: script, version: LANGUAGE_VERSION });
  const matches = (await provider.fetchAddressUTxOs(address))
    .filter((utxo) => utxo.output.plutusData)
    .flatMap((utxo) => {
      try {
        const datum = decodeMatchDatum(utxo.output.plutusData!);
        return datum.matchId.toLowerCase() === matchId.toLowerCase() ? [{ utxo, datum }] : [];
      } catch {
        return [];
      }
    });
  if (matches.length > 1) throw new Error("Hay más de un escrow para esta partida; se bloqueó la operación.");
  return matches[0];
}

export function matchDatumData(datum: MatchDatum): Data {
  if (!/^[0-9a-f]{64}$/i.test(datum.matchId) || !Number.isSafeInteger(datum.fundingDeadline) || datum.fundingDeadline <= 0 || datum.judgingStart !== datum.fundingDeadline + JUDGING_START_DELAY || datum.judgingDeadline !== datum.judgingStart + JUDGING_DURATION) {
    throw new Error("MatchDatum requiere un matchId válido y deadlines fijos.");
  }
  const p0 = deserializeAddress(datum.player0);
  const p1 = deserializeAddress(datum.player1);
  const treasury = deserializeAddress(datum.treasury);
  if (!p0.pubKeyHash || !p1.pubKeyHash || !treasury.pubKeyHash || p0.pubKeyHash === p1.pubKeyHash || p0.pubKeyHash === treasury.pubKeyHash || p1.pubKeyHash === treasury.pubKeyHash) {
    throw new Error("MatchDatum requiere dos wallets distintas y una tesorería separada.");
  }
  if (datum.reserveOwner !== 0 && datum.reserveOwner !== 1) throw new Error("MatchDatum requiere un titular de reserva válido.");
  return mConStr0([
    datum.matchId,
    paymentAddressData(datum.player0),
    paymentAddressData(datum.player1),
    paymentAddressData(datum.treasury),
    datum.reserveOwner === 0 ? mConStr0([]) : mConStr1([]),
    datum.deposited0 ? mConStr1([]) : mConStr0([]),
    datum.deposited1 ? mConStr1([]) : mConStr0([]),
    datum.fundingDeadline,
    datum.judgingStart,
    datum.judgingDeadline,
  ]);
}

// shortcut: the settlement submitter tops up outputs below minimum UTxO; revisit when the revenue accumulator and payout economics are finalized.
const ada = (quantity: bigint) => [{ unit: "lovelace", quantity: quantity.toString() }];
const escrowLovelace = (utxo: UTxO) => {
  if (utxo.output.amount.length !== 1 || utxo.output.amount[0].unit !== "lovelace") throw new Error("El escrow debe contener solo ADA.");
  return BigInt(utxo.output.amount[0].quantity);
};
const seatData = (seat: MatchSeat) => seat === 0 ? mConStr0([]) : mConStr1([]);

export class MatchEscrow {
  private readonly provider: GiftCardProvider;
  private readonly network: NetworkInput;
  private readonly builder: TxBuilder;
  private readonly script: string;
  private readonly wallet: TxWallet;
  readonly address: string;
  readonly treasury: string;
  private readonly settlementKeyHash: string;

  constructor(input: { provider: GiftCardProvider; network: NetworkInput; wallet: TxWallet; settlementKeyHash: string; treasury?: string; blueprint?: Blueprint }) {
    if (input.provider instanceof YaciProvider) {
      const providerUrl = (input.provider as unknown as { _axiosInstance?: { defaults?: { baseURL?: string } } })._axiosInstance?.defaults?.baseURL;
      const url = providerUrl ? new URL(providerUrl) : undefined;
      const host = url?.hostname ?? "";
      if (!["localhost", "127.0.0.1", "::1", "yaci"].includes(host) && !(url?.protocol === "https:" && host === "yaci.lucianomocchegiani.tech")) throw new Error("Se rechazó una conexión que no apunta a Yaci local.");
    } else if (!(input.provider instanceof BlockfrostProvider && input.network === "preprod")) {
      throw new Error("El escrow de partidas solo funciona en Preprod o Yaci local.");
    }
    this.provider = input.provider;
    this.network = input.network;
    this.wallet = input.wallet;
    this.treasury = input.treasury ?? PLATFORM_TREASURY;
    this.settlementKeyHash = input.settlementKeyHash.toLowerCase();
    if (!/^[0-9a-f]{56}$/.test(this.settlementKeyHash)) throw new Error("La clave pública de settlement debe ser un hash de 28 bytes.");
    if (!this.treasury.startsWith("addr_test1") || !deserializeAddress(this.treasury).pubKeyHash) throw new Error("La tesorería debe ser una dirección de pago testnet válida.");
    this.builder = new TxBuilder({ network: input.network, provider: input.provider });
    const blueprint = input.blueprint ?? bundledBlueprint;
    if (blueprint === null) throw new Error("No hay blueprint compilado; primero construí on-chain/.");
    this.script = applyParamsToScript(findValidator(blueprint, "match_escrow.spend"), [{ bytes: this.settlementKeyHash }], "JSON");
    this.address = this.builder.scriptAddress({ code: this.script, version: LANGUAGE_VERSION });
  }

  findMatch = async (matchId: string): Promise<{ utxo: UTxO; datum: MatchDatum } | undefined> =>
    findMatchEscrow(this.provider, this.network, matchId, this.settlementKeyHash);

  initialize = async (input: { matchId: string; player0: string; player1: string; treasury: string; seat: MatchSeat; fundingDeadline: number }): Promise<BuiltTx> => {
    const ownAddress = await this.wallet.getChangeAddress();
    const participant = input.seat === 0 ? input.player0 : input.player1;
    if (ownAddress !== participant) throw new Error("La wallet conectada no corresponde al puesto que inicia el escrow.");
    if ([input.player0, input.player1].some((address) => deserializeAddress(address).pubKeyHash === this.settlementKeyHash)) throw new Error("La wallet settlement debe ser distinta de las wallets de los jugadores.");
    const now = await chainTime(this.provider);
    if (input.treasury !== this.treasury) throw new Error("La partida debe usar la dirección configurada de tesorería de plataforma.");
    if (input.fundingDeadline <= now || input.fundingDeadline > now + 2 * 60_000) throw new Error("El deadline de funding debe estar dentro de los próximos 2 minutos.");
    if (await this.findMatch(input.matchId)) throw new Error("Ya existe un escrow para esta partida.");
    const datum: MatchDatum = {
      matchId: input.matchId,
      player0: input.player0,
      player1: input.player1,
      treasury: input.treasury,
      reserveOwner: input.seat,
      deposited0: input.seat === 0,
      deposited1: input.seat === 1,
      fundingDeadline: input.fundingDeadline,
      judgingStart: input.fundingDeadline + JUDGING_START_DELAY,
      judgingDeadline: input.fundingDeadline + JUDGING_START_DELAY + JUDGING_DURATION,
    };
    return this.builder.build([
      output({ address: this.address, value: ada(DEPOSIT + INLINE_DATUM_RESERVE), datum: { type: "inline", data: matchDatumData(datum) }, label: "matchEscrowInit" }),
      validity({ until: input.fundingDeadline - 1 }),
    ], { payer: this.wallet });
  };

  deposit = async (matchId: string, seat: MatchSeat, acceptedTerms: MatchFundingTerms): Promise<BuiltTx> => {
    const found = await this.requireMatch(matchId);
    const ownAddress = await this.wallet.getChangeAddress();
    const currentFlag = seat === 0 ? found.datum.deposited0 : found.datum.deposited1;
    const participant = seat === 0 ? found.datum.player0 : found.datum.player1;
    if (acceptedTerms.player0 !== found.datum.player0 || acceptedTerms.player1 !== found.datum.player1 || acceptedTerms.treasury !== found.datum.treasury || acceptedTerms.fundingDeadline !== found.datum.fundingDeadline || ownAddress !== participant || currentFlag || found.datum.deposited0 === found.datum.deposited1) throw new Error("Los términos aceptados no coinciden con el escrow o el puesto no puede financiarlo.");
    const next = { ...found.datum, deposited0: found.datum.deposited0 || seat === 0, deposited1: found.datum.deposited1 || seat === 1 };
    return this.buildStateTransition(found.utxo, next, mConStr0([seatData(seat)]), [guard.pubKey({ address: participant }), validity({ until: found.datum.fundingDeadline - 1 })], DEPOSIT);
  };

  refundFunding = async (matchId: string): Promise<BuiltTx> => {
    const found = await this.requireMatch(matchId);
    if (found.datum.deposited0 === found.datum.deposited1) throw new Error("El funding está completo; no corresponde un refund de funding.");
    const seat: MatchSeat = found.datum.deposited0 ? 0 : 1;
    const recipient = seat === 0 ? found.datum.player0 : found.datum.player1;
    const now = await chainTime(this.provider);
    if (now <= found.datum.fundingDeadline) throw new Error("El plazo de funding todavía no venció.");
    return this.buildTerminal(found.utxo, mConStr1([]), [output({ address: recipient, value: ada(DEPOSIT + INLINE_DATUM_RESERVE), label: "matchEscrowRefund" }), validity({ from: found.datum.fundingDeadline + 1, until: now + 60_000 })]);
  };

  cancelByAgreement = async (matchId: string): Promise<BuiltTx> => {
    const found = await this.requireMatch(matchId);
    if (!found.datum.deposited0 || !found.datum.deposited1) throw new Error("Solo se cancela por acuerdo después de financiar ambos puestos.");
    return this.buildTerminal(found.utxo, mConStr2([]), [
      output({ address: found.datum.player0, value: ada(DEPOSIT + (found.datum.reserveOwner === 0 ? INLINE_DATUM_RESERVE : 0n)), label: "matchEscrowRefund0" }),
      output({ address: found.datum.player1, value: ada(DEPOSIT + (found.datum.reserveOwner === 1 ? INLINE_DATUM_RESERVE : 0n)), label: "matchEscrowRefund1" }),
      guard.pubKey({ address: found.datum.player0 }),
      guard.pubKey({ address: found.datum.player1 }),
    ]);
  };

  settleServer = async (matchId: string, outcome: MatchOutcome): Promise<BuiltTx> => {
    outcomeData(outcome);
    const found = await this.requireMatch(matchId);
    const { datum, utxo } = found;
    if (!datum.deposited0 || !datum.deposited1) throw new Error("No se puede liquidar un escrow sin ambos depósitos.");
    const ownAddress = await this.wallet.getChangeAddress();
    if (deserializeAddress(ownAddress).pubKeyHash !== this.settlementKeyHash) throw new Error("La wallet operativa no coincide con la clave de settlement fijada en el validador.");
    const now = await chainTime(this.provider);
    if (now <= datum.judgingStart || now >= datum.judgingDeadline) throw new Error("El período de settlement del servidor no está abierto en la cadena.");
    const outputs = this.settlementOutputs(datum, outcome);
    return this.builder.build([
      spend.plutus({ utxo, script: { code: this.script, version: LANGUAGE_VERSION }, redeemer: { data: mConStr(3, [outcomeData(outcome)]) }, label: "matchEscrowSettlement" }),
      guard.pubKey({ address: ownAddress }),
      validity({ from: now, until: datum.judgingDeadline - 1 }),
      ...outputs,
    ], { payer: this.wallet });
  };

  refundAfterTimeout = async (matchId: string): Promise<BuiltTx> => {
    const found = await this.requireMatch(matchId);
    const { datum, utxo } = found;
    if (!datum.deposited0 || !datum.deposited1) throw new Error("No se puede devolver un escrow sin ambos depósitos.");
    const now = await chainTime(this.provider);
    if (now <= datum.judgingDeadline) throw new Error("El plazo para el refund todavía no venció.");
    return this.buildTerminal(utxo, mConStr(4, []), [
      output({ address: datum.player0, value: ada(DEPOSIT + (datum.reserveOwner === 0 ? INLINE_DATUM_RESERVE : 0n)), label: "matchEscrowRefund0" }),
      output({ address: datum.player1, value: ada(DEPOSIT + (datum.reserveOwner === 1 ? INLINE_DATUM_RESERVE : 0n)), label: "matchEscrowRefund1" }),
      validity({ from: datum.judgingDeadline + 1, until: now + 60_000 }),
    ]);
  };

  private settlementOutputs(datum: MatchDatum, outcome: MatchOutcome) {
    let payout0 = outcome.type === "draw" ? DEPOSIT : outcome.seat === 0 ? DEPOSIT + FUNDS : GUARANTEE;
    let payout1 = outcome.type === "draw" ? DEPOSIT : outcome.seat === 1 ? DEPOSIT + FUNDS : GUARANTEE;
    payout0 += datum.reserveOwner === 0 ? INLINE_DATUM_RESERVE : 0n;
    payout1 += datum.reserveOwner === 1 ? INLINE_DATUM_RESERVE : 0n;
    return [
      output({ address: datum.player0, value: ada(payout0), label: "matchPayout0" }),
      output({ address: datum.player1, value: ada(payout1), label: "matchPayout1" }),
    ];
  }

  private buildStateTransition(utxo: UTxO, datum: MatchDatum, redeemer: Data, extra: (ReturnType<typeof guard.pubKey> | ReturnType<typeof validity>)[], additionalDeposit = 0n) {
    return this.builder.build([
      spend.plutus({ utxo, script: { code: this.script, version: LANGUAGE_VERSION }, redeemer: { data: redeemer }, label: "matchEscrow" }),
      output({ address: this.address, value: ada(escrowLovelace(utxo) + additionalDeposit), datum: { type: "inline", data: matchDatumData(datum) }, label: "matchEscrow" }),
      ...extra,
    ], { payer: this.wallet });
  }

  private buildTerminal(utxo: UTxO, redeemer: Data, parts: (ReturnType<typeof output> | ReturnType<typeof guard.pubKey> | ReturnType<typeof validity>)[]) {
    return this.builder.build([
      spend.plutus({ utxo, script: { code: this.script, version: LANGUAGE_VERSION }, redeemer: { data: redeemer }, label: "matchEscrow" }),
      ...parts,
    ], { payer: this.wallet });
  }

  private async requireMatch(matchId: string) {
    const found = await this.findMatch(matchId);
    if (!found) throw new Error("No existe un UTxO escrow para esta partida.");
    if (found.datum.treasury !== this.treasury) throw new Error("El escrow usa una tesorería distinta de la configurada.");
    return found;
  }
}
