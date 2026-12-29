import { createRouter } from "@tanstack/react-router";
import { routeTree } from "./routeTree.gen";
import { FailedPage, NotFoundPage, PendingPage } from "./shell/page-states";

export function getRouter() {
  return createRouter({
    routeTree,
    scrollRestoration: true,
    defaultPreload: "intent",
    defaultErrorComponent: FailedPage,
    defaultNotFoundComponent: NotFoundPage,
    defaultPendingComponent: PendingPage,
  });
}
