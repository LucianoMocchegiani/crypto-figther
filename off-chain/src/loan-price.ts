const PAIR_URL = "https://api.kraken.com/0/public/AssetPairs?pair=ADAUSD";
const TRADES_URL = "https://api.kraken.com/0/public/Trades?pair=ADAUSD";
const MAX_AGE_MS = 300_000;
const PRICE_SCALE = 1_000_000n;

type KrakenPayload = { error?: unknown; result?: unknown };

function record(value: unknown): Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value))
    throw new Error("Respuesta inválida de Kraken");
  return value as Record<string, unknown>;
}

function scaledDecimal(value: unknown, scale: bigint): bigint {
  const text = typeof value === "number" && Number.isFinite(value) ? String(value) : value;
  if (typeof text !== "string" || text.length > 32 || !/^\d+(?:\.\d+)?$/.test(text))
    throw new Error("Precio/timestamp inválido de Kraken");
  const [whole, fraction = ""] = text.split(".");
  const digits = scale.toString().length - 1;
  return BigInt(whole!) * scale + BigInt((fraction.slice(0, digits) + "0".repeat(digits)).slice(0, digits) || "0");
}

function unwrap(payload: KrakenPayload): Record<string, unknown> {
  if (Array.isArray(payload.error) && payload.error.length > 0)
    throw new Error(`Kraken: ${payload.error.join(", ")}`);
  return record(payload.result);
}

async function request(url: string, fetcher: typeof fetch): Promise<Record<string, unknown>> {
  const response = await fetcher(url, { signal: AbortSignal.timeout(10_000) });
  if (!response.ok) throw new Error(`Kraken respondió HTTP ${response.status}`);
  return unwrap(await response.json() as KrakenPayload);
}

/** Returns micro-tUSDM per ADA, assuming 1 tUSDM = 1 USD for testnet only. */
export async function fetchKrakenAdaUsd(
  fetcher: typeof fetch = fetch,
  now = Date.now(),
): Promise<{ stableUnitsPerAda: number; observedAt: number }> {
  const pairs = await request(PAIR_URL, fetcher);
  const pair = record(pairs.ADAUSD);
  if (pair.altname !== "ADAUSD" || pair.wsname !== "ADA/USD" || pair.status !== "online")
    throw new Error("Kraken ADA/USD no está disponible");

  const trades = await request(TRADES_URL, fetcher);
  const rows = trades.ADAUSD;
  if (!Array.isArray(rows) || rows.length === 0)
    throw new Error("Kraken no devolvió operaciones ADA/USD");

  let latest: { price: bigint; observedAt: number } | undefined;
  for (const row of rows) {
    if (!Array.isArray(row) || !["string", "number"].includes(typeof row[0]) || !["string", "number"].includes(typeof row[2]))
      throw new Error("Operación ADA/USD inválida de Kraken");
    const price = scaledDecimal(row[0], PRICE_SCALE);
    const observedAt = Number(scaledDecimal(row[2], 1_000n));
    if (price <= 0n || !Number.isSafeInteger(observedAt))
      throw new Error("Operación ADA/USD inválida de Kraken");
    if (latest === undefined || observedAt > latest.observedAt) latest = { price, observedAt };
  }

  if (latest === undefined || latest.observedAt > now || now - latest.observedAt > MAX_AGE_MS)
    throw new Error("La última operación ADA/USD de Kraken está vencida o es futura");
  if (latest.price > BigInt(Number.MAX_SAFE_INTEGER))
    throw new Error("Precio ADA/USD excede el rango entero seguro");
  return { stableUnitsPerAda: Number(latest.price), observedAt: latest.observedAt };
}
