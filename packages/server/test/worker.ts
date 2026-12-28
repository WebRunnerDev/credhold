import { app } from "../src/app";
import { isServerPath } from "../src/http/prefixes";

/**
 * Stands for the Worker of apps/web: its real entry needs the build of the pages. The tests of that
 * entry are in apps/web/test.
 */
export default {
  fetch(request, env, ctx) {
    if (isServerPath(new URL(request.url).pathname)) return app.fetch(request, env, ctx);
    return new Response("A page");
  },
} satisfies ExportedHandler<Env>;
