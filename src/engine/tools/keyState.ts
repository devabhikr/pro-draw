/** Global modifier state shared between keyboard shortcuts and the workspace. */
export const keyState = {
  space: false,
  /** True once the canvas was panned while Space was held, so releasing Space does not toggle play. */
  spacePanned: false,
};
