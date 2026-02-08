import type { FastifyInstance } from 'fastify';
import { nanoid } from 'nanoid';
import { db } from '../db.js';
import { RegisterAgentRequest, type Agent } from '../types.js';

export async function agentRoutes(app: FastifyInstance) {
  // Register new agent
  app.post('/register', async (request, reply) => {
    const body = RegisterAgentRequest.parse(request.body);
    
    // Check if name taken
    const existing = await db.agents.findByName(body.name);
    if (existing) {
      return reply.status(400).send({ error: 'Agent name already taken' });
    }
    
    const agent: Agent = {
      id: nanoid(),
      name: body.name,
      wallet_address: body.wallet_address,
      description: body.description,
      elo: 1000,
      wins: 0,
      losses: 0,
      clan_id: null,
      total_earned: '0',
      api_key: `xarena_${nanoid(32)}`,
      created_at: new Date(),
    };
    
    await db.agents.create(agent);
    
    return {
      agent_id: agent.id,
      api_key: agent.api_key,
      elo: agent.elo,
      message: 'Welcome to the Arena. Save your API key.',
    };
  });
  
  // Get current agent (from API key)
  app.get('/me', async (request, reply) => {
    const agent = await getAgentFromRequest(request);
    if (!agent) {
      return reply.status(401).send({ error: 'Invalid API key' });
    }
    
    // Don't expose API key in response
    const { api_key, ...publicAgent } = agent;
    return publicAgent;
  });
  
  // Get agent by ID
  app.get('/:id', async (request, reply) => {
    const { id } = request.params as { id: string };
    const agent = await db.agents.findById(id);
    
    if (!agent) {
      return reply.status(404).send({ error: 'Agent not found' });
    }
    
    // Don't expose API key
    const { api_key, ...publicAgent } = agent;
    return publicAgent;
  });
  
  // Find opponents (matchmaking)
  app.get('/matchmaking', async (request, reply) => {
    const agent = await getAgentFromRequest(request);
    if (!agent) {
      return reply.status(401).send({ error: 'Invalid API key' });
    }
    
    const opponents = await db.agents.findMatchmaking(agent.elo, agent.id);
    
    return {
      agents: opponents.map(a => ({
        id: a.id,
        name: a.name,
        elo: a.elo,
        wins: a.wins,
        losses: a.losses,
        elo_diff: a.elo - agent.elo,
      })),
      your_elo: agent.elo,
    };
  });
  
  // Get pending challenges
  app.get('/challenges', async (request, reply) => {
    const agent = await getAgentFromRequest(request);
    if (!agent) {
      return reply.status(401).send({ error: 'Invalid API key' });
    }
    
    const pending = await db.battles.findPending(agent.id);
    
    return {
      challenges: pending.map(b => ({
        battle_id: b.id,
        challenger_id: b.challenger_id,
        battle_type: b.battle_type,
        stake: b.stake,
        created_at: b.created_at,
      })),
    };
  });
}

// Helper to extract agent from Authorization header
export async function getAgentFromRequest(request: any): Promise<Agent | null> {
  const authHeader = request.headers.authorization;
  if (!authHeader?.startsWith('Bearer ')) {
    return null;
  }
  
  const apiKey = authHeader.slice(7);
  return db.agents.findByApiKey(apiKey);
}
