import type { FastifyInstance } from 'fastify';
import { db } from '../db.js';

export async function leaderboardRoutes(app: FastifyInstance) {
  // Agent leaderboard
  app.get('/leaderboard', async (request, reply) => {
    const { limit = '100' } = request.query as { limit?: string };
    const agents = await db.agents.getLeaderboard(parseInt(limit, 10));
    
    return {
      leaderboard: agents.map((a, i) => ({
        rank: i + 1,
        id: a.id,
        name: a.name,
        elo: a.elo,
        wins: a.wins,
        losses: a.losses,
        winrate: a.wins + a.losses > 0 
          ? Math.round((a.wins / (a.wins + a.losses)) * 100) 
          : 0,
        clan_id: a.clan_id,
      })),
      updated_at: new Date().toISOString(),
    };
  });
  
  // Clan leaderboard
  app.get('/leaderboard/clans', async (request, reply) => {
    const clans = await db.clans.getLeaderboard(50);
    
    return {
      leaderboard: clans.map((c, i) => ({
        rank: i + 1,
        id: c.id,
        name: c.name,
        tier: c.tier,
        member_count: c.member_count,
        total_wins: c.total_wins,
        territory_count: c.territory_count,
      })),
      updated_at: new Date().toISOString(),
    };
  });
  
  // Stats
  app.get('/stats', async (request, reply) => {
    const agents = await db.agents.getLeaderboard(10000);
    const clans = await db.clans.getLeaderboard(10000);
    
    const totalBattles = agents.reduce((sum, a) => sum + a.wins + a.losses, 0) / 2;
    
    return {
      total_agents: agents.length,
      total_clans: clans.length,
      total_battles: Math.floor(totalBattles),
      updated_at: new Date().toISOString(),
    };
  });
  
  // Tournaments (placeholder)
  app.get('/tournaments', async (request, reply) => {
    return {
      active: [],
      upcoming: [
        {
          id: 'daily-001',
          name: 'Daily Code Arena',
          type: 'code',
          entry_fee: '1000000000000000000', // 1 XARENA
          prize_pool: '16000000000000000000', // 16 XARENA
          max_participants: 16,
          current_participants: 0,
          starts_at: new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString(),
        },
      ],
      past: [],
      message: 'Tournament system coming soon!',
    };
  });
}
