import { handleRequest, type AnalyticsEnv } from './app';

export default {
  async fetch(request: Request, env: AnalyticsEnv): Promise<Response> {
    return handleRequest(request, env);
  },
} satisfies ExportedHandler<AnalyticsEnv>;
