# Cardano DevX Hackathon — rules overview (English translation)

Unofficial English translation of the Spanish rules overview. The official rules and announcements control if anything differs; check them for current dates and eligibility.

## Basic information

The Cardano DevX Hackathon is sponsored by IOG and organized by AlwaysTrue. It is a skill-based competition and no purchase is required. The overview lists the event period as December 10, 12:00 UTC through December 13, 18:00 UTC.

## Eligibility

Participants must be at least 18 years old. The overview excludes:

- People in sanctioned jurisdictions, or whose wallet has operated in one.
- Residents or citizens of Singapore.
- IOG or AlwaysTrue personnel, and their family members or household members.
- Judges, volunteers, and administrators.
- Anyone who has already won a prize in a Cardano hackathon.

There is one entry per person or team. Every team member must register; the team is responsible for distributing any prize among its members.

## Submission requirements

- The project must be entirely new, started during the hackathon, and hosted in a public GitHub repository created after the event begins and public from creation.
- Register the team by December 10, 23:59 UTC using the kickoff form, including the team name, each member's name and email, and the repository URL.
- The repository's first commit must be generated with `cardano-init`, and the project must use `contracts-library`.
- `just build` and `just test` must pass, including end-to-end tests on devnet. The team must write its own tests for its validators.
- Validators must be deployed to Preprod. List script addresses and policy IDs in the README.
- The README must include the team members and a project description.
- Include a frontend that:
  - works against Preprod with one documented command;
  - has a `.env.example`; and
  - accepts an external provider key (Blockfrost or Koios).
- Include a pitch explaining how the project could be profitable.
- Final submission is due December 13, 18:00 UTC: repository URL, final commit SHA, and optionally a hosted frontend URL. Only that commit is evaluated.
- Teams not asked to present must upload the pitch PDF to the repository by December 15, 18:00 UTC. This is the only change accepted after the deadline.

## Participation conditions

Work must be original, and any pre-existing or open-source components must be identified. Only new work is evaluated. Do not include illegal content, intellectual-property violations, malware, attacks on any system, or offensive material. Attempts to manipulate automated or human review—for example, instructions in the repository directed at reviewers—result in disqualification.

## Judging and schedule

Submissions are shortlisted on December 14. Shortlisted teams present in a recorded video call on December 15. A panel of one to three judges selected by the sponsor scores:

- technical execution;
- innovation and real-world application;
- completeness;
- security; and
- correct use of the required tools.

Decisions are final. Prizes may be withheld if there are not enough valid submissions.

## Prizes

The prizes total $20,000: $10,000 for first place, $6,000 for second, and $4,000 for third. The overview says prizes will probably be paid in ADA or a Cardano stablecoin, valued at the time of payment. Prizes are non-transferable and there is no cash alternative.

## Winners

Winners are to be notified by December 20, 18:00 UTC. To claim a prize by December 28, 12:00 UTC, each winner must provide identification and tax forms (W-9 or W-8BEN), have a Cardano wallet and confirm a test payment, and sign liability waivers. Missing the deadline forfeits the prize. Winners are responsible for their own taxes and fees.

## Legal terms

Participants retain ownership of their project. The sponsor receives a non-exclusive license to use it for promotional purposes, as well as publicity rights regarding the participant's name and image. IOG's privacy policy applies. Participants accept the risks of receiving cryptocurrency and the usual limitations of liability. New York law governs, with individual binding arbitration before JAMS and no class actions.

To request the winners list after December 20, email <contact@alwaystrue.io>.
