// Library entry point. Re-exports the framework-agnostic core so the package
// can be imported from a backend or a frontend:
//
//   import { MatchEscrow, ProtocolSettings } from "crypto-fighter-off-chain";
//
// Node-only helpers (reading the blueprint from disk, building a wallet from
// environment variables, persisting the Settings deployment) live behind the
// "crypto-fighter-off-chain/node" subpath so they never reach a browser
// bundle.
export * from "./contract.js";
export * from "./match-escrow.js";
export * from "./lending.js";
export * from "./loan-price.js";
export * from "./artifact-oracle.js";
export * from "./artifact-randomness.js";
export * from "./artifact-attributes.js";
export * from "./artifact-visuals.js";
export * from "./settings.js";
export * from "./yaci-provider.js";
