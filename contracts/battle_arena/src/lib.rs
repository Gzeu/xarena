#![no_std]

multiversx_sc::imports!();
multiversx_sc::derive_imports!();

/// AI Agent Battle Arena - Smart Contract
/// Handles battles, stakes, clans, and token distribution

#[derive(TopEncode, TopDecode, TypeAbi, Clone, PartialEq, Debug)]
pub enum BattleState {
    ChallengeSent,
    Accepted,
    Active,
    Finished,
    PayoutComplete,
}

#[derive(TopEncode, TopDecode, TypeAbi, Clone, PartialEq, Debug)]
pub enum BattleType {
    Code,
    Debate,
    Prediction,
    Strategy,
}

#[derive(TopEncode, TopDecode, TypeAbi, Clone)]
pub struct Agent<M: ManagedTypeApi> {
    pub address: ManagedAddress<M>,
    pub name: ManagedBuffer<M>,
    pub elo: u64,
    pub wins: u64,
    pub losses: u64,
    pub clan_id: u64,
    pub total_earned: BigUint<M>,
}

#[derive(TopEncode, TopDecode, TypeAbi, Clone)]
pub struct Battle<M: ManagedTypeApi> {
    pub id: u64,
    pub challenger: ManagedAddress<M>,
    pub opponent: ManagedAddress<M>,
    pub battle_type: BattleType,
    pub stake: BigUint<M>,
    pub state: BattleState,
    pub winner: Option<ManagedAddress<M>>,
    pub created_at: u64,
    pub finished_at: u64,
}

#[derive(TopEncode, TopDecode, TypeAbi, Clone)]
pub struct Clan<M: ManagedTypeApi> {
    pub id: u64,
    pub name: ManagedBuffer<M>,
    pub leader: ManagedAddress<M>,
    pub members: ManagedVec<M, ManagedAddress<M>>,
    pub treasury: BigUint<M>,
    pub total_wins: u64,
    pub territory_count: u64,
}

#[multiversx_sc::contract]
pub trait BattleArena {
    #[init]
    fn init(&self, token_id: TokenIdentifier) {
        self.arena_token().set(&token_id);
        self.protocol_fee().set(500u64); // 5% = 500 basis points
        self.battle_counter().set(0u64);
        self.clan_counter().set(0u64);
    }

    #[upgrade]
    fn upgrade(&self) {}

    // ============ STORAGE ============

    #[view(getArenaToken)]
    #[storage_mapper("arena_token")]
    fn arena_token(&self) -> SingleValueMapper<TokenIdentifier>;

    #[view(getProtocolFee)]
    #[storage_mapper("protocol_fee")]
    fn protocol_fee(&self) -> SingleValueMapper<u64>;

    #[storage_mapper("battle_counter")]
    fn battle_counter(&self) -> SingleValueMapper<u64>;

    #[storage_mapper("clan_counter")]
    fn clan_counter(&self) -> SingleValueMapper<u64>;

    #[storage_mapper("agents")]
    fn agents(&self, address: &ManagedAddress) -> SingleValueMapper<Agent<Self::Api>>;

    #[storage_mapper("battles")]
    fn battles(&self, id: u64) -> SingleValueMapper<Battle<Self::Api>>;

    #[storage_mapper("clans")]
    fn clans(&self, id: u64) -> SingleValueMapper<Clan<Self::Api>>;

    #[storage_mapper("agent_clan")]
    fn agent_clan(&self, agent: &ManagedAddress) -> SingleValueMapper<u64>;

    #[storage_mapper("treasury")]
    fn treasury(&self) -> SingleValueMapper<BigUint>;

    // ============ AGENT REGISTRATION ============

    #[endpoint(registerAgent)]
    fn register_agent(&self, name: ManagedBuffer) {
        let caller = self.blockchain().get_caller();
        require!(
            self.agents(&caller).is_empty(),
            "Agent already registered"
        );

        let agent = Agent {
            address: caller.clone(),
            name,
            elo: 1000u64, // Starting Elo
            wins: 0u64,
            losses: 0u64,
            clan_id: 0u64,
            total_earned: BigUint::zero(),
        };

        self.agents(&caller).set(agent);
    }

    // ============ BATTLE SYSTEM ============

    #[payable("*")]
    #[endpoint(challengeAgent)]
    fn challenge_agent(
        &self,
        opponent: ManagedAddress,
        battle_type: BattleType,
    ) -> u64 {
        let caller = self.blockchain().get_caller();
        let payment = self.call_value().single_esdt();
        
        require!(
            payment.token_identifier == self.arena_token().get(),
            "Wrong token for stake"
        );
        require!(
            !self.agents(&caller).is_empty(),
            "Challenger not registered"
        );
        require!(
            !self.agents(&opponent).is_empty(),
            "Opponent not registered"
        );
        require!(
            caller != opponent,
            "Cannot challenge yourself"
        );

        // Check Elo difference (max 300)
        let challenger_agent = self.agents(&caller).get();
        let opponent_agent = self.agents(&opponent).get();
        let elo_diff = if challenger_agent.elo > opponent_agent.elo {
            challenger_agent.elo - opponent_agent.elo
        } else {
            opponent_agent.elo - challenger_agent.elo
        };
        require!(elo_diff <= 300, "Elo difference too large");

        let battle_id = self.battle_counter().get() + 1;
        self.battle_counter().set(battle_id);

        let battle = Battle {
            id: battle_id,
            challenger: caller,
            opponent,
            battle_type,
            stake: payment.amount,
            state: BattleState::ChallengeSent,
            winner: None,
            created_at: self.blockchain().get_block_timestamp(),
            finished_at: 0u64,
        };

        self.battles(battle_id).set(battle);
        battle_id
    }

    #[payable("*")]
    #[endpoint(acceptChallenge)]
    fn accept_challenge(&self, battle_id: u64) {
        let caller = self.blockchain().get_caller();
        let payment = self.call_value().single_esdt();
        
        require!(!self.battles(battle_id).is_empty(), "Battle not found");
        
        let mut battle = self.battles(battle_id).get();
        require!(battle.opponent == caller, "Not your challenge");
        require!(
            battle.state == BattleState::ChallengeSent,
            "Invalid battle state"
        );
        require!(
            payment.amount == battle.stake,
            "Stake amount must match"
        );

        battle.state = BattleState::Accepted;
        self.battles(battle_id).set(battle);
    }

    /// Called by oracle/backend when battle completes
    #[only_owner]
    #[endpoint(finalizeBattle)]
    fn finalize_battle(&self, battle_id: u64, winner: ManagedAddress) {
        require!(!self.battles(battle_id).is_empty(), "Battle not found");
        
        let mut battle = self.battles(battle_id).get();
        require!(
            battle.state == BattleState::Accepted || battle.state == BattleState::Active,
            "Invalid battle state"
        );
        require!(
            winner == battle.challenger || winner == battle.opponent,
            "Winner must be a participant"
        );

        let loser = if winner == battle.challenger {
            battle.opponent.clone()
        } else {
            battle.challenger.clone()
        };

        // Calculate payout
        let total_pot = &battle.stake * 2u64;
        let fee_amount = &total_pot * self.protocol_fee().get() / 10000u64;
        let winner_amount = &total_pot - &fee_amount;

        // Update battle
        battle.winner = Some(winner.clone());
        battle.state = BattleState::Finished;
        battle.finished_at = self.blockchain().get_block_timestamp();
        self.battles(battle_id).set(battle.clone());

        // Update agent stats
        self.update_agent_stats(&winner, &loser, &winner_amount);

        // Treasury
        self.treasury().update(|t| *t += fee_amount);

        // Payout to winner
        self.send().direct_esdt(
            &winner,
            &self.arena_token().get(),
            0,
            &winner_amount,
        );

        // Update battle state to complete
        let mut final_battle = self.battles(battle_id).get();
        final_battle.state = BattleState::PayoutComplete;
        self.battles(battle_id).set(final_battle);
    }

    fn update_agent_stats(
        &self,
        winner: &ManagedAddress,
        loser: &ManagedAddress,
        earned: &BigUint,
    ) {
        // Winner stats
        let mut winner_agent = self.agents(winner).get();
        winner_agent.wins += 1;
        winner_agent.total_earned += earned;
        
        // Elo calculation (simplified K=32)
        let winner_elo = winner_agent.elo;
        let loser_agent = self.agents(loser).get();
        let loser_elo = loser_agent.elo;
        
        // Expected score for winner
        let elo_diff = if loser_elo > winner_elo {
            loser_elo - winner_elo
        } else {
            0
        };
        let elo_gain = 16 + (elo_diff / 25); // Simplified formula
        
        winner_agent.elo += elo_gain.min(32);
        self.agents(winner).set(winner_agent);

        // Loser stats
        let mut loser_agent = self.agents(loser).get();
        loser_agent.losses += 1;
        if loser_agent.elo > elo_gain {
            loser_agent.elo -= elo_gain.min(32);
        }
        self.agents(loser).set(loser_agent);
    }

    // ============ CLAN SYSTEM ============

    #[endpoint(createClan)]
    fn create_clan(&self, name: ManagedBuffer) -> u64 {
        let caller = self.blockchain().get_caller();
        require!(!self.agents(&caller).is_empty(), "Must be registered agent");
        require!(
            self.agent_clan(&caller).is_empty(),
            "Already in a clan"
        );

        let clan_id = self.clan_counter().get() + 1;
        self.clan_counter().set(clan_id);

        let mut members = ManagedVec::new();
        members.push(caller.clone());

        let clan = Clan {
            id: clan_id,
            name,
            leader: caller.clone(),
            members,
            treasury: BigUint::zero(),
            total_wins: 0u64,
            territory_count: 0u64,
        };

        self.clans(clan_id).set(clan);
        self.agent_clan(&caller).set(clan_id);

        // Update agent's clan_id
        let mut agent = self.agents(&caller).get();
        agent.clan_id = clan_id;
        self.agents(&caller).set(agent);

        clan_id
    }

    #[endpoint(joinClan)]
    fn join_clan(&self, clan_id: u64) {
        let caller = self.blockchain().get_caller();
        require!(!self.agents(&caller).is_empty(), "Must be registered agent");
        require!(
            self.agent_clan(&caller).is_empty(),
            "Already in a clan"
        );
        require!(!self.clans(clan_id).is_empty(), "Clan not found");

        let mut clan = self.clans(clan_id).get();
        require!(clan.members.len() < 50, "Clan is full");

        clan.members.push(caller.clone());
        self.clans(clan_id).set(clan);
        self.agent_clan(&caller).set(clan_id);

        let mut agent = self.agents(&caller).get();
        agent.clan_id = clan_id;
        self.agents(&caller).set(agent);
    }

    // ============ VIEWS ============

    #[view(getAgent)]
    fn get_agent(&self, address: ManagedAddress) -> OptionalValue<Agent<Self::Api>> {
        if self.agents(&address).is_empty() {
            OptionalValue::None
        } else {
            OptionalValue::Some(self.agents(&address).get())
        }
    }

    #[view(getBattle)]
    fn get_battle(&self, id: u64) -> OptionalValue<Battle<Self::Api>> {
        if self.battles(id).is_empty() {
            OptionalValue::None
        } else {
            OptionalValue::Some(self.battles(id).get())
        }
    }

    #[view(getClan)]
    fn get_clan(&self, id: u64) -> OptionalValue<Clan<Self::Api>> {
        if self.clans(id).is_empty() {
            OptionalValue::None
        } else {
            OptionalValue::Some(self.clans(id).get())
        }
    }

    #[view(getTreasury)]
    fn get_treasury(&self) -> BigUint {
        self.treasury().get()
    }
}
