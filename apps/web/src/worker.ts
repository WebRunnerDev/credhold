import start from "@tanstack/react-start/server-entry";
import { app } from "./server/app";
import { runNightlyJobs } from "./server/nightly";
import { SERVER_PREFIXES } from "./server/prefixes";

const isServerPath = (pathname: string) =>
  SERVER_PREFIXES.some((prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`));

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
