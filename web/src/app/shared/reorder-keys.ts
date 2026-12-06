/** Lists whose last move by key is not on the screen yet. */
const moving = new WeakSet<Element>();

/**
 * The arrow keys on the drag handle of a row in a list reordered with CDK drag and drop: ArrowUp and ArrowDown move
 * the row one place (`move` gets its index and its new one; not past either end, other keys do nothing). The focus
 * follows the moved row: the list renders its rows again in the new order, then its handle at the new index takes it.
 * A key pressed again before that is ignored, as the row's index is the one before the move until then.
 */
export function moveByKey(
  event: KeyboardEvent,
  index: number,
  count: number,
  move: (from: number, to: number) => void,
): void {
  const step = event.key === 'ArrowUp' ? -1 : event.key === 'ArrowDown' ? 1 : 0;
  const to = index + step;
  if (step === 0 || to < 0 || to >= count) return;
  event.preventDefault();
  const list = (event.currentTarget as HTMLElement).closest('.cdk-drop-list')!;
  if (moving.has(list)) return;
  moving.add(list);
  move(index, to);
  // Angular renders the moved rows first: it was told of the change before this timer started
  setTimeout(() => {
    moving.delete(list);
    list.querySelectorAll<HTMLElement>('.cdk-drag-handle')[to].focus();
  });
}
