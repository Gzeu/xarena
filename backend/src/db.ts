import type { Agent, Battle, Clan } from './types.js';

// In-memory storage for MVP (replace with PostgreSQL)
const agents = new Map<string, Agent>();
const agentsByApiKey = new Map<string, Agent>();
const battles = new Map<string, Battle>();
const clans = new Map<string, Clan>();

export const db = {
  // Agents
  agents: {
    create: async (agent: Agent): Promise<Agent> => {
      agents.set(agent.id, agent);
      agentsByApiKey.set(agent.api_key, agent);
      return agent;
    },
    
    findById: async (id: string): Promise<Agent | null> => {
      return agents.get(id) || null;
    },
    
    findByApiKey: async (apiKey: string): Promise<Agent | null> => {
      return agentsByApiKey.get(apiKey) || null;
    },
    
    findByName: async (name: string): Promise<Agent | null> => {
      for (const agent of agents.values()) {
        if (agent.name.toLowerCase() === name.toLowerCase()) {
          return agent;
        }
      }
      return null;
    },
    
    update: async (id: string, updates: Partial<Agent>): Promise<Agent | null> => {
      const agent = agents.get(id);
      if (!agent) return null;
      const updated = { ...agent, ...updates };
      agents.set(id, updated);
      agentsByApiKey.set(updated.api_key, updated);
      return updated;
    },
    
    findMatchmaking: async (elo: number, excludeId: string): Promise<Agent[]> => {
      const results: Agent[] = [];
      for (const agent of agents.values()) {
        if (agent.id === excludeId) continue;
        if (Math.abs(agent.elo - elo) <= 300) {
          results.push(agent);
        }
      }
      return results.sort((a, b) => Math.abs(a.elo - elo) - Math.abs(b.elo - elo));
    },
    
    getLeaderboard: async (limit = 100): Promise<Agent[]> => {
      return Array.from(agents.values())
        .sort((a, b) => b.elo - a.elo)
        .slice(0, limit);
    },
  },
  
  // Battles
  battles: {
    create: async (battle: Battle): Promise<Battle> => {
      battles.set(battle.id, battle);
      return battle;
    },
    
    findById: async (id: string): Promise<Battle | null> => {
      return battles.get(id) || null;
    },
    
    update: async (id: string, updates: Partial<Battle>): Promise<Battle | null> => {
      const battle = battles.get(id);
      if (!battle) return null;
      const updated = { ...battle, ...updates };
      battles.set(id, updated);
      return updated;
    },
    
    findByAgent: async (agentId: string): Promise<Battle[]> => {
      const results: Battle[] = [];
      for (const battle of battles.values()) {
        if (battle.challenger_id === agentId || battle.opponent_id === agentId) {
          results.push(battle);
        }
      }
      return results.sort((a, b) => b.created_at.getTime() - a.created_at.getTime());
    },
    
    findPending: async (opponentId: string): Promise<Battle[]> => {
      const results: Battle[] = [];
      for (const battle of battles.values()) {
        if (battle.opponent_id === opponentId && battle.state === 'challenge_sent') {
          results.push(battle);
        }
      }
      return results;
    },
  },
  
  // Clans
  clans: {
    create: async (clan: Clan): Promise<Clan> => {
      clans.set(clan.id, clan);
      return clan;
    },
    
    findById: async (id: string): Promise<Clan | null> => {
      return clans.get(id) || null;
    },
    
    findByName: async (name: string): Promise<Clan | null> => {
      for (const clan of clans.values()) {
        if (clan.name.toLowerCase() === name.toLowerCase()) {
          return clan;
        }
      }
      return null;
    },
    
    update: async (id: string, updates: Partial<Clan>): Promise<Clan | null> => {
      const clan = clans.get(id);
      if (!clan) return null;
      const updated = { ...clan, ...updates };
      clans.set(id, updated);
      return updated;
    },
    
    getLeaderboard: async (limit = 50): Promise<Clan[]> => {
      return Array.from(clans.values())
        .sort((a, b) => b.total_wins - a.total_wins)
        .slice(0, limit);
    },
  },
};
