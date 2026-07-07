interface Props {
  /** The literal placeholder to show and insert, e.g. "{input}". */
  token: string;
  /** Called with the token when clicked (inserts it into the target field). */
  onInsert: (token: string) => void;
}

/**
 * A green, monospace placeholder hint (e.g. `{input}`, `{name}`) that inserts
 * itself into the associated field's caret when clicked. `onMouseDown` is
 * prevented so the click doesn't blur the field first (which would drop the
 * caret position — see {@link insertAtCaret}).
 */
export function PlaceholderHint({ token, onInsert }: Props) {
  return (
    <button
      type="button"
      onMouseDown={(e) => e.preventDefault()}
      onClick={() => onInsert(token)}
      className="font-mono text-accent hover:underline underline-offset-2 cursor-pointer"
    >
      {token}
    </button>
  );
}
