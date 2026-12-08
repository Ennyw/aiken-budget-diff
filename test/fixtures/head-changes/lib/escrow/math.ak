/// Sum a list of lovelace amounts, rejecting negative entries.
pub fn total(xs: List<Int>) -> Int {
  when xs is {
    [] -> 0
    [x, ..rest] ->
      if x < 0 {
        fail @"negative amount"
      } else {
        x + total(rest)
      }
  }
}

/// Integer power by squaring, used for fee curves.
pub fn pow(base: Int, exp: Int) -> Int {
  if exp == 0 {
    1
  } else if exp % 2 == 0 {
    let half = pow(base, exp / 2)
    half * half
  } else {
    base * pow(base, exp - 1)
  }
}

test total_three() {
  total([1, 2, 3]) == 6
}

test pow_ten() {
  pow(2, 10) == 1024
}

test pow_zero() {
  pow(7, 0) == 1
}

fn constant(n: Int) -> Fuzzer<Int> {
  fn(prng) { Some((prng, n)) }
}

test prop_total_pair(n via constant(7)) {
  total([n, n]) == 2 * n
}
