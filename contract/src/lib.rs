#![no_std]

use soroban_sdk::{
    contract, contracterror, contractevent, contractimpl, contracttype, token, Address, BytesN,
    Env, Vec,
};

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq)]
#[repr(u32)]
pub enum Error {
    InvalidBudget = 1,
    InvalidExpiry = 2,
    InvalidProviders = 3,
    JobExists = 4,
    JobMissing = 5,
    Closed = 6,
    Expired = 7,
    ProviderDenied = 8,
    BudgetExceeded = 9,
    InvalidAmount = 10,
    InvalidSequence = 11,
    SequenceExhausted = 12,
}

#[contracttype]
#[derive(Clone)]
enum Key {
    Token,
    Job(Address, BytesN<32>),
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Job {
    pub agent: Address,
    pub providers: Vec<Address>,
    pub budget: i128,
    pub remaining: i128,
    pub expires_at: u64,
    pub payments: u32,
    pub closed: bool,
}

#[contractevent]
pub struct JobOpened {
    #[topic]
    pub owner: Address,
    #[topic]
    pub id: BytesN<32>,
    pub budget: i128,
    pub expires_at: u64,
}

#[contractevent]
pub struct JobPaid {
    #[topic]
    pub owner: Address,
    #[topic]
    pub id: BytesN<32>,
    pub provider: Address,
    pub amount: i128,
    pub sequence: u32,
    pub remaining: i128,
}

#[contractevent]
pub struct JobClosed {
    #[topic]
    pub owner: Address,
    #[topic]
    pub id: BytesN<32>,
    pub refund: i128,
}

#[contract]
pub struct Tillbound;

#[contractimpl]
impl Tillbound {
    pub fn __constructor(env: Env, asset: Address) {
        env.storage().instance().set(&Key::Token, &asset);
    }

    pub fn open(
        env: Env,
        owner: Address,
        id: BytesN<32>,
        agent: Address,
        providers: Vec<Address>,
        budget: i128,
        expires_at: u64,
    ) -> Result<(), Error> {
        owner.require_auth();
        let now = env.ledger().timestamp();
        let contract = env.current_contract_address();
        if budget <= 0 {
            return Err(Error::InvalidBudget);
        }
        if expires_at <= now || expires_at - now > 86_400 {
            return Err(Error::InvalidExpiry);
        }
        if providers.is_empty() || providers.len() > 8 || providers.contains(&contract) {
            return Err(Error::InvalidProviders);
        }
        let key = Key::Job(owner.clone(), id.clone());
        if env.storage().persistent().has(&key) {
            return Err(Error::JobExists);
        }
        let job = Job {
            agent,
            providers,
            budget,
            remaining: budget,
            expires_at,
            payments: 0,
            closed: false,
        };
        save(&env, &key, &job);
        token_client(&env).transfer(&owner, &contract, &budget);
        JobOpened {
            owner,
            id,
            budget,
            expires_at,
        }
        .publish(&env);
        Ok(())
    }

    pub fn pay(
        env: Env,
        owner: Address,
        id: BytesN<32>,
        provider: Address,
        amount: i128,
        sequence: u32,
    ) -> Result<(), Error> {
        let key = Key::Job(owner.clone(), id.clone());
        let mut job = load(&env, &key)?;
        job.agent.require_auth();
        if job.closed {
            return Err(Error::Closed);
        }
        if env.ledger().timestamp() >= job.expires_at {
            return Err(Error::Expired);
        }
        if !job.providers.contains(&provider) {
            return Err(Error::ProviderDenied);
        }
        if amount <= 0 {
            return Err(Error::InvalidAmount);
        }
        if amount > job.remaining {
            return Err(Error::BudgetExceeded);
        }
        let next = job
            .payments
            .checked_add(1)
            .ok_or(Error::SequenceExhausted)?;
        if sequence != next {
            return Err(Error::InvalidSequence);
        }
        job.payments = next;
        job.remaining -= amount;
        save(&env, &key, &job);
        token_client(&env).transfer(&env.current_contract_address(), &provider, &amount);
        JobPaid {
            owner,
            id,
            provider,
            amount,
            sequence,
            remaining: job.remaining,
        }
        .publish(&env);
        Ok(())
    }

    pub fn close(env: Env, owner: Address, id: BytesN<32>) -> Result<i128, Error> {
        owner.require_auth();
        let key = Key::Job(owner.clone(), id.clone());
        let mut job = load(&env, &key)?;
        if job.closed {
            return Err(Error::Closed);
        }
        let refund = job.remaining;
        job.closed = true;
        job.remaining = 0;
        save(&env, &key, &job);
        if refund > 0 {
            token_client(&env).transfer(&env.current_contract_address(), &owner, &refund);
        }
        JobClosed { owner, id, refund }.publish(&env);
        Ok(refund)
    }

    pub fn job(env: Env, owner: Address, id: BytesN<32>) -> Result<Job, Error> {
        load(&env, &Key::Job(owner, id))
    }
}

fn load(env: &Env, key: &Key) -> Result<Job, Error> {
    env.storage().persistent().get(key).ok_or(Error::JobMissing)
}

fn save(env: &Env, key: &Key, job: &Job) {
    let storage = env.storage();
    storage.persistent().set(key, job);
    let ttl = storage.max_ttl().min(518_400);
    storage.persistent().extend_ttl(key, ttl / 2, ttl);
    storage.instance().extend_ttl(ttl / 2, ttl);
}

fn token_client(env: &Env) -> token::Client<'_> {
    let asset = env.storage().instance().get(&Key::Token).unwrap();
    token::Client::new(env, &asset)
}

#[cfg(test)]
mod test;
