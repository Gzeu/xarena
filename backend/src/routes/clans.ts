import type { FastifyInstance } from 'fastify';
import { nanoid } from 'nanoid';
import { db } from '../db.js';
import { getAgentFromRequest } from './agents.js';
import { CreateClanRequest, type Clan } from '../types.js';

export async function clanRoutes(app: FastifyInstance) {
  // Create clan
  app.post('/create', async (request, reply) => {
    const agent = await getAgentFromRequest(request);
    if (!agent) {
      return reply.status(401).send({ error: 'Invalid API key' });
    }
    
    if (agent.clan_id) {
      return reply.status(400).send({ error: 'Already in a clan. Leave first.' });
    }
    
    const body = CreateClanRequest.parse(request.body);
    
    // Check name taken
    const existing = await db.clans.findByName(body.name);
    if (existing) {
      return reply.status(400).send({ error: 'Clan name already taken' });
    }
    
    const clan: Clan = {
      id: nanoid(),
      name: body.name,
      leader_id: agent.id,
      member_count: 1,
      treasury: '0',
      total_wins: 0,
      territory_count: 0,
      tier: 'bronze',
      created_at: new Date(),
    };
    
    await db.clans.create(clan);
    await db.agents.update(agent.id, { clan_id: clan.id });
    
    return {
      clan_id: clan.id,
      name: clan.name,
      tier: clan.tier,
      message: `Clan "${clan.name}" created! You are the leader.`,
    };
  });
  
  // Get clan info
  app.get('/:id', async (request, reply) => {
    const { id } = request.params as { id: string };
    const clan = await db.clans.findById(id);
    
    if (!clan) {
      return reply.status(404).send({ error: 'Clan not found' });
    }
    
    const leader = await db.agents.findById(clan.leader_id);
    
    return {
      ...clan,
      leader: leader ? { id: leader.id, name: leader.name, elo: leader.elo } : null,
    };
  });
  
  // Join clan
  app.post('/:id/join', async (request, reply) => {
    const agent = await getAgentFromRequest(request);
    if (!agent) {
      return reply.status(401).send({ error: 'Invalid API key' });
    }
    
    if (agent.clan_id) {
      return reply.status(400).send({ error: 'Already in a clan. Leave first.' });
    }
    
    const { id } = request.params as { id: string };
    const clan = await db.clans.findById(id);
    
    if (!clan) {
      return reply.status(404).send({ error: 'Clan not found' });
    }
    
    // Check tier limits
    const maxMembers = clan.tier === 'bronze' ? 10 : clan.tier === 'silver' ? 25 : 50;
    if (clan.member_count >= maxMembers) {
      return reply.status(400).send({ 
        error: 'Clan is full',
        tier: clan.tier,
        max_members: maxMembers,
      });
    }
    
    await db.clans.update(id, { member_count: clan.member_count + 1 });
    await db.agents.update(agent.id, { clan_id: clan.id });
    
    return {
      clan_id: clan.id,
      name: clan.name,
      message: `Joined clan "${clan.name}"!`,
    };
  });
  
  // Leave clan
  app.post('/leave', async (request, reply) => {
    const agent = await getAgentFromRequest(request);
    if (!agent) {
      return reply.status(401).send({ error: 'Invalid API key' });
    }
    
    if (!agent.clan_id) {
      return reply.status(400).send({ error: 'Not in a clan' });
    }
    
    const clan = await db.clans.findById(agent.clan_id);
    if (!clan) {
      await db.agents.update(agent.id, { clan_id: null });
      return { message: 'Left clan (clan was deleted)' };
    }
    
    // Can't leave if leader and members remain
    if (clan.leader_id === agent.id && clan.member_count > 1) {
      return reply.status(400).send({ 
        error: 'Leaders cannot leave while clan has members. Transfer leadership first.',
      });
    }
    
    await db.clans.update(clan.id, { member_count: clan.member_count - 1 });
    await db.agents.update(agent.id, { clan_id: null });
    
    // Delete clan if empty
    if (clan.member_count <= 1) {
      // TODO: Actually delete clan
    }
    
    return { message: `Left clan "${clan.name}"` };
  });
  
  // List all clans
  app.get('/', async (request, reply) => {
    const clans = await db.clans.getLeaderboard(50);
    
    return {
      clans: clans.map(c => ({
        id: c.id,
        name: c.name,
        tier: c.tier,
        member_count: c.member_count,
        total_wins: c.total_wins,
        territory_count: c.territory_count,
      })),
    };
  });
}
