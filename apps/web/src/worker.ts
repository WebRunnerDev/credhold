import { app } from "@credhold/server";
import { runNightlyJobs } from "@credhold/server/nightly";
import { isServerPath } from "@credhold/server/prefixes";
import start from "@tanstack/react-start/server-entry";

export default {
  fetch(request, env, ctx) {
    if (isServerPath(new URL(request.url).pathname)) {
      return app.fetch(request, env, ctx);
    }
    return start.fetch(request);
  },
  async scheduled(controller, env) {
    await runNightlyJobs(env.DB, new Date(controller.scheduledTime));
  },
} satisfies ExportedHandler<Env>;
