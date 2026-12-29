import { Bar, Wordmark } from "./bar";
import { Menu } from "./menu";
import { LanguageSwitch, ModeSwitch } from "./switches";

export function Header() {
  return (
    <Bar>
      <Menu />
      <Wordmark />
      <LanguageSwitch />
      <ModeSwitch />
    </Bar>
  );
}
