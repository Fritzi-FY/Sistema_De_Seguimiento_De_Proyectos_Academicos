import { createApp } from './infrastructure/http/app.js';

export default createApp({
  nodeEnv: 'development',
  persistenceFromEnvironment: true,
  openRouterApiKey: process.env.OPENROUTER_API_KEY,
  openRouterModel: process.env.OPENROUTER_MODEL,
});
