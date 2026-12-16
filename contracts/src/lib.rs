#![no_std]
use soroban_sdk::{
    contract, contracterror, contractimpl, contracttype, symbol_short, Address, Env, String,
    Symbol, Vec,
};

// ---------------------------------------------------------------------------
// Configuration
// ---------------------------------------------------------------------------

/// Lifespan applied when the caller does not supply one.
const DEFAULT_TTL_SECS: u64 = 24 * 60 * 60; // 24 hours
/// Upper bound on a caller-supplied lifespan.
const MAX_TTL_SECS: u64 = 7 * 24 * 60 * 60; // 7 days
/// Minimum gap between two posts by the same author in the same cell.
const COOLDOWN_SECS: u64 = 60;
/// Maximum number of index entries `list_gists_by_cell` examines per call, so
/// a cell full of expired/hidden gists cannot exhaust the call's resources.
const MAX_SCAN_PER_CALL: u32 = 100;

/// Approximate number of ledgers per day (one ledger every ~5 seconds).
const DAY_IN_LEDGERS: u32 = 17_280;
/// When an entry's remaining TTL drops below this many ledgers, it is extended.
const TTL_THRESHOLD: u32 = 30 * DAY_IN_LEDGERS;
/// Number of ledgers persistent and instance entries are extended to.
const TTL_EXTEND_TO: u32 = 60 * DAY_IN_LEDGERS;

// ---------------------------------------------------------------------------
// Errors
// ---------------------------------------------------------------------------

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq, PartialOrd, Ord)]
#[repr(u32)]
pub enum GistError {
    /// `ttl_secs` was zero.
    TtlZero = 1,
    /// `ttl_secs` exceeded `MAX_TTL_SECS`.
    TtlTooLong = 2,
    /// This author posted in this cell less than `COOLDOWN_SECS` ago.
    CooldownActive = 3,
    /// No gist exists with the given id.
    NotFound = 4,
    /// The caller is not permitted to perform this action (not the gist's
    /// author, or not the moderator).
    NotAuthorized = 5,
    /// `initialize` has already been called.
    AlreadyInitialized = 6,
    /// A moderator action was attempted before `initialize`.
    NotInitialized = 7,
    /// Anonymous gists have no provable owner, so they cannot be edited or
    /// deleted by users — only moderated.
    AnonymousImmutable = 8,
    /// This reporter has already reported this gist.
    AlreadyReported = 9,
    /// `location_cell` or `content_hash` is empty or too long.
    InvalidInput = 10,
}

// ---------------------------------------------------------------------------
// Data types
// ---------------------------------------------------------------------------

#[contracttype]
#[derive(Clone)]
pub struct Gist {
    pub gist_id: u64,
    pub author: Option<Address>,
    pub location_cell: String,
    pub content_hash: String,
    pub created_at: u64,
    /// Ledger timestamp after which this gist is considered expired.
    pub expires_at: u64,
    /// Set by a moderator to soft-hide the gist. Hidden gists are excluded
    /// from listings but remain retrievable via `get_gist`.
    pub hidden: bool,
}

/// One page of `list_gists_by_cell` results.
#[contracttype]
#[derive(Clone)]
pub struct GistPage {
    /// Active gists found in this page.
    pub gists: Vec<Gist>,
    /// Cursor to pass to the next call, or `None` when the whole index has
    /// been examined.
    pub next_cursor: Option<u32>,
}

// ---------------------------------------------------------------------------
// Storage keys
// ---------------------------------------------------------------------------

#[contracttype]
#[derive(Clone)]
pub enum DataKey {
    /// A gist record, keyed by its id.
    Gist(u64),
    /// Ids of every gist posted in a location cell (secondary index).
    CellIndex(String),
    /// Last post timestamp for an (author, cell) pair — drives the cooldown.
    LastPost(Address, String),
    /// The moderator address, set once via `initialize`.
    Admin,
    /// Number of reports filed against a gist (advisory, for off-chain review).
    Reports(u64),
    /// Marker that `reporter` has already reported the gist (dedupe).
    Reported(u64, Address),
}

const GIST_COUNT: Symbol = symbol_short!("GCOUNT");

// ---------------------------------------------------------------------------
// Contract
// ---------------------------------------------------------------------------

#[contract]
pub struct GistRegistry;

#[contractimpl]
impl GistRegistry {
    /// Register a new gist on-chain and return its assigned `gist_id`.
    ///
    /// Authorship:
    /// * `author = Some(addr)` — a *signed* post. `addr.require_auth()` is
    ///   enforced, so a gist can never be attributed to an address that did
    ///   not authorize the call. Signed posts are also cooldown-limited.
    /// * `author = None` — an *anonymous* post. No authorization is required
    ///   and no cooldown applies (there is no on-chain identity to rate-limit;
    ///   anonymous abuse is handled off-chain by the API layer).
    ///
    /// Lifespan: `ttl_secs` defaults to [`DEFAULT_TTL_SECS`] and must be in
    /// `1..=MAX_TTL_SECS`.
    pub fn post_gist(
        env: Env,
        author: Option<Address>,
        location_cell: String,
        content_hash: String,
        ttl_secs: Option<u64>,
    ) -> Result<u64, GistError> {
        // --- input bounds (#1857) ------------------------------------------
        if location_cell.len() == 0
            || location_cell.len() > 12
            || content_hash.len() == 0
            || content_hash.len() > 100
        {
            return Err(GistError::InvalidInput);
        }

        let now = env.ledger().timestamp();

        // --- lifespan bounds (#876) ---------------------------------------
        let ttl = ttl_secs.unwrap_or(DEFAULT_TTL_SECS);
        if ttl == 0 {
            return Err(GistError::TtlZero);
        }
        if ttl > MAX_TTL_SECS {
            return Err(GistError::TtlTooLong);
        }
        let expires_at = now.checked_add(ttl).ok_or(GistError::TtlTooLong)?;

        // --- signed authorship (#874) + cooldown (#877) --------------------
        if let Some(addr) = author.clone() {
            // A forged author cannot pass this: the transaction must carry an
            // authorization entry for `addr`.
            addr.require_auth();

            let last_key = DataKey::LastPost(addr, location_cell.clone());
            if let Some(last) = env.storage().persistent().get::<DataKey, u64>(&last_key) {
                if now < last.saturating_add(COOLDOWN_SECS) {
                    return Err(GistError::CooldownActive);
                }
            }
            env.storage().persistent().set(&last_key, &now);
            Self::bump_persistent(&env, &last_key);
        }

        let gist_id: u64 = env.storage().instance().get(&GIST_COUNT).unwrap_or(0u64) + 1;

        let gist = Gist {
            gist_id,
            author,
            location_cell: location_cell.clone(),
            content_hash,
            created_at: now,
            expires_at,
            hidden: false,
        };

        env.storage()
            .persistent()
            .set(&DataKey::Gist(gist_id), &gist);
        Self::bump_persistent(&env, &DataKey::Gist(gist_id));
        env.storage().instance().set(&GIST_COUNT, &gist_id);
        Self::bump_instance(&env);

        // --- secondary index by cell (#875) --------------------------------
        // Keeps `list_gists_by_cell` proportional to the results in the cell
        // instead of scanning every gist ever posted.
        let idx_key = DataKey::CellIndex(location_cell);
        let mut ids: Vec<u64> = env
            .storage()
            .persistent()
            .get(&idx_key)
            .unwrap_or_else(|| Vec::new(&env));
        ids.push_back(gist_id);
        env.storage().persistent().set(&idx_key, &ids);
        Self::bump_persistent(&env, &idx_key);

        // Canonical event consumed by the off-chain indexer.
        env.events()
            .publish((Symbol::new(&env, "gist_posted"),), gist);

        Ok(gist_id)
    }

    /// Retrieve a gist record by id. Expired gists are still returned so that
    /// callers can inspect them; use [`Self::is_active`] to test expiry.
    pub fn get_gist(env: Env, gist_id: u64) -> Option<Gist> {
        env.storage().persistent().get(&DataKey::Gist(gist_id))
    }

    /// Whether a gist exists, has not expired, and has not been hidden by a
    /// moderator.
    pub fn is_active(env: Env, gist_id: u64) -> bool {
        match env
            .storage()
            .persistent()
            .get::<DataKey, Gist>(&DataKey::Gist(gist_id))
        {
            Some(gist) => !gist.hidden && env.ledger().timestamp() < gist.expires_at,
            None => false,
        }
    }

    /// Paginated list of the *active* (non-expired) gists in a location cell.
    ///
    /// `cursor` is a zero-based offset into the cell's index (not a gist id);
    /// `limit` caps the number of results returned. At most
    /// [`MAX_SCAN_PER_CALL`] index entries are examined per call, so a page may
    /// hold fewer than `limit` gists even when more exist: keep calling with
    /// `next_cursor` until it is `None`.
    pub fn list_gists_by_cell(
        env: Env,
        location_cell: String,
        cursor: u32,
        limit: u32,
    ) -> GistPage {
        let ids: Vec<u64> = env
            .storage()
            .persistent()
            .get(&DataKey::CellIndex(location_cell))
            .unwrap_or_else(|| Vec::new(&env));

        // A zero limit can never make progress; return an empty page rather
        // than echoing `cursor` back forever.
        if limit == 0 {
            return GistPage {
                gists: Vec::new(&env),
                next_cursor: None,
            };
        }

        let now = env.ledger().timestamp();
        let mut results = Vec::new(&env);
        let mut count: u32 = 0;
        let mut i = cursor;
        let mut scanned: u32 = 0;

        while i < ids.len() && count < limit && scanned < MAX_SCAN_PER_CALL {
            scanned += 1;
            if let Some(id) = ids.get(i) {
                if let Some(gist) = env
                    .storage()
                    .persistent()
                    .get::<DataKey, Gist>(&DataKey::Gist(id))
                {
                    if !gist.hidden && now < gist.expires_at {
                        results.push_back(gist);
                        count += 1;
                    }
                }
            }
            i += 1;
        }

        let next_cursor = if i < ids.len() { Some(i) } else { None };
        GistPage {
            gists: results,
            next_cursor,
        }
    }

    // -----------------------------------------------------------------------
    // Moderation (#878)
    // -----------------------------------------------------------------------

    /// Set the moderator address. Callable exactly once, at deploy time.
    ///
    /// Posting works without initialization; only moderator actions require it.
    ///
    /// `admin` must authorize the call, so nobody can front-run deployment and
    /// install themselves (or an arbitrary address) as moderator.
    pub fn initialize(env: Env, admin: Address) -> Result<(), GistError> {
        admin.require_auth();
        if env.storage().instance().has(&DataKey::Admin) {
            return Err(GistError::AlreadyInitialized);
        }
        env.storage().instance().set(&DataKey::Admin, &admin);
        Self::bump_instance(&env);
        Ok(())
    }

    /// The configured moderator, if `initialize` has been called.
    pub fn get_admin(env: Env) -> Option<Address> {
        env.storage().instance().get(&DataKey::Admin)
    }

    /// Soft-hide a gist. Moderator only.
    ///
    /// Hidden gists are excluded from `list_gists_by_cell` and report
    /// `is_active == false`, but remain retrievable via `get_gist` (with
    /// `hidden == true`) so moderation stays auditable. Reversible via
    /// [`Self::unhide_gist`].
    pub fn hide_gist(env: Env, gist_id: u64) -> Result<(), GistError> {
        Self::require_admin(&env)?;
        Self::set_hidden(&env, gist_id, true)?;
        env.events()
            .publish((Symbol::new(&env, "gist_hidden"),), gist_id);
        Ok(())
    }

    /// Reverse a previous [`Self::hide_gist`]. Moderator only.
    pub fn unhide_gist(env: Env, gist_id: u64) -> Result<(), GistError> {
        Self::require_admin(&env)?;
        Self::set_hidden(&env, gist_id, false)?;
        env.events()
            .publish((Symbol::new(&env, "gist_unhidden"),), gist_id);
        Ok(())
    }

    /// Permanently delete a gist. Moderator only.
    ///
    /// Prefer [`Self::hide_gist`] unless the content must not persist —
    /// removal is irreversible and leaves no record beyond the event.
    pub fn remove_gist(env: Env, gist_id: u64) -> Result<(), GistError> {
        Self::require_admin(&env)?;
        let gist: Gist = env
            .storage()
            .persistent()
            .get(&DataKey::Gist(gist_id))
            .ok_or(GistError::NotFound)?;
        env.storage().persistent().remove(&DataKey::Gist(gist_id));
        // Reporter markers (`Reported(id, reporter)`) cannot be enumerated and are left to expire.
        env.storage().persistent().remove(&DataKey::Reports(gist_id));
        Self::remove_from_cell_index(&env, &gist.location_cell, gist_id);
        env.events()
            .publish((Symbol::new(&env, "gist_removed"),), gist_id);
        Ok(())
    }

    /// Flag a gist for off-chain review. Callable by any address, once per
    /// (reporter, gist); advisory only — it never hides content on its own.
    ///
    /// `reporter` must authorize the call, and a second report of the same
    /// gist by the same reporter fails with [`GistError::AlreadyReported`].
    pub fn report_gist(env: Env, gist_id: u64, reporter: Address) -> Result<u32, GistError> {
        reporter.require_auth();
        if !env.storage().persistent().has(&DataKey::Gist(gist_id)) {
            return Err(GistError::NotFound);
        }
        let reported_key = DataKey::Reported(gist_id, reporter);
        if env.storage().persistent().has(&reported_key) {
            return Err(GistError::AlreadyReported);
        }
        env.storage().persistent().set(&reported_key, &true);
        Self::bump_persistent(&env, &reported_key);
        let key = DataKey::Reports(gist_id);
        let count: u32 = env.storage().persistent().get(&key).unwrap_or(0) + 1;
        env.storage().persistent().set(&key, &count);
        Self::bump_persistent(&env, &key);
        env.events()
            .publish((Symbol::new(&env, "gist_reported"),), (gist_id, count));
        Ok(count)
    }

    /// Number of reports filed against a gist.
    pub fn report_count(env: Env, gist_id: u64) -> u32 {
        env.storage()
            .persistent()
            .get(&DataKey::Reports(gist_id))
            .unwrap_or(0)
    }

    // -----------------------------------------------------------------------
    // Author edit / delete (#879)
    // -----------------------------------------------------------------------

    /// Replace a gist's content pointer. Original author only.
    ///
    /// Anonymous gists cannot be edited — there is no provable owner.
    pub fn edit_gist(env: Env, gist_id: u64, new_content_hash: String) -> Result<(), GistError> {
        let mut gist = Self::load_authored(&env, gist_id)?;
        gist.content_hash = new_content_hash;
        env.storage()
            .persistent()
            .set(&DataKey::Gist(gist_id), &gist);
        Self::bump_persistent(&env, &DataKey::Gist(gist_id));
        env.events()
            .publish((Symbol::new(&env, "gist_edited"),), gist);
        Ok(())
    }

    /// Delete your own gist. Original author only.
    ///
    /// Anonymous gists cannot be deleted by users — only moderated.
    pub fn delete_gist(env: Env, gist_id: u64) -> Result<(), GistError> {
        let gist = Self::load_authored(&env, gist_id)?;
        env.storage().persistent().remove(&DataKey::Gist(gist_id));
        // Reporter markers (`Reported(id, reporter)`) cannot be enumerated and are left to expire.
        env.storage().persistent().remove(&DataKey::Reports(gist_id));
        Self::remove_from_cell_index(&env, &gist.location_cell, gist_id);
        env.events()
            .publish((Symbol::new(&env, "gist_deleted"),), gist_id);
        Ok(())
    }

    // -----------------------------------------------------------------------
    // Internal helpers
    // -----------------------------------------------------------------------

    /// Extend the TTL of a persistent entry so it is not archived.
    fn bump_persistent(env: &Env, key: &DataKey) {
        env.storage()
            .persistent()
            .extend_ttl(key, TTL_THRESHOLD, TTL_EXTEND_TO);
    }

    /// Extend the TTL of instance storage (gist counter and moderator).
    fn bump_instance(env: &Env) {
        env.storage()
            .instance()
            .extend_ttl(TTL_THRESHOLD, TTL_EXTEND_TO);
    }

    /// Remove `gist_id` from the per-cell index so listings do not keep
    /// scanning ids of gists that no longer exist.
    fn remove_from_cell_index(env: &Env, location_cell: &String, gist_id: u64) {
        let idx_key = DataKey::CellIndex(location_cell.clone());
        let ids: Vec<u64> = match env.storage().persistent().get(&idx_key) {
            Some(ids) => ids,
            None => return,
        };
        let mut kept: Vec<u64> = Vec::new(env);
        for id in ids.iter() {
            if id != gist_id {
                kept.push_back(id);
            }
        }
        env.storage().persistent().set(&idx_key, &kept);
        Self::bump_persistent(env, &idx_key);
    }

    /// Require that the call is authorized by the configured moderator.
    fn require_admin(env: &Env) -> Result<(), GistError> {
        let admin: Address = env
            .storage()
            .instance()
            .get(&DataKey::Admin)
            .ok_or(GistError::NotInitialized)?;
        admin.require_auth();
        Ok(())
    }

    /// Load a gist, requiring that the call is authorized by its author.
    fn load_authored(env: &Env, gist_id: u64) -> Result<Gist, GistError> {
        let gist: Gist = env
            .storage()
            .persistent()
            .get(&DataKey::Gist(gist_id))
            .ok_or(GistError::NotFound)?;

        match gist.author.clone() {
            // A different address cannot pass this: the transaction must carry
            // an authorization entry for the stored author.
            Some(author) => author.require_auth(),
            None => return Err(GistError::AnonymousImmutable),
        }
        Ok(gist)
    }

    /// Set the `hidden` flag on an existing gist.
    fn set_hidden(env: &Env, gist_id: u64, hidden: bool) -> Result<(), GistError> {
        let mut gist: Gist = env
            .storage()
            .persistent()
            .get(&DataKey::Gist(gist_id))
            .ok_or(GistError::NotFound)?;
        gist.hidden = hidden;
        env.storage()
            .persistent()
            .set(&DataKey::Gist(gist_id), &gist);
        Self::bump_persistent(env, &DataKey::Gist(gist_id));
        Ok(())
    }
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

#[cfg(test)]
mod tests {
    use super::*;
    use soroban_sdk::testutils::{Address as _, Events, Ledger};
    use soroban_sdk::{Env, String, TryIntoVal, Val};

    fn setup(env: &Env) -> GistRegistryClient<'_> {
        let contract_id = env.register(GistRegistry, ());
        GistRegistryClient::new(env, &contract_id)
    }

    fn cell(env: &Env, s: &str) -> String {
        String::from_str(env, s)
    }

    // -- storage TTL ---------------------------------------------------------

    #[test]
    fn posted_gist_survives_ledgers_past_the_default_entry_ttl() {
        let env = Env::default();
        let client = setup(&env);
        env.ledger().set_timestamp(1_000_000);

        let location = cell(&env, "r3gx");
        let hash = cell(&env, "QmTtl");
        let id = client.post_gist(&None, &location, &hash, &Some(MAX_TTL_SECS));

        // Advance well beyond the default minimum entry TTL, but inside the
        // window the contract extended the entries to.
        env.ledger()
            .with_mut(|l| l.sequence_number += TTL_EXTEND_TO / 2);

        assert!(client.get_gist(&id).is_some());
        assert_eq!(client.list_gists_by_cell(&location, &0, &10).gists.len(), 1);
    }

    // -- posting / retrieval -------------------------------------------------

    #[test]
    fn anonymous_post_succeeds_and_is_retrievable() {
        let env = Env::default();
        let client = setup(&env);
        env.ledger().set_timestamp(1_000_000);

        let location = cell(&env, "r3gx");
        let hash = cell(&env, "QmTest123");

        let id = client.post_gist(&None, &location, &hash, &None);
        assert_eq!(id, 1);

        let gist = client.get_gist(&id).expect("gist should exist");
        assert_eq!(gist.gist_id, 1);
        assert_eq!(gist.location_cell, location);
        assert_eq!(gist.content_hash, hash);
        assert_eq!(gist.created_at, 1_000_000);
        // default TTL applied
        assert_eq!(gist.expires_at, 1_000_000 + DEFAULT_TTL_SECS);
        assert!(gist.author.is_none());
    }

    #[test]
    fn post_gist_emits_one_event() {
        let env = Env::default();
        let client = setup(&env);

        client.post_gist(&None, &cell(&env, "r3gx"), &cell(&env, "QmEvent"), &None);

        assert_eq!(env.events().all().len(), 1);
    }

    // -- signed authorship (#874) -------------------------------------------

    #[test]
    fn signed_post_records_the_author() {
        let env = Env::default();
        env.mock_all_auths();
        let client = setup(&env);

        let author = Address::generate(&env);
        let id = client.post_gist(
            &Some(author.clone()),
            &cell(&env, "r3gx"),
            &cell(&env, "QmSigned"),
            &None,
        );

        let gist = client.get_gist(&id).unwrap();
        assert_eq!(gist.author, Some(author));
    }

    #[test]
    fn deleting_a_gist_prunes_it_from_the_cell_index() {
        let env = Env::default();
        env.mock_all_auths();
        let client = setup(&env);
        let author = Address::generate(&env);
        let location = cell(&env, "r3gx");
        let keep = client.post_gist(&None, &location, &cell(&env, "Qm0"), &None);
        let id = client.post_gist(&Some(author), &location, &cell(&env, "Qm1"), &None);

        client.delete_gist(&id);

        let contract_id = client.address.clone();
        let ids: Vec<u64> = env.as_contract(&contract_id, || {
            env.storage()
                .persistent()
                .get(&DataKey::CellIndex(location.clone()))
                .unwrap()
        });
        assert_eq!(ids.len(), 1);
        assert_eq!(ids.get(0), Some(keep));
    }

    #[test]
    fn removing_a_gist_prunes_it_from_the_cell_index() {
        let env = Env::default();
        env.mock_all_auths();
        let client = setup(&env);
        client.initialize(&Address::generate(&env));
        let location = cell(&env, "r3gx");
        let id = client.post_gist(&None, &location, &cell(&env, "Qm1"), &None);

        client.remove_gist(&id);

        let contract_id = client.address.clone();
        let ids: Vec<u64> = env.as_contract(&contract_id, || {
            env.storage()
                .persistent()
                .get(&DataKey::CellIndex(location.clone()))
                .unwrap()
        });
        assert_eq!(ids.len(), 0);
    }

    #[test]
    #[should_panic]
    fn signed_post_without_authorization_is_rejected() {
        let env = Env::default();
        // NOTE: no mock_all_auths() — the required authorization is absent, so
        // require_auth must reject the call (a forged author cannot post).
        let client = setup(&env);

        let author = Address::generate(&env);
        client.post_gist(
            &Some(author),
            &cell(&env, "r3gx"),
            &cell(&env, "QmForged"),
            &None,
        );
    }

    // -- expiry (#876) -------------------------------------------------------

    #[test]
    fn gist_is_active_before_expiry_and_inactive_after() {
        let env = Env::default();
        let client = setup(&env);
        env.ledger().set_timestamp(1_000);

        let id = client.post_gist(
            &None,
            &cell(&env, "r3gx"),
            &cell(&env, "QmTtl"),
            &Some(100u64),
        );
        assert!(client.is_active(&id));

        env.ledger().set_timestamp(1_000 + 101);
        assert!(!client.is_active(&id));
        // the record itself is still retrievable
        assert!(client.get_gist(&id).is_some());
    }

    #[test]
    fn expired_gists_are_excluded_from_listings() {
        let env = Env::default();
        let client = setup(&env);
        env.ledger().set_timestamp(1_000);

        let location = cell(&env, "r3gx");
        client.post_gist(&None, &location, &cell(&env, "QmShort"), &Some(50u64));
        client.post_gist(&None, &location, &cell(&env, "QmLong"), &Some(5_000u64));

        assert_eq!(client.list_gists_by_cell(&location, &0, &10).gists.len(), 2);

        env.ledger().set_timestamp(1_000 + 100); // first one expired
        let active = client.list_gists_by_cell(&location, &0, &10).gists;
        assert_eq!(active.len(), 1);
        assert_eq!(active.get(0).unwrap().content_hash, cell(&env, "QmLong"));
    }

    #[test]
    fn ttl_bounds_are_enforced() {
        let env = Env::default();
        let client = setup(&env);
        let location = cell(&env, "r3gx");
        let hash = cell(&env, "QmBound");

        assert_eq!(
            client.try_post_gist(&None, &location, &hash, &Some(0u64)),
            Err(Ok(GistError::TtlZero))
        );
        assert_eq!(
            client.try_post_gist(&None, &location, &hash, &Some(MAX_TTL_SECS + 1)),
            Err(Ok(GistError::TtlTooLong))
        );
        // the upper bound itself is accepted
        assert!(client
            .try_post_gist(&None, &location, &hash, &Some(MAX_TTL_SECS))
            .is_ok());
    }

    // -- cooldown (#877) -----------------------------------------------------

    #[test]
    fn same_author_cannot_post_twice_in_a_cell_within_the_cooldown() {
        let env = Env::default();
        env.mock_all_auths();
        let client = setup(&env);
        env.ledger().set_timestamp(10_000);

        let author = Address::generate(&env);
        let location = cell(&env, "r3gx");

        client.post_gist(&Some(author.clone()), &location, &cell(&env, "Qm1"), &None);

        assert_eq!(
            client.try_post_gist(&Some(author), &location, &cell(&env, "Qm2"), &None),
            Err(Ok(GistError::CooldownActive))
        );
    }

    #[test]
    fn cooldown_expires_and_other_cells_are_unaffected() {
        let env = Env::default();
        env.mock_all_auths();
        let client = setup(&env);
        env.ledger().set_timestamp(10_000);

        let author = Address::generate(&env);
        let cell_a = cell(&env, "r3gx");
        let cell_b = cell(&env, "u4ht");

        client.post_gist(&Some(author.clone()), &cell_a, &cell(&env, "Qm1"), &None);

        // a different cell is not blocked
        assert!(client
            .try_post_gist(&Some(author.clone()), &cell_b, &cell(&env, "Qm2"), &None)
            .is_ok());

        // once the window elapses, the original cell is allowed again
        env.ledger().set_timestamp(10_000 + COOLDOWN_SECS);
        assert!(client
            .try_post_gist(&Some(author), &cell_a, &cell(&env, "Qm3"), &None)
            .is_ok());
    }

    #[test]
    fn anonymous_posts_are_not_cooldown_limited() {
        let env = Env::default();
        let client = setup(&env);
        env.ledger().set_timestamp(10_000);

        let location = cell(&env, "r3gx");
        client.post_gist(&None, &location, &cell(&env, "Qm1"), &None);
        client.post_gist(&None, &location, &cell(&env, "Qm2"), &None);

        assert_eq!(client.list_gists_by_cell(&location, &0, &10).gists.len(), 2);
    }

    // -- cell index / pagination (#875) --------------------------------------

    #[test]
    fn listing_returns_only_the_requested_cell() {
        let env = Env::default();
        let client = setup(&env);

        let cell_a = cell(&env, "r3gx");
        let cell_b = cell(&env, "u4ht");
        let hash = cell(&env, "Qm000");

        client.post_gist(&None, &cell_a, &hash, &None);
        client.post_gist(&None, &cell_b, &hash, &None);
        client.post_gist(&None, &cell_a, &hash, &None);

        assert_eq!(client.list_gists_by_cell(&cell_a, &0, &10).gists.len(), 2);
        assert_eq!(client.list_gists_by_cell(&cell_b, &0, &10).gists.len(), 1);
    }

    #[test]
    fn listing_paginates_by_cursor_and_limit() {
        let env = Env::default();
        let client = setup(&env);

        let location = cell(&env, "r3gx");
        for _ in 0..5 {
            client.post_gist(&None, &location, &cell(&env, "Qm"), &None);
        }

        let page1 = client.list_gists_by_cell(&location, &0, &2).gists;
        assert_eq!(page1.len(), 2);
        assert_eq!(page1.get(0).unwrap().gist_id, 1);
        assert_eq!(page1.get(1).unwrap().gist_id, 2);

        let page2 = client.list_gists_by_cell(&location, &2, &2).gists;
        assert_eq!(page2.len(), 2);
        assert_eq!(page2.get(0).unwrap().gist_id, 3);

        let page3 = client.list_gists_by_cell(&location, &4, &2).gists;
        assert_eq!(page3.len(), 1);
    }

    #[test]
    fn listing_with_zero_limit_returns_empty_page_without_cursor() {
        let env = Env::default();
        let client = setup(&env);

        let location = cell(&env, "r3gx");
        client.post_gist(&None, &location, &cell(&env, "Qm"), &None);

        let page = client.list_gists_by_cell(&location, &0, &0);
        assert_eq!(page.gists.len(), 0);
        assert_eq!(page.next_cursor, None);
    }

    #[test]
    fn listing_with_cursor_past_the_end_returns_empty_page() {
        let env = Env::default();
        let client = setup(&env);

        let location = cell(&env, "r3gx");
        client.post_gist(&None, &location, &cell(&env, "Qm"), &None);

        let page = client.list_gists_by_cell(&location, &1000, &10);
        assert_eq!(page.gists.len(), 0);
        assert_eq!(page.next_cursor, None);
    }

    #[test]
    fn listing_caps_entries_examined_and_returns_a_resume_cursor() {
        let env = Env::default();
        let client = setup(&env);
        env.ledger().set_timestamp(1_000_000);

        let location = cell(&env, "r3gx");
        // Many gists that will be expired by the time we list.
        for _ in 0..(MAX_SCAN_PER_CALL + 5) {
            client.post_gist(&None, &location, &cell(&env, "Qm"), &Some(10));
        }
        env.ledger().set_timestamp(1_000_100);
        // Two more that are still active.
        client.post_gist(&None, &location, &cell(&env, "Qm"), &None);
        client.post_gist(&None, &location, &cell(&env, "Qm"), &None);

        let page = client.list_gists_by_cell(&location, &0, &10);
        assert_eq!(page.gists.len(), 0);
        assert_eq!(page.next_cursor, Some(MAX_SCAN_PER_CALL));

        let page = client.list_gists_by_cell(&location, &MAX_SCAN_PER_CALL, &10);
        assert_eq!(page.gists.len(), 2);
        assert_eq!(page.next_cursor, None);
    }

    #[test]
    fn listing_an_unknown_cell_is_empty() {
        let env = Env::default();
        let client = setup(&env);

        assert_eq!(
            client
                .list_gists_by_cell(&cell(&env, "nope"), &0, &10)
                .gists
                .len(),
            0
        );
    }

    // -- initialization / moderator (#878) -----------------------------------

    #[test]
    fn initialize_sets_the_admin_once() {
        let env = Env::default();
        env.mock_all_auths();
        let client = setup(&env);
        let admin = Address::generate(&env);

        assert!(client.get_admin().is_none());
        client.initialize(&admin);
        assert_eq!(client.get_admin(), Some(admin.clone()));

        assert_eq!(
            client.try_initialize(&admin),
            Err(Ok(GistError::AlreadyInitialized))
        );
    }

    #[test]
    #[should_panic]
    fn initialize_without_admin_authorization_is_rejected() {
        let env = Env::default();
        // NOTE: no mock_all_auths() — the admin's authorization is absent.
        let client = setup(&env);
        client.initialize(&Address::generate(&env));
    }

    #[test]
    fn moderation_before_initialize_is_rejected() {
        let env = Env::default();
        env.mock_all_auths();
        let client = setup(&env);

        let id = client.post_gist(&None, &cell(&env, "r3gx"), &cell(&env, "Qm1"), &None);

        assert_eq!(
            client.try_hide_gist(&id),
            Err(Ok(GistError::NotInitialized))
        );
    }

    #[test]
    fn moderator_can_hide_and_unhide_a_gist() {
        let env = Env::default();
        env.mock_all_auths();
        let client = setup(&env);
        client.initialize(&Address::generate(&env));

        let location = cell(&env, "r3gx");
        let id = client.post_gist(&None, &location, &cell(&env, "Qm1"), &None);
        assert!(client.is_active(&id));

        client.hide_gist(&id);

        // excluded from listings and inactive, but still auditable
        assert_eq!(client.list_gists_by_cell(&location, &0, &10).gists.len(), 0);
        assert!(!client.is_active(&id));
        let gist = client
            .get_gist(&id)
            .expect("hidden gist is still retrievable");
        assert!(gist.hidden);

        client.unhide_gist(&id);
        assert!(client.is_active(&id));
        assert_eq!(client.list_gists_by_cell(&location, &0, &10).gists.len(), 1);
    }

    #[test]
    #[should_panic]
    fn hiding_without_moderator_authorization_is_rejected() {
        let env = Env::default();
        env.mock_all_auths();
        let client = setup(&env);
        client.initialize(&Address::generate(&env));
        let id = client.post_gist(&None, &cell(&env, "r3gx"), &cell(&env, "Qm1"), &None);

        // Drop the mocked authorizations: the admin's require_auth can no
        // longer be satisfied, so moderation must fail.
        env.set_auths(&[]);
        client.hide_gist(&id);
    }

    #[test]
    fn moderator_can_remove_a_gist_permanently() {
        let env = Env::default();
        env.mock_all_auths();
        let client = setup(&env);
        client.initialize(&Address::generate(&env));

        let location = cell(&env, "r3gx");
        let id = client.post_gist(&None, &location, &cell(&env, "Qm1"), &None);

        client.remove_gist(&id);

        assert!(client.get_gist(&id).is_none());
        assert!(!client.is_active(&id));
        assert_eq!(client.list_gists_by_cell(&location, &0, &10).gists.len(), 0);
        // removing again reports NotFound
        assert_eq!(client.try_remove_gist(&id), Err(Ok(GistError::NotFound)));
    }

    #[test]
    fn moderating_an_unknown_gist_reports_not_found() {
        let env = Env::default();
        env.mock_all_auths();
        let client = setup(&env);
        client.initialize(&Address::generate(&env));

        assert_eq!(client.try_hide_gist(&999), Err(Ok(GistError::NotFound)));
    }

    // -- reporting (#878, advisory) -----------------------------------------

    #[test]
    fn anyone_can_report_and_reports_accumulate() {
        let env = Env::default();
        env.mock_all_auths();
        let client = setup(&env);

        let location = cell(&env, "r3gx");
        let id = client.post_gist(&None, &location, &cell(&env, "Qm1"), &None);
        let r1 = Address::generate(&env);
        let r2 = Address::generate(&env);

        assert_eq!(client.report_count(&id), 0);
        assert_eq!(client.report_gist(&id, &r1), 1);
        assert_eq!(client.report_gist(&id, &r2), 2);
        assert_eq!(client.report_count(&id), 2);

        // the same reporter cannot report the same gist twice
        assert_eq!(
            client.try_report_gist(&id, &r1),
            Err(Ok(GistError::AlreadyReported))
        );
        assert_eq!(client.report_count(&id), 2);

        // reporting is advisory — it must not hide the gist on its own
        assert!(client.is_active(&id));
        assert_eq!(client.list_gists_by_cell(&location, &0, &10).gists.len(), 1);

        assert_eq!(
            client.try_report_gist(&999, &r1),
            Err(Ok(GistError::NotFound))
        );
    }

    // -- author edit / delete (#879) ----------------------------------------

    #[test]
    fn author_can_edit_their_own_gist() {
        let env = Env::default();
        env.mock_all_auths();
        let client = setup(&env);

        let author = Address::generate(&env);
        let id = client.post_gist(
            &Some(author),
            &cell(&env, "r3gx"),
            &cell(&env, "QmOld"),
            &None,
        );

        client.edit_gist(&id, &cell(&env, "QmNew"));

        let gist = client.get_gist(&id).unwrap();
        assert_eq!(gist.content_hash, cell(&env, "QmNew"));
        // metadata is preserved
        assert_eq!(gist.gist_id, id);
    }

    #[test]
    fn author_can_delete_their_own_gist() {
        let env = Env::default();
        env.mock_all_auths();
        let client = setup(&env);

        let author = Address::generate(&env);
        let location = cell(&env, "r3gx");
        let id = client.post_gist(&Some(author), &location, &cell(&env, "Qm1"), &None);

        client.delete_gist(&id);

        assert!(client.get_gist(&id).is_none());
        assert_eq!(client.list_gists_by_cell(&location, &0, &10).gists.len(), 0);
    }

    #[test]
    #[should_panic]
    fn a_different_address_cannot_edit_someone_elses_gist() {
        let env = Env::default();
        env.mock_all_auths();
        let client = setup(&env);

        let author = Address::generate(&env);
        let id = client.post_gist(
            &Some(author),
            &cell(&env, "r3gx"),
            &cell(&env, "QmOld"),
            &None,
        );

        // Without the author's authorization the edit must be rejected.
        env.set_auths(&[]);
        client.edit_gist(&id, &cell(&env, "QmHijacked"));
    }

    #[test]
    fn anonymous_gists_cannot_be_edited_or_deleted() {
        let env = Env::default();
        env.mock_all_auths();
        let client = setup(&env);

        let id = client.post_gist(&None, &cell(&env, "r3gx"), &cell(&env, "Qm1"), &None);

        assert_eq!(
            client.try_edit_gist(&id, &cell(&env, "QmNew")),
            Err(Ok(GistError::AnonymousImmutable))
        );
        assert_eq!(
            client.try_delete_gist(&id),
            Err(Ok(GistError::AnonymousImmutable))
        );
    }

    #[test]
    fn editing_an_unknown_gist_reports_not_found() {
        let env = Env::default();
        env.mock_all_auths();
        let client = setup(&env);

        assert_eq!(
            client.try_edit_gist(&999, &cell(&env, "QmNew")),
            Err(Ok(GistError::NotFound))
        );
        assert_eq!(client.try_delete_gist(&999), Err(Ok(GistError::NotFound)));
    }

    // -- interaction between features ---------------------------------------

    #[test]
    fn moderation_and_expiry_are_independent() {
        let env = Env::default();
        env.mock_all_auths();
        let client = setup(&env);
        client.initialize(&Address::generate(&env));
        env.ledger().set_timestamp(1_000);

        let location = cell(&env, "r3gx");
        let id = client.post_gist(&None, &location, &cell(&env, "Qm1"), &Some(100u64));

        client.hide_gist(&id);
        assert!(!client.is_active(&id));

        // unhiding an expired gist does not resurrect it
        env.ledger().set_timestamp(1_000 + 500);
        client.unhide_gist(&id);
        assert!(!client.is_active(&id));
        assert_eq!(client.list_gists_by_cell(&location, &0, &10).gists.len(), 0);
    }

    // -- event emission ------------------------------------------------------
    //
    // Every state-changing entry point publishes exactly one contract event so
    // the API layer and explorers can follow the registry. These tests pin down
    // the topic and the payload of each one; a silent rename of a topic symbol
    // breaks every downstream indexer, so the assertions are deliberately
    // literal.

    /// Decode the most recently published event as `(topic, data)`.
    ///
    /// Works whether `env.events().all()` is cumulative or per-invocation,
    /// because the interesting event is always the last one published.
    fn last_event(env: &Env) -> (Symbol, Val) {
        let events = env.events().all();
        let (_, topics, data) = events.get(events.len() - 1).unwrap();
        let topic = topics.get(0).unwrap().try_into_val(env).unwrap();
        (topic, data)
    }

    /// `report_gist` publishes its payload as a `(gist_id, count)` pair.
    fn decode_report_payload(env: &Env, data: Val) -> (u64, u32) {
        let parts: Vec<Val> = data.try_into_val(env).unwrap();
        (
            parts.get(0).unwrap().try_into_val(env).unwrap(),
            parts.get(1).unwrap().try_into_val(env).unwrap(),
        )
    }

    // -- #1427: edit / delete ------------------------------------------------

    #[test]
    fn editing_a_gist_emits_gist_edited() {
        let env = Env::default();
        env.mock_all_auths();
        let client = setup(&env);
        client.initialize(&Address::generate(&env));

        let author = Address::generate(&env);
        let id = client.post_gist(
            &Some(author),
            &cell(&env, "r3gx"),
            &cell(&env, "Qm1"),
            &None,
        );
        let new_hash = cell(&env, "Qm2");
        client.edit_gist(&id, &new_hash);

        let (topic, data) = last_event(&env);
        assert_eq!(topic, Symbol::new(&env, "gist_edited"));

        // The payload is the full updated gist, so an indexer can pick up the
        // new content pointer without a follow-up read.
        let gist: Gist = data.try_into_val(&env).unwrap();
        assert_eq!(gist.gist_id, id);
        assert_eq!(gist.content_hash, new_hash);
    }

    #[test]
    fn deleting_a_gist_emits_gist_deleted() {
        let env = Env::default();
        env.mock_all_auths();
        let client = setup(&env);
        client.initialize(&Address::generate(&env));

        let author = Address::generate(&env);
        let id = client.post_gist(
            &Some(author),
            &cell(&env, "r3gx"),
            &cell(&env, "Qm1"),
            &None,
        );
        client.delete_gist(&id);

        let (topic, data) = last_event(&env);
        assert_eq!(topic, Symbol::new(&env, "gist_deleted"));

        let payload: u64 = data.try_into_val(&env).unwrap();
        assert_eq!(payload, id);

        // and the deletion itself is observable
        assert!(client.get_gist(&id).is_none());
    }

    // -- #1428: hide / unhide / remove / report ------------------------------

    #[test]
    fn hiding_a_gist_emits_gist_hidden() {
        let env = Env::default();
        env.mock_all_auths();
        let client = setup(&env);
        client.initialize(&Address::generate(&env));

        let id = client.post_gist(&None, &cell(&env, "r3gx"), &cell(&env, "Qm1"), &None);
        client.hide_gist(&id);

        let (topic, data) = last_event(&env);
        assert_eq!(topic, Symbol::new(&env, "gist_hidden"));

        let payload: u64 = data.try_into_val(&env).unwrap();
        assert_eq!(payload, id);
    }

    #[test]
    fn unhiding_a_gist_emits_gist_unhidden() {
        let env = Env::default();
        env.mock_all_auths();
        let client = setup(&env);
        client.initialize(&Address::generate(&env));

        let id = client.post_gist(&None, &cell(&env, "r3gx"), &cell(&env, "Qm1"), &None);
        client.hide_gist(&id);
        client.unhide_gist(&id);

        // the last of the two events is the unhide, not the hide
        let (topic, data) = last_event(&env);
        assert_eq!(topic, Symbol::new(&env, "gist_unhidden"));

        let payload: u64 = data.try_into_val(&env).unwrap();
        assert_eq!(payload, id);
    }

    #[test]
    fn removing_a_gist_emits_gist_removed() {
        let env = Env::default();
        env.mock_all_auths();
        let client = setup(&env);
        client.initialize(&Address::generate(&env));

        let id = client.post_gist(&None, &cell(&env, "r3gx"), &cell(&env, "Qm1"), &None);
        client.remove_gist(&id);

        let (topic, data) = last_event(&env);
        assert_eq!(topic, Symbol::new(&env, "gist_removed"));

        let payload: u64 = data.try_into_val(&env).unwrap();
        assert_eq!(payload, id);

        assert!(client.get_gist(&id).is_none());
    }

    #[test]
    fn reporting_a_gist_emits_gist_reported_with_a_running_count() {
        let env = Env::default();
        env.mock_all_auths();
        let client = setup(&env);
        client.initialize(&Address::generate(&env));

        let id = client.post_gist(&None, &cell(&env, "r3gx"), &cell(&env, "Qm1"), &None);

        let r1 = Address::generate(&env);
        let r2 = Address::generate(&env);
        assert_eq!(client.report_gist(&id, &r1), 1);
        let (topic, data) = last_event(&env);
        assert_eq!(topic, Symbol::new(&env, "gist_reported"));
        let (reported_id, count) = decode_report_payload(&env, data);
        assert_eq!(reported_id, id);
        assert_eq!(count, 1);

        // A second report moves both the return value and the published count.
        assert_eq!(client.report_gist(&id, &r2), 2);
        let (topic, data) = last_event(&env);
        assert_eq!(topic, Symbol::new(&env, "gist_reported"));
        let (reported_id, count) = decode_report_payload(&env, data);
        assert_eq!(reported_id, id);
        assert_eq!(count, 2);

        assert_eq!(client.report_count(&id), 2);
    }
}
