# finals-core v1.0.1, the reference

`finals-core-v1/` holds `src/ladder.js`, `src/rankings.js` and `src/teambuilder.js` with their typings and `LICENSE`, byte for byte as finals-core has them at tag `v1.0.1` (commit `9d65a846a263a01259964ce44b98896d0c276992`, <https://github.com/glyzer/finals-core>), by c22dragoon, under the ISC licence beside them. They are test data only: `test/equivalence.test.ts` (Q3) runs every flow through them and through this package and compares the two. Nothing under `src/` imports them.

`../v1/` holds finals-core's own three test files from the same tag, with only their import lines changed to this package's compat subpaths (Q1). `npm test` runs them with Node's test runner after the build.

Never edit these files: a change would make the comparison prove nothing.
