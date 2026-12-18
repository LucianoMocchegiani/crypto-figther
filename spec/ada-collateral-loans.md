# ADA-collateralized loans

## Status and scope

The local Aiken design/prototype is in progress. Off-chain P2P builders for offers, opening, repayment, and liquidation are implemented. The UI now wires Preprod offer creation and lender-only cancellation through the game's CIP-30 connection, but live transactions have not been tested end-to-end. CIP-30 does not distinguish Preprod from other testnets, so the client also verifies provider-visible wallet UTxOs before signing. Acceptance remains disabled because opening requires the publisher's co-signature and the validator does not authenticate the price UTxO.

The agreed test phase targets Preprod directly with test assets; Yaci is not required for this phase. The off-chain `fetchKrakenAdaUsd` adapter queries and validates ADA/USD status and trade age, but does not yet publish on-chain. The experiment proposes a centralized publisher in the style of Ouro and treats tUSDM as USD only under an explicit assumption. Koios Preprod confirms tUSDM's identity and decimals, but the test wallet's ability to obtain/use it has not been checked. This does not authorize deposits or valuable funds.

`on-chain/validators/lending.ak` validates individual offers, opening, repayment, and liquidation using a test price; `simulation/loans.mjs` remains a separate reference model. The prototype is unaudited and must not handle real funds. The goal is a market for individual loans: a lender funds a specific offer with stablecoin, and a borrower locks ADA as collateral to receive it.

This is not staking: locked ADA secures the debt; it is not liquidity lent to others. Borrowed capital comes from lenders or an explicitly defined treasury, never from collateralized ADA.

## Actors and assets

- **Borrower:** accepts an offer, locks ADA, and receives stablecoin; repays principal plus interest to recover ADA.
- **Lender:** supplies loan stablecoin and receives principal plus interest when repaid; bears any shortfall if liquidation does not recover everything.
- **Liquidator:** any participant may pay stablecoin against a liquidatable debt and receive ADA collateral under the configured incentive.
- **Protocol:** validators and price sources validate transitions. The game server only presents observed state; it does not custody funds, choose prices, or declare liquidations.
- **Reward NFT:** a cosmetic asset separate from the loan/collateral. It is not security, does not replace repayment, and does not promise market value.

The testnet loan proposes Moneta tUSDM with its value treated as USD 1:1 for the experiment only—not as a quote or parity guarantee. A direct query to [Koios Preprod `asset_info`](https://preprod.koios.rest/api/v1/asset_info) confirmed unit `e675b46e4d2242c991a8932a99db3044e80515ae14b4c4ccf6b3f4c9.0014df10745553444d`, `asset_name_ascii=tUSDM`, CIP-68 metadata with 6 decimals, reported total supply 20,120,457 tUSDM, and minting transaction `17c01db02b7ebaf34528188e6007c7beefa118c4b2a74d4a766a8fa4fc73e297` ([Preprod explorer](https://preprod.cardanoscan.io/transaction/17c01db02b7ebaf34528188e6007c7beefa118c4b2a74d4a766a8fa4fc73e297)). `asset_utxos` also returned unspent UTxOs for the asset. This confirms that the asset exists and has Preprod activity/supply, not that the team's wallet can receive it, that the faucet is currently available, or that tUSDM is pegged to USD. Production stablecoin and issuer, freeze, depeg, and liquidity risks remain undecided.

## Loan lifecycle

1. The lender creates an offer with available stablecoin, rate/interest, due date, minimum collateral, and liquidation rules. Terms cannot be changed after acceptance.
2. The borrower accepts an offer and locks ADA in the contract. At opening, LTV of maximum contractual debt (principal plus interest fixed for the full term) must not exceed **40%**. Future interest cannot be ignored when checking initial capacity.
3. The contract delivers stablecoin to the borrower and records debt, collateral, terms, lender, borrower, and due date.
4. The borrower may repay in stablecoin at any time. ADA is released only on full repayment, except ADA transferred in an authorized liquidation. Collateral cannot be withdrawn while debt remains.
5. Paying principal and interest in full closes the loan, returns remaining collateral, and enables the NFT rewards described below.
6. On default at maturity, the full debt becomes enforceable after a proposed **24-hour** grace period. Maturity default does not replace or delay liquidation caused by collateral risk.

Interest formula, accrual frequency, rounding, maximum rate, maximum term, and partial-payment treatment must be fixed in terms before implementation. Accrued interest is part of debt for LTV.

## Proposed price and thresholds

`LTV = total stablecoin debt / market value of locked ADA expressed in that stablecoin`.

- **Maximum LTV at opening:** 40%, calculated on all debt due at maturity (including agreed interest).
- **Partial liquidation allowed:** from 60% LTV.
- **Full liquidation allowed:** from 75% LTV, or after the maturity grace period.
- **Liquidator incentive:** 10% in ADA on the value of stablecoin actually applied to debt.
- **Target LTV after partial liquidation:** 50%.
- **Per-operation partial limit:** at most 50% of remaining debt. If this cannot reach the target, additional partial liquidations are allowed while the position remains above threshold.

These are conservative prototype starting parameters, not universal or production-ready. As design references, [FluidTokens on Cardano](https://docs.fluidtokens.com/cardano/lending/) documents liquidation from 80% LTV and a 10% penalty; [Aave](https://aave.com/help/borrowing/liquidations) liquidates based on health factor below 1 and configures thresholds by asset. Those values are not copied because they depend on asset, liquidity, oracle, and risk. ADA is volatile and local liquidity is untested; stress tests, slippage, and liquidation costs must inform revisions.

These are lab values for Yaci and the proposed testnet experiment; they still require financial/stress testing and are not production parameters. Exact debt to cancel must be calculated from validated price, incentive, current debt/interest, and available collateral; the transaction must never remove more ADA than authorized. Remaining collateral returns to borrower when the position closes.

From 75% LTV, full liquidation can close the position. If collateral is sufficient, the liquidator pays full debt and receives ADA up to value paid plus incentive; surplus goes back to borrower. If a sudden price drop leaves insufficient collateral, liquidation may consume all ADA, close the position, and record a lender loss; full recovery is not guaranteed and no debt against the borrower beyond collateral is created.

## Price and pauses

### Emergency pause through contracts-library Settings

The `lending` validator reads a Settings UTxO through `contracts-library-aiken`; its parameters fix the Settings NFT policy and name. If `pause_protocol` is active, it rejects only new openings (`Open`). Offer cancellation, repayment, and liquidation remain available during pause to avoid blocking debt repayment or collateral recovery. The opening builder includes Settings as a reference input; this route still needs Yaci testing.

### Testnet experiment (proposed agreement)

- Off-chain adapter `off-chain/src/loan-price.ts` queries Kraken `GET /0/public/AssetPairs?pair=ADAUSD` and `GET /0/public/Trades?pair=ADAUSD` ([Asset Pairs](https://docs.kraken.com/api/docs/rest-api/get-tradable-asset-pairs/), [Get Recent Trades](https://docs.kraken.com/api/docs/rest-api/get-recent-trades/)). It checks the pair is `ADA/USD` and `online`, selects the most recent trade, and rejects empty/invalid, future, or older-than-300-second prices. It returns micro-tUSDM units per ADA, conservatively truncated to six decimals, assuming testnet tUSDM = USD 1. The adapter only reads/validates a quote; it does not sign or publish transactions. Using only the latest trade is not an aggregate price and does not authenticate a quote on-chain, so this is restricted to the centralized Preprod experiment and is not production-suitable without further market/validation design.
- The test loan converts ADA/USD into tUSDM per ADA under the assumption tUSDM = USD 1. This does not prove tUSDM redemption, reserves, or parity and cannot be reused as a production decision.
- The backend keeps the publisher private key outside the browser and repository. Feed identity is fixed on-chain; the validator must accept only the authenticated feed UTxO, check inline datum, pair, positive price, units, and validity interval. Authenticating the feed UTxO requires an unforgeable identifier (e.g. a singleton feed NFT under a controlled policy); finding any inline datum or adding a publisher signature to a transaction is insufficient.
- If the publisher cannot update the feed or obtain a recent trade, it publishes no new price. Missing feed, unauthenticated UTxO, invalid data, or age above 300 seconds blocks opening and liquidation; repayment stays enabled and pause does not release collateral.
- A live adapter run returned an online pair and a trade 194,620 ms old; this is a point-in-time check, not sustained availability. The adapter checks status/freshness on every query, but Kraken remains centralized and is not approved for production. Before deployment confirm test wallet access to tUSDM, publisher availability in the environment, datum, feed policy/identifier, and timestamp. Limits, units, and failure policy must be tested on Yaci before Preprod transactions.

The current validator does not yet satisfy these properties: `trusted_price` trusts the publisher key as a signer of every transaction and accepts the first reference input with inline datum that does not contain the Settings NFT, without authenticating the feed, pair, or source timestamp. It must be replaced with validation of an identified feed UTxO before enabling testnet loans. Pausing liquidation during a sharp move may leave debt exposed; this is a pending risk, not cost-free protection.

## Artifact reward tickets

- The lending policy derives `loan_id = BLAKE2b-256("crypto-fighter/loan-id/v1" || tx_id[32] || output_index[8, unsigned big-endian])` from the consumed offer UTxO and mints a unique loan marker. Partial repayments/liquidations preserve it; valid closure burns it.
- Full repayment mints one unique reward ticket for the borrower and one for the lender. Liquidation mints only the lender ticket when the full debt is recovered; a shortfall grants no ticket. A liquidated borrower receives none.
- Ticket names derive from BLAKE2b-256(`"crypto-fighter/loan-reward/v1" || loan_id || role`), with role `0x00` for borrower and `0x01` for lender. Tickets are not artifact NFTs; the artifact request must consume the ticket and require the eligible holder's signature.
- The artifact request consumes and burns exactly one ticket under the configured official lending policy, fixes the holder as beneficiary, and mints one shell NFT after a signed oracle report. Timeout cancellation forfeits the ticket; it cannot be reused.
- The shell NFT has no attributes or metadata yet. The ticket and artifact mint do not change loan debt, collateral, price, liquidation incentives, or outcomes.

The configured lending reward policy ID must be verified by the consumer; do not trust a policy ID supplied only by a datum or caller.


## Local lab model

`simulation/loans.mjs` is an isolated reference using integer amounts (1 ADA = 1,000,000 lovelace; stablecoin has 6 decimals) and test quotes in stablecoin base units per ADA. It is not connected to Yaci, wallets, tokens, an oracle, lenders, or NFTs; opening a position only creates in-memory state.

For reproducibility, the simulation fixes simple term interest, linear to maturity and without compounding; partial payments apply to interest then principal; maximum initial LTV 40% including term interest; partial liquidation from 60%, targeting 50%, capped at 50% of debt per operation; full liquidation from 75% or after 24-hour grace; and 10% ADA incentive. If collateral cannot cover debt plus incentive, all available ADA is used and the difference is recorded as lender loss. Liquidation calculations require a positive, non-future quote no older than 300 seconds; repayment does not depend on it. Units, interest, freshness, and quote source are lab parameters, not production-approved values.

The local validator `on-chain/validators/lending.ak` supports funded offers in a parameterized stable unit and ADA collateral. An offer fixes principal, total repayment (principal plus interest), and due date; interest does not accrue on-chain. The lender signs when creating/funding the offer; the borrower signs to accept, without a second lender signature. The publisher/oracle key must also sign each opening; total repayment must be at most 40% of ADA value calculated from a test inline datum valid for up to 300 seconds. Opening also requires configured ContractsLibrary Settings not to be paused. This does not authenticate the price UTxO or its origin. Partial/full repayment does not need a price. Partial liquidation starts at 60%, aims at 50%, and cancels no more than 50% of debt per transaction; full liquidation is allowed from 75% or after 24-hour grace. Stable unit, data, and oracle key are test parameters, not connected to a deployed asset/feed; collateral reserves 2 ADA for minimum expenses. For Preprod, publisher-signature trust must be replaced by authentication of the dedicated feed UTxO proposed above; current validator terms remain a reduced lab version.

The hub's **Loans** view reads live funded offers from the configured Preprod lending address (`VITE_LENDING_SCRIPT_ADDRESS`) and stable unit (`VITE_LENDING_STABLE_UNIT`). A lender can publish a fixed principal, total repayment, and 1–365 day expiry, or cancel their own offer through CIP-30. Creation locks the stablecoin principal and a 2 ADA reserve; cancellation returns both, while the wallet pays network fees separately. Before signing, the client reconstructs the validator from public publisher and Settings deployment parameters, requires its address to match the configured script address, and checks wallet UTxOs against the Preprod provider. CIP-30 alone only reports a generic testnet ID and cannot distinguish Preprod, Preview, or Yaci. Borrower acceptance remains disabled while the publisher co-signature is required and the price UTxO is unauthenticated. The separate local simulator remains folded away by default; it uses editable quotes and fictional balances, submits no transactions, and loses state when reloading/closing the tab.

Off-chain builders implement offer creation, cancellation, opening, repayment, liquidation, and artifact requests. There are no Yaci end-to-end loan/artifact tests or publisher that emits a test price UTxO. The on-chain prototype mints loan reward tickets and a one-shot shell artifact NFT, but does not implement test stablecoin mint/control, an identified updatable feed NFT, fees, artifact attributes/metadata, deficit reserves, or verifiable publisher publication. Emergency pause via ContractsLibrary Settings blocks openings and the builder includes its reference input. The off-chain Kraken adapter only fetches price; it does not sign/publish UTxOs. Opening still requires a publisher signature per opening/liquidation and does not authenticate the price reference input. A centralized publisher, Kraken ADA/USD feed, and tUSDM = USD 1 are agreed only for a Preprod experiment; implementation and prerequisite checks remain outstanding.

## Security invariants

1. Each loan's ADA remains locked until full repayment or valid liquidation; the server cannot redirect funds to an arbitrary address.
2. Debt never decreases without receiving the corresponding stablecoin in the same transaction, including liquidator payments.
3. No opening above maximum LTV and no collateral withdrawal while debt remains.
4. Liquidation requires a valid price and LTV at/above threshold; stablecoin payment, debt reduction, incentive, and ADA output are validated atomically.
5. A debt/reward cannot be liquidated/issued twice; NFTs do not unlock or spend collateral.
6. Repayment does not depend on oracle availability. A transaction cannot charge fees, change terms, or route surplus to an address not committed in the offer.
7. Deposits are not risk-free: liquidation can be late, have no liquidator, or leave a shortfall after a sudden price drop.

## Out of scope

- Common liquidity pool, uncollateralized loans, ADA-denominated credit, ADA staking, guaranteed yield, or treasury coverage of deficits.
- NFT marketplace/sales, combat effects, server custody, or use of NFTs as collateral.
- Enabling loan operations on Preview, Preprod, or Mainnet before that network's security/deployment conditions are met. Preprod is the agreed test target and must use test assets only.

## Conditions still required before Preprod operation

1. Koios Preprod `asset_info` verified unit `e675b46e4d2242c991a8932a99db3044e80515ae14b4c4ccf6b3f4c9.0014df10745553444d`, name `tUSDM`, CIP-68 decimals 6, reported supply 20,120,457 tUSDM, and minting tx `17c01db02b7ebaf34528188e6007c7beefa118c4b2a74d4a766a8fa4fc73e297`; Koios `asset_utxos` returned unspent UTxOs. Still test receipt/spend from the actual test wallet and verify Moneta faucet availability. tUSDM = USD 1 is a test assumption only.
2. Implement and test adapter queries to Kraken `AssetPairs` and `Trades`, checks response/status, nonempty trade, and non-future timestamp no older than 300 seconds; API availability does not guarantee fresh trades. An exchange API and publisher are centralized; the latest trade is not an aggregate or authenticated on-chain feed.
3. Define/deploy the Preprod singleton feed identity, oracle address/script, publisher key, and update mechanism without exposing secrets; never trust an arbitrary reference input.
4. Fix datum, integer scale, timestamp/freshness window; cover update, pause, publisher outage, and extreme data.
5. Implement builders, integration, and Yaci suite; confirm Preprod connection, faucet, offer funding, and feed publication/query before public operations.
6. Fix interest and rules for term, maturity, grace, and partial repayment; local simple interest is not approved.
7. Define individual funding, offer expiry/cancellation, fees, and any treasury role.
8. Validate liquidation/rounding with real units, transaction costs, final thresholds, and deficit/surplus handling; lab rules need financial review.
9. Define NFT collection/policy, reward distribution/accumulation, and ownership checks for equipment.
10. Review validator, publisher, and economic limits before deploying valuable funds; Preprod uses test tokens only.

## Required verification before testnet

Validator/builder tests must cover: opening at/below and above maximum LTV calculated on total debt; authentic feed, wrong NFT/policy/address, invalid datum/pair/units, nonpositive price, future/stale timestamp, unauthorized publisher; repayment with/without oracle; positions just below/at/above 60% and 75%; target 50%, 10% incentive, 50% cap, repeated liquidations; insufficient/excess payment; collateral surplus; insufficient collateral after sudden drop; maturity and grace period; partial payments; exactly-once closure/reward mint; and rejection of withdrawal or double liquidation. Preprod integration must demonstrate actual feed publication and consumption before it is considered complete.
