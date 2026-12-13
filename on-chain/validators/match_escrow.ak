use aiken/collection/list
use aiken/crypto.{VerificationKeyHash}
use aiken/interval
use cardano/address.{Address, VerificationKey}
use cardano/assets
use cardano/transaction.{
  InlineDatum, Output, OutputReference, Transaction, placeholder,
}

pub const funds = 1_000_000

pub const guarantee = 2_000_000

pub const deposit = funds + guarantee

pub const inline_datum_reserve = 300_000

pub const agreed_charge_multiplier = 2

pub const silence_charge_multiplier = 4

pub type Seat {
  Player0
  Player1
}

pub type Outcome {
  Draw
  Winner(Seat)
}

pub type MatchDatum {
  MatchDatum {
    match_id: ByteArray,
    player0: Address,
    player1: Address,
    treasury: Address,
    reserve_owner: Seat,
    deposited0: Bool,
    deposited1: Bool,
    funding_deadline: Int,
    judging_start: Int,
    judging_deadline: Int,
    claim0: Option<Outcome>,
    claim1: Option<Outcome>,
  }
}

pub type Action {
  Deposit(Seat)
  Claim(Seat, Outcome)
  RefundFunding
  CancelByAgreement
  Settle
}

fn is_key_address(addr: Address) -> Bool {
  when addr.payment_credential is {
    VerificationKey(_) -> True
    _ -> False
  }
}

fn signed_by(addr: Address, signatories: List<VerificationKeyHash>) -> Bool {
  when addr.payment_credential is {
    VerificationKey(key_hash) -> list.has(signatories, key_hash)
    _ -> False
  }
}

fn expected_locked(datum: MatchDatum) -> Int {
  inline_datum_reserve + if datum.deposited0 {
    deposit
  } else {
    0
  } + if datum.deposited1 {
    deposit
  } else {
    0
  }
}

fn reserve_for(datum: MatchDatum, seat: Seat) -> Int {
  if datum.reserve_owner == seat {
    inline_datum_reserve
  } else {
    0
  }
}

fn valid_terms(datum: MatchDatum) -> Bool {
  and {
    datum.match_id != #"",
    datum.player0 != datum.player1,
    datum.player0 != datum.treasury,
    datum.player1 != datum.treasury,
    is_key_address(datum.player0),
    is_key_address(datum.player1),
    is_key_address(datum.treasury),
    datum.funding_deadline > 0,
    datum.judging_start == datum.funding_deadline + 360_000,
    datum.judging_deadline == datum.judging_start + 600_000,
    when (datum.deposited0, datum.deposited1) is {
      (True, False) -> datum.reserve_owner == Player0
      (False, True) -> datum.reserve_owner == Player1
      (True, True) -> True
      (False, False) -> False
    },
  }
}

fn continuing_output(input: Output, tx: Transaction) -> Output {
  expect [output] = list.filter(
    tx.outputs,
    fn(o) { o.address == input.address },
  )
  output
}

fn lovelace_to(addr: Address, tx: Transaction) -> Int {
  list.foldl(
    tx.outputs,
    0,
    fn(output, total) {
      if output.address == addr {
        total + assets.lovelace_of(output.value)
      } else {
        total
      }
    },
  )
}

fn output_to(addr: Address, amount: Int, tx: Transaction) -> Bool {
  lovelace_to(addr, tx) >= amount
}

fn output_at_least(addr: Address, minimum: Int, tx: Transaction) -> Bool {
  lovelace_to(addr, tx) >= minimum
}

fn treasury_output(addr: Address, minimum: Int, tx: Transaction) -> Bool {
  lovelace_to(addr, tx) >= minimum
}

// change can create multiple outputs at a player's address; the validator checks their combined ADA.

fn settle_agreed(datum: MatchDatum, tx: Transaction) -> Bool {
  let charge = agreed_charge_multiplier * tx.fee
  expect charge <= guarantee
  expect Some(_) = datum.claim0
  expect Some(result) = datum.claim1
  let (p0funds, p1funds) = when result is {
    Draw -> (funds, funds)
    Winner(Player0) -> (2 * funds, 0)
    Winner(Player1) -> (0, 2 * funds)
  }
  and {
    output_at_least(datum.player0, guarantee - charge + p0funds + reserve_for(datum, Player0), tx),
    output_at_least(datum.player1, guarantee - charge + p1funds + reserve_for(datum, Player1), tx),
    treasury_output(datum.treasury, 3 * tx.fee, tx),
  }
}

fn settle_silence(datum: MatchDatum, tx: Transaction) -> Bool {
  let charge = silence_charge_multiplier * tx.fee
  expect charge <= guarantee
  and {
    output_at_least(datum.player0, funds + guarantee - charge + reserve_for(datum, Player0), tx),
    output_at_least(datum.player1, funds + guarantee - charge + reserve_for(datum, Player1), tx),
    treasury_output(datum.treasury, 2 * charge - tx.fee, tx),
  }
}

fn refund_both(datum: MatchDatum, tx: Transaction) -> Bool {
  and {
    output_to(datum.player0, deposit + reserve_for(datum, Player0), tx),
    output_to(datum.player1, deposit + reserve_for(datum, Player1), tx),
  }
}

fn valid_settlement(datum: MatchDatum, input: Output, tx: Transaction) -> Bool {
  expect input.value == assets.from_lovelace(expected_locked(datum))
  let after_deadline = interval.is_entirely_after(
    tx.validity_range,
    datum.judging_deadline,
  )
  and {
    when (datum.claim0, datum.claim1) is {
      (None, None) -> after_deadline && settle_silence(datum, tx)
      (Some(a), Some(b)) ->
        if a == b {
          interval.is_entirely_after(tx.validity_range, datum.judging_start) && settle_agreed(
            datum,
            tx,
          )
        } else {
          after_deadline && refund_both(datum, tx)
        }
      _ -> after_deadline && refund_both(datum, tx)
    },
    list.filter(tx.outputs, fn(o) { o.address == input.address }) == [],
  }
}

validator match_escrow {
  spend(
    datum: Option<MatchDatum>,
    action: Action,
    own_ref: OutputReference,
    tx: Transaction,
  ) {
    expect Some(current) = datum
    expect valid_terms(current)
    expect Some(input) = list.find(
      tx.inputs,
      fn(input) { input.output_reference == own_ref },
    )
    let now_before = interval.is_entirely_before
    let now_after = interval.is_entirely_after
    when action is {
      Deposit(seat) -> {
        expect current.deposited0 != current.deposited1
        expect now_before(tx.validity_range, current.funding_deadline)
        let (next, signer) = when seat is {
          Player0 -> {
            expect !current.deposited0 && current.deposited1
            (MatchDatum { ..current, deposited0: True }, current.player0)
          }
          Player1 -> {
            expect current.deposited0 && !current.deposited1
            (MatchDatum { ..current, deposited1: True }, current.player1)
          }
        }
        expect signed_by(signer, tx.extra_signatories)
        let output = continuing_output(input.output, tx)
        expect InlineDatum(next_data) = output.datum
        expect next_data == next
        output.value == assets.from_lovelace(expected_locked(next)) && input.output.value == assets.from_lovelace(
          expected_locked(current),
        )
      }
      Claim(seat, outcome) -> {
        expect current.deposited0 && current.deposited1
        expect now_after(tx.validity_range, current.judging_start)
        expect now_before(tx.validity_range, current.judging_deadline)
        let (next, signer) = when seat is {
          Player0 -> {
            expect current.claim0 == None
            (MatchDatum { ..current, claim0: Some(outcome) }, current.player0)
          }
          Player1 -> {
            expect current.claim1 == None
            (MatchDatum { ..current, claim1: Some(outcome) }, current.player1)
          }
        }
        expect signed_by(signer, tx.extra_signatories)
        let output = continuing_output(input.output, tx)
        expect InlineDatum(next_data) = output.datum
        expect next_data == next
        input.output.value == assets.from_lovelace(expected_locked(current)) && output.value == input.output.value
      }
      RefundFunding -> {
        expect current.deposited0 != current.deposited1
        expect now_after(tx.validity_range, current.funding_deadline)
        let (recipient, expected) = if current.deposited0 {
          (current.player0, deposit)
        } else {
          (current.player1, deposit)
        }
        input.output.value == assets.from_lovelace(expected_locked(current)) && output_to(
          recipient,
          expected + inline_datum_reserve,
          tx,
        ) && list.filter(
          tx.outputs,
          fn(o) { o.address == input.output.address },
        ) == []
      }
      CancelByAgreement -> {
        expect current.deposited0 && current.deposited1
        expect signed_by(current.player0, tx.extra_signatories)
        expect signed_by(current.player1, tx.extra_signatories)
        input.output.value == assets.from_lovelace(expected_locked(current)) && output_to(
          current.player0,
          deposit + reserve_for(current, Player0),
          tx,
        ) && output_to(
          current.player1,
          deposit + reserve_for(current, Player1),
          tx,
        ) && list.filter(
          tx.outputs,
          fn(o) { o.address == input.output.address },
        ) == []
      }
      Settle -> {
        expect current.deposited0 && current.deposited1
        valid_settlement(current, input.output, tx)
      }
    }
  }

  else(_) {
    fail
  }
}

const test_match_id =
  #"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"

const test_player0 = #"00000000000000000000000000000000000000000000000000000000"

const test_player1 = #"11111111111111111111111111111111111111111111111111111111"

const test_treasury =
  #"44444444444444444444444444444444444444444444444444444444"

const test_script = #"22222222222222222222222222222222222222222222222222222222"

fn initial_datum(deposited0: Bool, deposited1: Bool) -> MatchDatum {
  MatchDatum {
    match_id: test_match_id,
    player0: address.from_verification_key(test_player0),
    player1: address.from_verification_key(test_player1),
    treasury: address.from_verification_key(test_treasury),
    reserve_owner: Player0,
    deposited0,
    deposited1,
    funding_deadline: 1_000_000,
    judging_start: 1_360_000,
    judging_deadline: 1_960_000,
    claim0: None,
    claim1: None,
  }
}

fn escrow_input(
  own_ref: OutputReference,
  datum: MatchDatum,
) -> transaction.Input {
  transaction.Input {
    output_reference: own_ref,
    output: Output {
      address: address.from_script(test_script),
      value: assets.from_lovelace(expected_locked(datum)),
      datum: InlineDatum(datum),
      reference_script: None,
    },
  }
}

fn test_ref() -> OutputReference {
  OutputReference {
    transaction_id: #"3333333333333333333333333333333333333333333333333333333333333333",
    output_index: 0,
  }
}

fn tx_with_range(
  outputs: List<Output>,
  signatories: List<VerificationKeyHash>,
  lower: Int,
  upper: Int,
) -> Transaction {
  Transaction {
    ..placeholder,
    outputs,
    extra_signatories: signatories,
    validity_range: interval.between(lower, upper),
  }
}

fn state_output(datum: MatchDatum) -> Output {
  Output {
    address: address.from_script(test_script),
    value: assets.from_lovelace(expected_locked(datum)),
    datum: InlineDatum(datum),
    reference_script: None,
  }
}

test player1_can_fund_after_player0_before_deadline() {
  let current = initial_datum(True, False)
  let next = MatchDatum { ..current, deposited1: True }
  let tx = tx_with_range([state_output(next)], [test_player1], 100, 200)
  match_escrow.spend(
    Some(current),
    Deposit(Player1),
    test_ref(),
    Transaction {
      ..tx,
      inputs: [escrow_input(test_ref(), initial_datum(True, False))],
    },
  )
}

test player0_can_record_a_claim() {
  let current = initial_datum(True, True)
  let next = MatchDatum { ..current, claim0: Some(Winner(Player1)) }
  let tx = tx_with_range(
    [state_output(next)],
    [test_player0],
    1_360_001,
    1_360_100,
  )
  match_escrow.spend(
    Some(current),
    Claim(Player0, Winner(Player1)),
    test_ref(),
    Transaction { ..tx, inputs: [escrow_input(test_ref(), current)] },
  )
}

test fail_deposit_signed_by_wrong_player() fail {
  let current = initial_datum(True, False)
  let next = MatchDatum { ..current, deposited1: True }
  let tx = tx_with_range([state_output(next)], [test_player0], 100, 200)
  match_escrow.spend(
    Some(current),
    Deposit(Player1),
    test_ref(),
    Transaction { ..tx, inputs: [escrow_input(test_ref(), current)] },
  )
}

test fail_late_deposit() fail {
  let current = initial_datum(True, False)
  let next = MatchDatum { ..current, deposited1: True }
  let tx = tx_with_range(
    [state_output(next)],
    [test_player1],
    1_000_001,
    1_000_100,
  )
  match_escrow.spend(
    Some(current),
    Deposit(Player1),
    test_ref(),
    Transaction { ..tx, inputs: [escrow_input(test_ref(), current)] },
  )
}

test fail_claim_before_judging() fail {
  let current = initial_datum(True, True)
  let next = MatchDatum { ..current, claim0: Some(Draw) }
  let tx = tx_with_range(
    [state_output(next)],
    [test_player0],
    1_000_001,
    1_000_100,
  )
  match_escrow.spend(
    Some(current),
    Claim(Player0, Draw),
    test_ref(),
    Transaction { ..tx, inputs: [escrow_input(test_ref(), current)] },
  )
}

test fail_refund_before_funding_deadline() fail {
  let current = initial_datum(True, False)
  let tx = tx_with_range(
    [
      Output {
        address: current.player0,
        value: assets.from_lovelace(deposit + inline_datum_reserve),
        datum: transaction.NoDatum,
        reference_script: None,
      },
    ],
    [],
    999_900,
    999_999,
  )
  match_escrow.spend(
    Some(current),
    RefundFunding,
    test_ref(),
    Transaction { ..tx, inputs: [escrow_input(test_ref(), current)] },
  )
}

test refund_unfunded_match_to_original_player() {
  let current = initial_datum(True, False)
  let tx = tx_with_range(
    [
      Output {
        address: current.player0,
        value: assets.from_lovelace(deposit + inline_datum_reserve),
        datum: transaction.NoDatum,
        reference_script: None,
      },
    ],
    [],
    1_000_001,
    1_000_100,
  )
  match_escrow.spend(
    Some(current),
    RefundFunding,
    test_ref(),
    Transaction { ..tx, inputs: [escrow_input(test_ref(), current)] },
  )
}

test fail_if_reserve_owner_is_not_the_initial_depositor() fail {
  let current = MatchDatum {
    ..initial_datum(True, False),
    reserve_owner: Player1,
  }
  let tx = tx_with_range([], [], 1_000_001, 1_000_100)
  match_escrow.spend(
    Some(current),
    RefundFunding,
    test_ref(),
    Transaction { ..tx, inputs: [escrow_input(test_ref(), current)] },
  )
}

test fail_if_refund_redirects_deposit() fail {
  let current = initial_datum(True, False)
  let tx = tx_with_range(
    [
      Output {
        address: current.player1,
        value: assets.from_lovelace(deposit),
        datum: transaction.NoDatum,
        reference_script: None,
      },
    ],
    [],
    1_000_001,
    1_000_100,
  )
  match_escrow.spend(
    Some(current),
    RefundFunding,
    test_ref(),
    Transaction { ..tx, inputs: [escrow_input(test_ref(), current)] },
  )
}

test cancel_accepts_player_change_alongside_full_refunds() {
  let current = initial_datum(True, True)
  let tx = tx_with_range(
    [
      Output {
        address: current.player0,
        value: assets.from_lovelace(deposit + inline_datum_reserve),
        datum: transaction.NoDatum,
        reference_script: None,
      },
      Output {
        address: current.player0,
        value: assets.from_lovelace(500_000),
        datum: transaction.NoDatum,
        reference_script: None,
      },
      Output {
        address: current.player1,
        value: assets.from_lovelace(deposit),
        datum: transaction.NoDatum,
        reference_script: None,
      },
    ],
    [test_player0, test_player1],
    1_000,
    1_100,
  )
  match_escrow.spend(
    Some(current),
    CancelByAgreement,
    test_ref(),
    Transaction { ..tx, inputs: [escrow_input(test_ref(), current)] },
  )
}

test fail_agreed_settlement_without_both_claims() fail {
  let current = MatchDatum {
    ..initial_datum(True, True),
    claim0: Some(Winner(Player0)),
  }
  let tx = tx_with_range([], [], 1_360_001, 1_360_100)
  match_escrow.spend(
    Some(current),
    Settle,
    test_ref(),
    Transaction { ..tx, inputs: [escrow_input(test_ref(), current)] },
  )
}

test fail_agreed_settlement_for_conflicting_claims_before_timeout() fail {
  let current = MatchDatum {
    ..initial_datum(True, True),
    claim0: Some(Winner(Player0)),
    claim1: Some(Winner(Player1)),
  }
  let tx = tx_with_range([], [], 1_360_001, 1_360_100)
  match_escrow.spend(
    Some(current),
    Settle,
    test_ref(),
    Transaction { ..tx, inputs: [escrow_input(test_ref(), current)] },
  )
}

test output_lookup_for_unilateral_refund() {
  let current = initial_datum(True, True)
  let tx = tx_with_range(
    [
      Output {
        address: current.player0,
        value: assets.from_lovelace(deposit + inline_datum_reserve),
        datum: transaction.NoDatum,
        reference_script: None,
      },
      Output {
        address: current.player1,
        value: assets.from_lovelace(deposit),
        datum: transaction.NoDatum,
        reference_script: None,
      },
    ],
    [],
    1_960_001,
    1_960_100,
  )
  output_to(current.player0, deposit + inline_datum_reserve, tx) && output_to(
    current.player1,
    deposit,
    tx,
  )
}

test unilateral_claim_refunds_both_players_after_deadline() {
  let current = MatchDatum {
    ..initial_datum(True, True),
    claim0: Some(Winner(Player0)),
  }
  let tx = tx_with_range(
    [
      Output {
        address: current.player0,
        value: assets.from_lovelace(deposit + inline_datum_reserve),
        datum: transaction.NoDatum,
        reference_script: None,
      },
      Output {
        address: current.player1,
        value: assets.from_lovelace(deposit),
        datum: transaction.NoDatum,
        reference_script: None,
      },
    ],
    [],
    1_960_001,
    1_960_100,
  )
  match_escrow.spend(
    Some(current),
    Settle,
    test_ref(),
    Transaction { ..tx, inputs: [escrow_input(test_ref(), current)] },
  )
}

test conflicting_claims_refund_both_players_after_deadline() {
  let current = MatchDatum {
    ..initial_datum(True, True),
    claim0: Some(Winner(Player0)),
    claim1: Some(Winner(Player1)),
  }
  let tx = tx_with_range(
    [
      Output {
        address: current.player0,
        value: assets.from_lovelace(deposit + inline_datum_reserve),
        datum: transaction.NoDatum,
        reference_script: None,
      },
      Output {
        address: current.player1,
        value: assets.from_lovelace(deposit),
        datum: transaction.NoDatum,
        reference_script: None,
      },
    ],
    [],
    1_960_001,
    1_960_100,
  )
  match_escrow.spend(
    Some(current),
    Settle,
    test_ref(),
    Transaction { ..tx, inputs: [escrow_input(test_ref(), current)] },
  )
}

test settle_agreed_winner_and_route_fee_revenue() {
  let current = MatchDatum {
    ..initial_datum(True, True),
    claim0: Some(Winner(Player0)),
    claim1: Some(Winner(Player0)),
  }
  let tx = tx_with_range(
    [
      Output {
        address: current.player0,
        value: assets.from_lovelace(2 * funds + guarantee - 2 * 100_000 + inline_datum_reserve),
        datum: transaction.NoDatum,
        reference_script: None,
      },
      Output {
        address: current.player1,
        value: assets.from_lovelace(guarantee - 2 * 100_000),
        datum: transaction.NoDatum,
        reference_script: None,
      },
      Output {
        address: current.treasury,
        value: assets.from_lovelace(1_000_000),
        datum: transaction.NoDatum,
        reference_script: None,
      },
    ],
    [],
    1_360_001,
    1_360_100,
  )
  let tx = Transaction {
    ..tx,
    fee: 100_000,
    inputs: [escrow_input(test_ref(), current)],
  }
  match_escrow.spend(Some(current), Settle, test_ref(), tx)
}

test settle_silence_after_judging_deadline() {
  let current = initial_datum(True, True)
  let tx = tx_with_range(
    [
      Output {
        address: current.player0,
        value: assets.from_lovelace(funds + guarantee - 4 * 500_000 + inline_datum_reserve),
        datum: transaction.NoDatum,
        reference_script: None,
      },
      Output {
        address: current.player1,
        value: assets.from_lovelace(funds + guarantee - 4 * 500_000),
        datum: transaction.NoDatum,
        reference_script: None,
      },
      Output {
        address: current.treasury,
        value: assets.from_lovelace(3_500_000),
        datum: transaction.NoDatum,
        reference_script: None,
      },
    ],
    [],
    1_960_001,
    1_960_100,
  )
  let tx = Transaction {
    ..tx,
    fee: 500_000,
    inputs: [escrow_input(test_ref(), current)],
  }
  match_escrow.spend(Some(current), Settle, test_ref(), tx)
}
