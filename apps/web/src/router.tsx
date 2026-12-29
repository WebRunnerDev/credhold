import { createRouter } from "@tanstack/react-router";
import { routeTree } from "./routeTree.gen";
import { FailedPage, NotFoundPage, PendingPage } from "./shell/page-states";
import { wipeBetween } from "./shell/wipe";

export function getRouter() {
  return createRouter({
    routeTree,
    scrollRestoration: true,
    defaultPreload: "intent",
    defaultViewTransition: { types: wipeBetween },
    defaultErrorComponent: FailedPage,
    defaultNotFoundComponent: NotFoundPage,
    defaultPendingComponent: PendingPage,
  });
}
