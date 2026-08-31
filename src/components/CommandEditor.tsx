import { useRef } from "react";
import { RotateCcw } from "lucide-react";
import { useTranslation } from "react-i18next";
import { PlaceholderHint } from "./PlaceholderHint";
import { insertAtCaret } from "@/lib/caret";

interface Props {
  command: string;
  onChange: (cmd: string) => void;
  onReset: () => void;
  isDirty: boolean;
}

export function CommandEditor({ command, onChange, onReset, isDirty }: Props) {
  const { t } = useTranslation();
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const insert = (token: string) => {
    if (textareaRef.current) insertAtCaret(textareaRef.current, token, onChange);
  };
  return (
    // mt-3 doubles the parent's gap-3: the command section needs to read as
    // its own block, clearly separated from the template/preset buttons above.
    <div className="mt-3 flex flex-col gap-2">
      {/* The hint sits beside the label rather than under the field: it reads as
          a caption for the input, and the textarea keeps the last word. */}
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
        <label className="text-xs text-muted uppercase tracking-wide">
          {t("command.label")}
        </label>
        <p className="text-xs text-muted">
          {t("command.helpBefore")}{" "}
          <PlaceholderHint token="{input}" onInsert={insert} />{" "}
          {t("command.helpMid")}{" "}
          <PlaceholderHint token="{output}" onInsert={insert} />{" "}
          {t("command.helpAfter")}
        </p>
      </div>
      {/* block on the textarea: without it the inline-block baseline leaves
          ~8px of dead space under the field, inside this wrapper. */}
      <div className="relative">
        <span className="absolute left-3 top-2.5 text-accent font-mono text-sm select-none pointer-events-none">
          $
        </span>
        <textarea
          ref={textareaRef}
          value={command}
          onChange={(e) => onChange(e.target.value)}
          spellCheck={false}
          rows={4}
          className="block w-full pl-7 pr-3 py-2.5 rounded-[10px] border border-white/8 bg-term-bg text-term-fg font-mono text-sm resize-none outline-none focus:border-accent/40 transition-colors"
          placeholder="ffmpeg -i {input} ... {output}"
        />
        {isDirty && (
          // Parked in the field's own bottom-right corner. bg-term-bg keeps a
          // command long enough to reach the last line from running under it.
          <button
            onClick={onReset}
            className="absolute bottom-2 right-4 flex items-center gap-1 rounded bg-term-bg py-0.5 pl-2 text-xs text-muted transition-colors hover:text-fg"
          >
            <RotateCcw className="w-3 h-3" />
            {t("command.reset")}
          </button>
        )}
      </div>
    </div>
  );
}
