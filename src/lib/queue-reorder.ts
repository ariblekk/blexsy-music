export function reorderQueueWithIndex<T>(
  items: readonly T[],
  activeIndex: number,
  fromIndex: number,
  toIndex: number
): { items: T[]; activeIndex: number } {
  if (
    fromIndex === toIndex ||
    fromIndex < 0 ||
    toIndex < 0 ||
    fromIndex >= items.length ||
    toIndex >= items.length
  ) {
    return { items: [...items], activeIndex };
  }

  const next = [...items];
  const [moved] = next.splice(fromIndex, 1);
  next.splice(toIndex, 0, moved);

  let nextActive = activeIndex;
  if (activeIndex === fromIndex) {
    nextActive = toIndex;
  } else if (fromIndex < activeIndex && toIndex >= activeIndex) {
    nextActive = activeIndex - 1;
  } else if (fromIndex > activeIndex && toIndex <= activeIndex) {
    nextActive = activeIndex + 1;
  }

  return { items: next, activeIndex: nextActive };
}
