/// Sum a list of lovelace amounts.
pub fn total(xs: List<Int>) -> Int {
  when xs is {
    [] -> 0
    [x, ..rest] -> x + total(rest)
  }
}

/// Integer power, used for fee curves.
pub fn pow(base: Int, exp: Int) -> Int {
  if exp == 0 {
    1
  } else {
    base * pow(base, exp - 1)
  }
}

test total_three() {
  total([1, 2, 3]) == 6
}

test total_empty() {
  total([]) == 0
}

test pow_ten() {
  pow(2, 10) == 1024
}

fn constant(n: Int) -> Fuzzer<Int> {
  fn(prng) { Some((prng, n)) }
}

test prop_total_pair(n via constant(7)) {
  total([n, n]) == 2 * n
}
