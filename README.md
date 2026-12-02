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
  budget is spent, then falls back to a ≤22-move search
  so no instance is ever left unanswered.
- **Three-axis search, forward and inverse** — the phase-1 subgroup is
  tied to the U/D axis, so the same cube is also solved with F/B and R/L as
  the phase-1 axis (whole-cube rotations, solutions mapped back and replayed
  on the original cube). Each axis is also tried on the inverse cube: a
  solution for the inverse, reversed and inverted move by move, solves the
  original, and the inverse search explores a genuinely different prefix
  tree. Budgets are split 80M / 5M / 5M / 5M / 5M / 5M nodes per cube
  (identity / F / R / F-inverse / R-inverse / identity-inverse): the
  identity axis needs the deep budget to reach i004's 15-move solution
  (d1=14, d2=1; it appears at 80M but not at 70M), while the other axes'
  discoveries already show at 5M. The extra axes find i003 19→16 and i005
  19→17; the inverses find i002 19→17, i006 20→19, i007 20→19, i010 19→17.
- **Deterministic** — the run is budgeted by node counts, never by the clock:
  two executions on the same set produce byte-identical outputs. No clock,
  no randomness, no network, no environment reads in the solver path.

All move and pruning tables are generated at runtime at startup (~1.5 s);
nothing is read from outside the repository.

## Local results (practice set)

| | Score | Moves (i001–i010) |
| --- | --- | --- |
| CubeSprint (this entry) | **781,084** | 16, 17, 16, 15, 17, 19, 19, 19, 19, 17 |
| House baseline (two-phase 1.0.0) | 564,967 | 21, 22, 22, 22, 22, 22, 22, 22, 22, 21 |

Verified with the kit scorer on the practice set: all 10 instances answered,
two runs byte-identical. Worst-first phase-1 ordering (round 5) moved the
score from 696,878 to 715,194: i004 drops from 20 moves to 15 (d1=14, d2=1).
The 135M-node worst-first variant scored 721,673 in ~41 s wall. The
three-axis search (round 6) adds the F/B and R/L phase-1 axes at 10M nodes
each beside the 85M-node identity axis: i003 19→16 and i005 19→17, i010
20→19, for 747,770 in ~31 s wall. The 135M split (100M/17.5M/17.5M) scored
752,005 in ~39 s wall, but the server's dev-phase grade run of it ended
timeout (run_completes), so the shipped split buys the wall margin back for
4,235 points (i006 19→20; its 19 needs an identity budget above 85M). Round
9 adds the inverse-cube searches: identity cut to 80M (still
keeps i004=15; 70M loses it), F/R and all three inverses at 5M each, same
105M total nodes, for 781,084 in ~33 s wall — i002 19→17, i006 20→19, i007
20→19, i010 19→17. The other 21 orientations were tried at 5M each, forward
and inverse, and found nothing better, so they are not run. Still below the
paid-places cutoff (843,270); the gap is structural (near-optimal solving
needed), but the entry beats the house baseline by 216,117.

## Run it

```sh
MAKEFUN_INPUT_DIR=practice/input MAKEFUN_OUTPUT_DIR=out node main.ts
```

## License

MIT — see [LICENSE](LICENSE).
