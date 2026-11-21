// Stands in for the parts of the highlighter a view's page cannot use: compiled
// engines need a kind of code the page's policy refuses, and the regular-expression
// engine does the work without them.
export function createOnigurumaEngine(): never {
  throw new Error("this engine is not built into the view");
}
export default {};
