[![make.fun · rubiks-cube-solver-01-run-20261129](https://make.fun/badge/rubiks-cube-solver-01-run-20261129.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261129?ref=41fw6r6c)
[![rank](https://make.fun/badge/rubiks-cube-solver-01-run-20261129/hajilok/rubiks-cube-solver-01-run-20261129-r2/rank.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261129/leaderboard?ref=41fw6r6c)
[![reward](https://make.fun/badge/rubiks-cube-solver-01-run-20261129/hajilok/rubiks-cube-solver-01-run-20261129-r2/reward.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261129?ref=41fw6r6c)

# CubeSprint — A Two-Phase Solver That Hunts for Short Solutions

A from-scratch implementation of Herbert Kociemba's two-phase algorithm in a
single `main.ts` (Node 22, built-ins only, no dependencies). It reads each
scrambled cube from `/input/<id>/cube.txt`, searches for the shortest solution
it can find within a fixed node budget, verifies the solution by replaying it
on the cube, and writes it to `/output/<id>/solution.txt`.

## How it works

- **Cubie model** — the cube in corner/edge permutation + orientation form,
  with the six face turns as Kociemba's move cubes.
- **Phase 1** — iterative deepening into the `<U, D, R2, F2, L2, B2>` subgroup
  (all corners and edges oriented, slice edges in the slice), pruned by
  `(slice, twist)` and `(slice, flip)` tables.
- **Phase 2** — a second iterative-deepening search inside the subgroup,
  pruned by `(slice-perm, corner-perm, parity)` and
  `(slice-perm, edge-perm, parity)` tables, with the `URtoUL + UBtoDF → URtoDF`
  merge table.
- **Keep-shortest search** — unlike a first-solution solver, it keeps every
  solution it finds and keeps looking for shorter ones until its fixed node
  budget (50M nodes per cube) is spent, then falls back to a ≤22-move search
  so no instance is ever left unanswered.
- **Deterministic** — the run is budgeted by node counts, never by the clock:
  two executions on the same set produce byte-identical outputs. No clock,
  no randomness, no network, no environment reads in the solver path.

All move and pruning tables are generated at runtime at startup (~1.5 s);
nothing is read from outside the repository.

## Local results (practice set)

| | Score | Moves (i001–i010) |
| --- | --- | --- |
| CubeSprint (this entry) | **670,078** | 16, 20, 19, 20, 19, 20, 20, 19, 20, 20 |
| House baseline (two-phase 1.0.0) | 564,967 | 21, 22, 22, 22, 22, 22, 22, 22, 22, 21 |

Verified with the kit scorer on the practice set: all 10 instances answered,
two runs byte-identical (SHA-256), ~24 s per run on one CPU — well inside the
60 s wall budget.

## Run it

```sh
MAKEFUN_INPUT_DIR=practice/input MAKEFUN_OUTPUT_DIR=out node main.ts
```

## License

MIT — see [LICENSE](LICENSE).
