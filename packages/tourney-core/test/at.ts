/** `list[i]`, failing the test when it is missing (the lint forbids `list[i]!`). */
export function at<T>(list: readonly T[], i: number): T {
  const value = list[i];
  if (value === undefined) throw new Error(`nothing at ${i}`);
  return value;
}
