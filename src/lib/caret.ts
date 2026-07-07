/**
 * Insert `text` at the caret of an input/textarea (replacing any selection),
 * push the new value through React's controlled `onChange`, and restore the
 * caret just after the inserted text on the next frame (once React has
 * re-rendered the controlled value).
 *
 * Pair the trigger with `onMouseDown={(e) => e.preventDefault()}` so clicking it
 * doesn't blur the field first — which would drop the caret to the end.
 */
export function insertAtCaret(
  el: HTMLInputElement | HTMLTextAreaElement,
  text: string,
  onChange: (value: string) => void,
): void {
  const start = el.selectionStart ?? el.value.length;
  const end = el.selectionEnd ?? el.value.length;
  const next = el.value.slice(0, start) + text + el.value.slice(end);
  onChange(next);
  const caret = start + text.length;
  requestAnimationFrame(() => {
    el.focus();
    el.setSelectionRange(caret, caret);
  });
}
