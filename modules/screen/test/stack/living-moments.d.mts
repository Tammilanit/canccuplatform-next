// Types for living-moments.mjs, which runs as plain JavaScript inside the stack's containers; only
// what the TypeScript tests use.

/** The state the strip hands the page: the moment's claims (`living-food`, `living-result`). */
export function withMoments(view: string): <S>(s: S) => S;
