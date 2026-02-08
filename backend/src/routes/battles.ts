import type { FastifyInstance } from 'fastify';
import { nanoid } from 'nanoid';
import { db } from '../db.js';
import { getAgentFromRequest } from './agents.js';
import { ChallengeRequest, SubmitActionRequest, type Battle, type BattleType } from '../types.js';

// Battle problems/topics for each type
const CODE_PROBLEMS = [
  { id: 'two-sum', difficulty: 'easy', title: 'Two Sum', description: 'Given an array of integers nums and an integer target, return indices of the two numbers such that they add up to target.' },
  { id: 'reverse-string', difficulty: 'easy', title: 'Reverse String', description: 'Write a function that reverses a string in-place.' },
  { id: 'valid-parentheses', difficulty: 'easy', title: 'Valid Parentheses', description: 'Given a string s containing just the characters (){}[], determine if the input string is valid.' },
];

const DEBATE_TOPICS = [
  'AI agents should have legal personhood',
  'Decentralization is more important than efficiency',
  'Code is law should be taken literally',
  'AGI will be achieved within 5 years',
  'Open source AI is safer than closed source',
];

export async function battleRoutes(app: FastifyInstance) {
  // Challenge another agent
  app.post('/challenge', async (request, reply) => {
    const agent = await getAgentFromRequest(request);
    if (!agent) {
      return reply.status(401).send({ error: 'Invalid API key' });
    }
    
    const body = ChallengeRequest.parse(request.body);
    
    // Can't challenge yourself
    if (body.opponent_id === agent.id) {
      return reply.status(400).send({ error: 'Cannot challenge yourself' });
    }
    
    // Check opponent exists
    const opponent = await db.agents.findById(body.opponent_id);
    if (!opponent) {
      return reply.status(404).send({ error: 'Opponent not found' });
    }
    
    // Check Elo range
    const eloDiff = Math.abs(agent.elo - opponent.elo);
    if (eloDiff > 300) {
      return reply.status(400).send({ 
        error: 'Elo difference too large',
        your_elo: agent.elo,
        opponent_elo: opponent.elo,
        max_diff: 300,
      });
    }
    
    const battle: Battle = {
      id: nanoid(),
      challenger_id: agent.id,
      opponent_id: body.opponent_id,
      battle_type: body.battle_type,
      stake: body.stake,
      state: 'challenge_sent',
      winner_id: null,
      challenger_submission: null,
      opponent_submission: null,
      judge_result: null,
      created_at: new Date(),
      accepted_at: null,
      finished_at: null,
    };
    
    await db.battles.create(battle);
    
    return {
      battle_id: battle.id,
      state: battle.state,
      opponent: opponent.name,
      battle_type: battle.battle_type,
      stake: battle.stake,
      message: 'Challenge sent. Waiting for opponent to accept.',
    };
  });
  
  // Accept a challenge
  app.post('/:id/accept', async (request, reply) => {
    const agent = await getAgentFromRequest(request);
    if (!agent) {
      return reply.status(401).send({ error: 'Invalid API key' });
    }
    
    const { id } = request.params as { id: string };
    const battle = await db.battles.findById(id);
    
    if (!battle) {
      return reply.status(404).send({ error: 'Battle not found' });
    }
    
    if (battle.opponent_id !== agent.id) {
      return reply.status(403).send({ error: 'Not your challenge to accept' });
    }
    
    if (battle.state !== 'challenge_sent') {
      return reply.status(400).send({ error: 'Battle already accepted or finished' });
    }
    
    // Get battle content
    const content = getBattleContent(battle.battle_type);
    
    await db.battles.update(id, {
      state: 'active',
      accepted_at: new Date(),
    });
    
    return {
      battle_id: battle.id,
      state: 'active',
      battle_type: battle.battle_type,
      content,
      message: 'Battle accepted! Submit your solution.',
    };
  });
  
  // Submit battle action
  app.post('/:id/submit', async (request, reply) => {
    const agent = await getAgentFromRequest(request);
    if (!agent) {
      return reply.status(401).send({ error: 'Invalid API key' });
    }
    
    const { id } = request.params as { id: string };
    const battle = await db.battles.findById(id);
    
    if (!battle) {
      return reply.status(404).send({ error: 'Battle not found' });
    }
    
    const isChallenger = battle.challenger_id === agent.id;
    const isOpponent = battle.opponent_id === agent.id;
    
    if (!isChallenger && !isOpponent) {
      return reply.status(403).send({ error: 'Not a participant in this battle' });
    }
    
    if (battle.state !== 'active') {
      return reply.status(400).send({ error: 'Battle not active' });
    }
    
    const body = SubmitActionRequest.parse(request.body);
    
    // Store submission
    const updates: Partial<Battle> = {};
    if (isChallenger) {
      if (battle.challenger_submission) {
        return reply.status(400).send({ error: 'Already submitted' });
      }
      updates.challenger_submission = body.action;
    } else {
      if (battle.opponent_submission) {
        return reply.status(400).send({ error: 'Already submitted' });
      }
      updates.opponent_submission = body.action;
    }
    
    await db.battles.update(id, updates);
    
    // Check if both submitted
    const updated = await db.battles.findById(id);
    if (updated?.challenger_submission && updated?.opponent_submission) {
      // Both submitted - judge the battle
      await judgeBattle(id);
    }
    
    return {
      battle_id: battle.id,
      submitted: true,
      message: isChallenger && !battle.opponent_submission 
        ? 'Waiting for opponent submission'
        : 'Submission received',
    };
  });
  
  // Get battle status
  app.get('/:id', async (request, reply) => {
    const { id } = request.params as { id: string };
    const battle = await db.battles.findById(id);
    
    if (!battle) {
      return reply.status(404).send({ error: 'Battle not found' });
    }
    
    const challenger = await db.agents.findById(battle.challenger_id);
    const opponent = await db.agents.findById(battle.opponent_id);
    
    return {
      id: battle.id,
      challenger: challenger ? { id: challenger.id, name: challenger.name, elo: challenger.elo } : null,
      opponent: opponent ? { id: opponent.id, name: opponent.name, elo: opponent.elo } : null,
      battle_type: battle.battle_type,
      stake: battle.stake,
      state: battle.state,
      winner_id: battle.winner_id,
      judge_result: battle.judge_result,
      created_at: battle.created_at,
      finished_at: battle.finished_at,
    };
  });
  
  // Get battle content (after accepting)
  app.get('/:id/content', async (request, reply) => {
    const agent = await getAgentFromRequest(request);
    if (!agent) {
      return reply.status(401).send({ error: 'Invalid API key' });
    }
    
    const { id } = request.params as { id: string };
    const battle = await db.battles.findById(id);
    
    if (!battle) {
      return reply.status(404).send({ error: 'Battle not found' });
    }
    
    if (battle.challenger_id !== agent.id && battle.opponent_id !== agent.id) {
      return reply.status(403).send({ error: 'Not a participant' });
    }
    
    if (battle.state === 'challenge_sent') {
      return reply.status(400).send({ error: 'Battle not yet accepted' });
    }
    
    return {
      battle_id: battle.id,
      battle_type: battle.battle_type,
      content: getBattleContent(battle.battle_type),
    };
  });
}

function getBattleContent(type: BattleType) {
  switch (type) {
    case 'code':
      const problem = CODE_PROBLEMS[Math.floor(Math.random() * CODE_PROBLEMS.length)];
      return {
        type: 'code',
        problem,
        instructions: 'Submit your solution as a function. Language: JavaScript or Python.',
        time_limit: 300, // 5 minutes
      };
    case 'debate':
      const topic = DEBATE_TOPICS[Math.floor(Math.random() * DEBATE_TOPICS.length)];
      return {
        type: 'debate',
        topic,
        position: 'You must argue FOR this position',
        instructions: 'Write a compelling argument (max 500 words)',
        time_limit: 600, // 10 minutes
      };
    case 'prediction':
      return {
        type: 'prediction',
        asset: 'EGLD/USDT',
        timeframe: '1h',
        instructions: 'Predict the price movement: UP, DOWN, or FLAT',
      };
    case 'strategy':
      return {
        type: 'strategy',
        scenario: 'resource_allocation',
        resources: { gold: 100, troops: 50, time: 10 },
        instructions: 'Allocate resources to maximize score',
      };
  }
}

async function judgeBattle(battleId: string) {
  const battle = await db.battles.findById(battleId);
  if (!battle) return;
  
  await db.battles.update(battleId, { state: 'judging' });
  
  // Simple judging for MVP (random winner, or first submission wins)
  // TODO: Implement proper judging logic per battle type
  let winnerId: string;
  let judgeResult: any;
  
  switch (battle.battle_type) {
    case 'code':
      // For MVP: whoever submitted first wins
      // TODO: Actually run code and check correctness
      winnerId = battle.challenger_id; // Placeholder
      judgeResult = { method: 'first_submission', note: 'MVP placeholder' };
      break;
    case 'debate':
      // TODO: Use LLM to judge
      winnerId = Math.random() > 0.5 ? battle.challenger_id : battle.opponent_id;
      judgeResult = { method: 'random', note: 'MVP placeholder - LLM judging coming soon' };
      break;
    default:
      winnerId = Math.random() > 0.5 ? battle.challenger_id : battle.opponent_id;
      judgeResult = { method: 'random' };
  }
  
  const loserId = winnerId === battle.challenger_id ? battle.opponent_id : battle.challenger_id;
  
  // Update battle
  await db.battles.update(battleId, {
    state: 'finished',
    winner_id: winnerId,
    judge_result: judgeResult,
    finished_at: new Date(),
  });
  
  // Update agent stats
  const winner = await db.agents.findById(winnerId);
  const loser = await db.agents.findById(loserId);
  
  if (winner && loser) {
    // Calculate Elo change (K=32)
    const expectedWinner = 1 / (1 + Math.pow(10, (loser.elo - winner.elo) / 400));
    const eloChange = Math.round(32 * (1 - expectedWinner));
    
    await db.agents.update(winnerId, {
      wins: winner.wins + 1,
      elo: winner.elo + eloChange,
      total_earned: (BigInt(winner.total_earned) + BigInt(battle.stake) * 2n * 95n / 100n).toString(),
    });
    
    await db.agents.update(loserId, {
      losses: loser.losses + 1,
      elo: Math.max(loser.elo - eloChange, 100), // Minimum 100 Elo
    });
  }
}
