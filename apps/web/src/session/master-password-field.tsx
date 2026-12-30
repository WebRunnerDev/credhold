import Eye from "lucide-react/icons/eye";
import EyeOff from "lucide-react/icons/eye-off";
import { type ComponentProps, useEffect, useState } from "react";
import { Icon } from "../components/ui/icon";
import { IconButton } from "../components/ui/icon-button";
import { SECRET_FIELD, TextField } from "../components/ui/text-field";
import { useText } from "../shell/preferences";
import { PASSWORD_ID } from "./use-cleared-password";

type MasterPasswordFieldProps = Pick<
  ComponentProps<typeof TextField>,
  "error" | "errorElsewhere" | "onInput"
> & { isBusy: boolean };

/** The master password of an account that exists, with a button that reveals it. */
export function MasterPasswordField({ isBusy, ...props }: MasterPasswordFieldProps) {
  const { access: text } = useText();
  const [isRevealed, setRevealed] = useState(false);
  // It hides when it is submitted.
  useEffect(() => {
    if (isBusy) setRevealed(false);
  }, [isBusy]);
  return (
    <TextField
      id={PASSWORD_ID}
      label={text.masterPassword}
      type={isRevealed ? "text" : "password"}
      autoComplete="current-password"
      {...SECRET_FIELD}
      required
      readOnly={isBusy}
      action={
        <IconButton
          label={isRevealed ? text.hidePassword : text.showPassword}
          onClick={() => setRevealed(!isRevealed)}
        >
          <Icon of={isRevealed ? EyeOff : Eye} />
        </IconButton>
      }
      {...props}
    />
  );
}
