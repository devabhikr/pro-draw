let counter = 0;

/** Short, collision-resistant ids suitable for document entities. */
export function uid(prefix = ''): string {
  counter = (counter + 1) % 0xffff;
  const rand = Math.random().toString(36).slice(2, 8);
  return `${prefix}${Date.now().toString(36)}${counter.toString(36)}${rand}`;
}
