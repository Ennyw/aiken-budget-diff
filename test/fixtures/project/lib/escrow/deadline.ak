/// True when `now` is strictly before `deadline`.
pub fn before(now: Int, deadline: Int) -> Bool {
  now < deadline
}

/// Count how many deadlines in the list have already passed.
pub fn expired(now: Int, deadlines: List<Int>) -> Int {
  when deadlines is {
    [] -> 0
    [d, ..rest] -> {
      let passed = if before(now, d) {
        0
      } else {
        1
      }
      passed + expired(now, rest)
    }
  }
}

test before_deadline() {
  before(10, 20)
}

test expired_some() {
  expired(15, [10, 20, 5, 30]) == 2
}
