import Check from "lucide-react/icons/check";
import Copy from "lucide-react/icons/copy";
import Eye from "lucide-react/icons/eye";
import EyeOff from "lucide-react/icons/eye-off";
import { type ReactNode, useLayoutEffect, useRef, useState } from "react";
import { Button } from "../components/ui/button";
import { Icon } from "../components/ui/icon";
import { IconButton } from "../components/ui/icon-button";
import { FieldNote } from "../components/ui/text-field";
import { cn } from "../lib/class-names";
import { animate } from "../lib/motion";
import { useText } from "../shell/preferences";
import type { RecordField } from "./record-fields";
import type { CopyResult } from "./use-copy";

interface FieldRowProps {
  field: RecordField;
  /** Of the last copy, if it was of this field. */
  result: CopyResult | undefined;
  onCopy: (field: RecordField) => void;
}

/** A field with its actions, for a description list. */
export function FieldRow({ field, result, onCopy }: FieldRowProps) {
  const { records: text } = useText();
  const [isRevealed, setRevealed] = useState(false);
  const { label, value, isSecret, isData, isMain } = field;
  const copied = result?.isCopied ? result : undefined;
  return (
    <div data-step className="grid gap-zsd-xs">
      <dt className="font-zsd-label-md text-muted-foreground text-zsd-label-md">{label}</dt>
      <dd
        className={cn(
          "flex min-w-0 items-start gap-zsd-xs",
          isSecret && "rounded-zsd-sm border border-input bg-muted pl-zsd-md",
        )}
      >
        <div
          className={cn(
            "min-w-0 flex-1 self-center whitespace-pre-wrap py-zsd-xs",
            isSecret || isData ? "break-all font-zsd-data-md text-zsd-data-md" : "wrap-anywhere",
          )}
        >
          {isSecret ? <Secret value={value} isRevealed={isRevealed} /> : value}
        </div>
        {isSecret && (
          <IconButton
            label={isRevealed ? text.hide(label) : text.show(label)}
            onClick={() => setRevealed(!isRevealed)}
          >
            <Icon of={isRevealed ? EyeOff : Eye} />
          </IconButton>
        )}
        {isMain ? (
          <MainCopy label={text.copyField(label)} copied={copied} onClick={() => onCopy(field)} />
        ) : (
          <div className="relative">
            {copied && (
              // Over the value and not beside it, so that a long one is not wrapped anew.
              <Rising
                key={copied.attempt}
                className={cn(
                  "absolute inset-y-0 right-full px-zsd-sm font-zsd-label-md text-zsd-label-md text-zsd-success",
                  isSecret ? "bg-muted" : "bg-background",
                )}
              >
                <Icon of={Check} />
                {text.copied}
              </Rising>
            )}
            <IconButton label={text.copyField(label)} onClick={() => onCopy(field)}>
              <Icon of={Copy} />
            </IconButton>
          </div>
        )}
      </dd>
      {result && !result.isCopied && <FieldNote isError>{text.notCopied}</FieldNote>}
    </div>
  );
}

/** A plate crosses the value and uncovers it. Hiding is immediate. */
function Secret({ value, isRevealed }: { value: string; isRevealed: boolean }) {
  const { records: text } = useText();
  if (!isRevealed) {
    return (
      <>
        {/* As many for any value: the length is a part of the secret. */}
        <span aria-hidden>{"•".repeat(12)}</span>
        <span className="sr-only">{text.hidden}</span>
      </>
    );
  }
  return (
    <span className="relative block">
      <span className="block animate-uncover">{value}</span>
      <span
        aria-hidden
        className="absolute inset-0 animate-plate bg-foreground [clip-path:inset(0_0_0_100%)]"
      />
    </span>
  );
}

interface MainCopyProps {
  label: string;
  copied: CopyResult | undefined;
  onClick: () => void;
}

/** The one accent action of the view. Its result takes the place of its text, in the same width. */
function MainCopy({ label, copied, onClick }: MainCopyProps) {
  const { records: text } = useText();
  return (
    <Button aria-label={label} onClick={onClick}>
      <span className="grid *:col-start-1 *:row-start-1">
        <span className={cn("flex items-center gap-zsd-sm", copied && "invisible")}>
          <Icon of={Copy} />
          {text.copy}
        </span>
        {copied ? (
          <Rising key={copied.attempt}>
            <Icon of={Check} />
            {text.copied}
          </Rising>
        ) : (
          <span className="invisible flex items-center gap-zsd-sm">
            <Icon of={Check} />
            {text.copied}
          </span>
        )}
      </span>
    </Button>
  );
}

/** The result of a copy, which moves up into the action. */
function Rising({ className, children }: { className?: string; children: ReactNode }) {
  const element = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    const from = { transform: "translateY(100%)", opacity: 0 };
    if (element.current) animate(element.current, [from, { transform: "none" }], "base");
  }, []);
  return (
    <span ref={element} className={cn("flex items-center gap-zsd-sm", className)}>
      {children}
    </span>
  );
}
