use super::*;
use soroban_sdk::{
    testutils::{Address as _, Ledger},
    vec,
};

#[test]
fn payment_rules_and_refund() {
    let env = Env::default();
    env.mock_all_auths();
    let owner = Address::generate(&env);
    let agent = Address::generate(&env);
    let provider = Address::generate(&env);
    let outsider = Address::generate(&env);
    let asset = env
        .register_stellar_asset_contract_v2(owner.clone())
        .address();
    token::StellarAssetClient::new(&env, &asset).mint(&owner, &200);
    let balances = token::Client::new(&env, &asset);
    let contract = env.register(Tillbound, (asset.clone(),));
    let jobs = TillboundClient::new(&env, &contract);
    let id = BytesN::from_array(&env, &[1; 32]);
    jobs.open(
        &owner,
        &id,
        &agent,
        &vec![&env, provider.clone()],
        &200,
        &900,
    );
    assert_eq!(balances.balance(&owner), 0);
    assert_eq!(
        jobs.try_pay(&owner, &id, &outsider, &20, &1),
        Err(Ok(Error::ProviderDenied))
    );
    jobs.pay(&owner, &id, &provider, &20, &1);
    assert_eq!(
        jobs.try_pay(&owner, &id, &provider, &20, &1),
        Err(Ok(Error::InvalidSequence))
    );
    assert_eq!(
        jobs.try_pay(&owner, &id, &provider, &300, &2),
        Err(Ok(Error::BudgetExceeded))
    );
    assert_eq!(balances.balance(&provider), 20);
    assert_eq!(jobs.job(&owner, &id).remaining, 180);
    env.ledger().set_timestamp(900);
    assert_eq!(
        jobs.try_pay(&owner, &id, &provider, &20, &2),
        Err(Ok(Error::Expired))
    );
    assert_eq!(jobs.close(&owner, &id), 180);
    assert_eq!(jobs.try_close(&owner, &id), Err(Ok(Error::Closed)));
    assert_eq!(balances.balance(&owner), 180);
    assert_eq!(balances.balance(&contract), 0);
}
