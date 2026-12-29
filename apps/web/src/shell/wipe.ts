import { useEffect } from "react";
import { isStill } from "../lib/motion";

const WIPED = new Set(["/", "/register"]);

interface Navigation {
  fromLocation?: { pathname: string };
  toLocation: { pathname: string };
  pathChanged: boolean;
}

/**
 * The name of the transition between two pages, or false for none. The plate itself is in base.css
 * of the design package.
 */
export function wipeBetween({ fromLocation, toLocation, pathChanged }: Navigation) {
  const isWiped =
    pathChanged &&
    fromLocation !== undefined &&
    WIPED.has(fromLocation.pathname) &&
    WIPED.has(toLocation.pathname) &&
    !isStill();
  return isWiped ? ["wipe"] : false;
}

/**
 * What the user does next stops the plate, as it does any other motion. During a transition the
 * browser gives a press to the document and not to what is under the pointer, so it is passed on.
 */
export function useStoppableWipe() {
  useEffect(() => {
    let isPressLost = false;
    const stop = () => {
      const transition = document.activeViewTransition;
      transition?.skipTransition();
      return Boolean(transition);
    };
    const onPress = () => {
      isPressLost = stop();
    };
    const onClick = ({ target, clientX, clientY }: MouseEvent) => {
      if (!isPressLost) return;
      isPressLost = false;
      if (target !== document.documentElement) return;
      const pressed = document
        .elementFromPoint(clientX, clientY)
        ?.closest<HTMLElement>("a, button, input, label");
      pressed?.focus();
      pressed?.click();
    };
    addEventListener("pointerdown", onPress, true);
    addEventListener("click", onClick, true);
    addEventListener("keydown", stop, true);
    return () => {
      removeEventListener("pointerdown", onPress, true);
      removeEventListener("click", onClick, true);
      removeEventListener("keydown", stop, true);
    };
  }, []);
}
