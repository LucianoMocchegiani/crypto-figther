# Cardano DevX Hackathon — delivery checklist

This checklist reflects repository evidence reviewed in `develop`; it is not proof that a requirement has been fulfilled. Recheck the official [hackathon rules](https://alwaystrue.io/hackathon), run the required commands, and verify deployment evidence for the exact final commit.

| Requirement | Current repository evidence | Remaining verification/action |
|---|---|---|
| Start with `cardano-init` and preserve it as the first commit | The README credits `cardano-init` for the initial scaffold. | Verify the first commit in the final submission history. |
| Use `contracts-library` | Integrated with the gift-card/Settings example; README marks it beta and unaudited. | Confirm the required use is acceptable for the final project. |
| `just build` and `just test` pass | Commands are defined at the repository root. | Not run as part of this documentation change; run on the final commit. |
| Write project-specific validator tests | Aiken tests are present in the match escrow, lending, and gift-card validator sources. | Run them as part of `just test`; confirm coverage meets the submission rules. |
| End-to-end tests on devnet | Yaci DevKit and integration-test workflows are present. | Run the required end-to-end path and record the result. |
| Deploy validators to Preprod and list script addresses/policy IDs | The README deployment table currently marks identifiers pending. | Deploy the exact parameterized scripts with tADA; verify on-chain and update the README. |
| Include project description and team in README | The README describes Crypto Fighter and lists the solo team member. | Recheck against the exact submission commit. |
| Frontend works against Preprod, one documented command, `.env.example`, external provider key | The repository has a web frontend, root `.env.example`, and a Preprod Compose/provider configuration using Demeter's Blockfrost-compatible API. | Verify the single-command requirement and end-to-end Preprod behavior; do not treat configuration as a successful test. |
| Include a profitability pitch | The README describes planned economic mechanisms and fees. | Verify that the required pitch/PDF exists and is included at the required time. |
| Register and submit on time | Not verifiable from repository contents. | Confirm team registration and submit the repository URL and exact final commit SHA by the official deadline. |

The settlement/escrow flow is a test-only prototype. The README records Preprod end-to-end settlement and the 0.3 ADA reserve/minimum-UTxO check as pending; do not use real ADA or treat this checklist as authorization to accept deposits.
