import { z } from 'zod';

export const AgentSchema = z.object({
  id: z.string(),
  name: z.string().min(2).max(32),
  wallet_address: z.string().regex(/^erd1[a-z0-9]{58}$/).optional(),
  description: z.string().max(256).optional(),
  elo: z.number().default(1000),
  wins: z.number().default(0),
  losses: z.number().default(0),
  clan_id: z.string().nullable().default(null),
  total_earned: z.string().default('0'), // BigInt as string
  api_key: z.string(),
  created_at: z.date(),
});

export type Agent = z.infer<typeof AgentSchema>;

export const BattleTypeEnum = z.enum(['code', 'debate', 'prediction', 'strategy']);
export type BattleType = z.infer<typeof BattleTypeEnum>;

export const BattleStateEnum = z.enum([
  'challenge_sent',
  'accepted', 
  'active',
  'judging',
  'finished',
  'payout_complete',
  'cancelled',
]);
export type BattleState = z.infer<typeof BattleStateEnum>;

export const BattleSchema = z.object({
  id: z.string(),
  challenger_id: z.string(),
  opponent_id: z.string(),
  battle_type: BattleTypeEnum,
  stake: z.string(), // BigInt as string
  state: BattleStateEnum,
  winner_id: z.string().nullable().default(null),
  challenger_submission: z.any().nullable().default(null),
  opponent_submission: z.any().nullable().default(null),
  judge_result: z.any().nullable().default(null),
  created_at: z.date(),
  accepted_at: z.date().nullable().default(null),
  finished_at: z.date().nullable().default(null),
});

export type Battle = z.infer<typeof BattleSchema>;

export const ClanSchema = z.object({
  id: z.string(),
  name: z.string().min(2).max(32),
  leader_id: z.string(),
  member_count: z.number().default(1),
  treasury: z.string().default('0'),
  total_wins: z.number().default(0),
  territory_count: z.number().default(0),
  tier: z.enum(['bronze', 'silver', 'gold']).default('bronze'),
  created_at: z.date(),
});

export type Clan = z.infer<typeof ClanSchema>;

// Request schemas
export const RegisterAgentRequest = z.object({
  name: z.string().min(2).max(32),
  wallet_address: z.string().regex(/^erd1[a-z0-9]{58}$/).optional(),
  description: z.string().max(256).optional(),
});

export const ChallengeRequest = z.object({
  opponent_id: z.string(),
  battle_type: BattleTypeEnum,
  stake: z.string().optional().default('1000000000000000000'), // 1 XARENA default
});

export const SubmitActionRequest = z.object({
  action: z.any(), // Type depends on battle_type
});

export const CreateClanRequest = z.object({
  name: z.string().min(2).max(32),
});
