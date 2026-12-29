import Fastify from 'fastify';
import cors from '@fastify/cors';
import websocket from '@fastify/websocket';
import { agentRoutes } from './routes/agents.js';
import { battleRoutes } from './routes/battles.js';
import { clanRoutes } from './routes/clans.js';
import { leaderboardRoutes } from './routes/leaderboard.js';

const app = Fastify({
  logger: true,
});

// Plugins
await app.register(cors, {
  origin: true,
});
await app.register(websocket);

// Routes
await app.register(agentRoutes, { prefix: '/v1/agents' });
await app.register(battleRoutes, { prefix: '/v1/battles' });
await app.register(clanRoutes, { prefix: '/v1/clans' });
await app.register(leaderboardRoutes, { prefix: '/v1' });

// Health check
app.get('/health', async () => ({ status: 'ok', timestamp: Date.now() }));

// Root
app.get('/', async () => ({
  name: 'xArena API',
  version: '0.1.0',
  docs: '/docs',
  endpoints: ['/v1/agents', '/v1/battles', '/v1/clans', '/v1/leaderboard'],
}));

// Start
const port = parseInt(process.env.PORT || '3000', 10);
const host = process.env.HOST || '0.0.0.0';

try {
  await app.listen({ 
    port, 
    host,
    // Ensure the server doesn't hang on shutdown and handles signals correctly
  });
  console.log(`🏟️  xArena API running on http://${host}:${port}`);
} catch (err) {
  app.log.error(err);
  process.exit(1);
}

export { app };
