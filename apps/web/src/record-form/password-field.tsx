import Eye from "lucide-react/icons/eye";
import EyeOff from "lucide-react/icons/eye-off";
import { useRef, useState } from "react";
import { Button } from "../components/ui/button";
import { Icon } from "../components/ui/icon";
import { IconButton } from "../components/ui/icon-button";
import { SECRET_FIELD, TextField } from "../components/ui/text-field";
import { useText } from "../shell/preferences";
import { PasswordGenerator } from "./password-generator";

const ID = "record-password";

interface PasswordFieldProps {
  value: string;
  isBusy: boolean;
  onChange: (value: string) => void;
}

/** The password of a login, with the generator under it. */
export function PasswordField({ value, isBusy, onChange }: PasswordFieldProps) {
  const { records, recordForm: text } = useText();
  const [isRevealed, setRevealed] = useState(false);
  const [isGenerating, setGenerating] = useState(false);
  const [isFilledIn, setFilledIn] = useState(false);
  const generatorButton = useRef<HTMLButtonElement>(null);

  const use = (password: string) => {
    onChange(password);
    setRevealed(true);
    setGenerating(false);
    setFilledIn(true);
    document.getElementById(ID)?.focus();
  };
  const close = () => {
    setGenerating(false);
    generatorButton.current?.focus();
  };

  return (
    <div className="grid gap-zsd-sm">
      <TextField
        id={ID}
        label={records.fields.password}
        type={isRevealed ? "text" : "password"}
        // So that the browser does not fill in the master password.
        autoComplete="new-password"
        {...SECRET_FIELD}
        readOnly={isBusy}
        value={value}
        onChange={({ target }) => {
          setFilledIn(false);
          onChange(target.value);
        }}
        action={
          <>
            <IconButton
              label={isRevealed ? text.hidePassword : text.showPassword}
              onClick={() => setRevealed(!isRevealed)}
            >
              <Icon of={isRevealed ? EyeOff : Eye} />
            </IconButton>
            <Button
              ref={generatorButton}
              variant="secondary"
              aria-expanded={isGenerating && !isBusy}
              disabled={isBusy}
              onClick={() => {
                setFilledIn(false);
                setGenerating(!isGenerating);
              }}
            >
              {text.generator.open}
            </Button>
          </>
        }
      />
      {isGenerating && !isBusy && <PasswordGenerator onUse={use} onClose={close} />}
      <p role="status" className="sr-only">
        {isFilledIn && text.generator.used}
      </p>
    </div>
  );
}
