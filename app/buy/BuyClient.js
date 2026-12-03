"use client";

import { useMemo, useState, useEffect, useCallback, Suspense } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import AccountCard from "../../components/AccountCard";
import PriceRangeSlider from "../../components/PriceRangeSlider";
import { BUDGET_TIERS, LISTING_TYPES } from "../../lib/mockAccounts";
import { GAMES } from "../../lib/games";
import styles from "./buy.module.css";

const MIN_PRICE = 0;
const MAX_PRICE = 15000;
const PRICE_STEP = 500;

function snapAndClamp(val, low, high) {
  const stepped = Math.round((val - MIN_PRICE) / PRICE_STEP) * PRICE_STEP + MIN_PRICE;
  return Math.min(high, Math.max(low, stepped));
}

function parseInitialRange(urlMinPrice, urlMaxPrice, urlBudget) {
  const hasMin = urlMinPrice !== null && urlMinPrice !== "" && Number.isFinite(Number(urlMinPrice));
  const hasMax = urlMaxPrice !== null && urlMaxPrice !== "" && Number.isFinite(Number(urlMaxPrice));

  if (hasMin || hasMax) {
    let min = hasMin ? snapAndClamp(Number(urlMinPrice), MIN_PRICE, MAX_PRICE - PRICE_STEP) : MIN_PRICE;
    const max = hasMax ? snapAndClamp(Number(urlMaxPrice), MIN_PRICE + PRICE_STEP, MAX_PRICE) : MAX_PRICE;
    if (min > max - PRICE_STEP) {
      min = Math.max(MIN_PRICE, max - PRICE_STEP);
    }
    return [min, max];
  }

  if (urlBudget) {
    const tier = BUDGET_TIERS.find((b) => b.id === urlBudget);
    if (tier) {
      return [tier.min, tier.max];
    }
  }

  return [MIN_PRICE, MAX_PRICE];
}

function BuyClientContent({ initialAccounts }) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const urlGame = searchParams.get("game");
  const urlBudget = searchParams.get("budget");
  const urlMinPrice = searchParams.get("minPrice");
  const urlMaxPrice = searchParams.get("maxPrice");

  const [accounts] = useState(initialAccounts ?? []);

  const [query, setQuery] = useState("");
  const [activeGame, setActiveGame] = useState(urlGame || null);
  const [priceRange, setPriceRange] = useState(() =>
    parseInitialRange(urlMinPrice, urlMaxPrice, urlBudget)
  );
  const [activeType, setActiveType] = useState(null);
  const [sortBy, setSortBy] = useState("newest");

  useEffect(() => {
    setActiveGame(urlGame || null);
  }, [urlGame]);

  useEffect(() => {
    setPriceRange(parseInitialRange(urlMinPrice, urlMaxPrice, urlBudget));
  }, [urlMinPrice, urlMaxPrice, urlBudget]);

  const syncUrlParams = useCallback(
    (updates) => {
      const params = new URLSearchParams(searchParams.toString());
      Object.entries(updates).forEach(([key, val]) => {
        if (val === null || val === undefined || val === "") {
          params.delete(key);
        } else {
          params.set(key, String(val));
        }
      });
      const qs = params.toString();
      router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
    },
    [pathname, router, searchParams]
  );

  const activeBudget = useMemo(() => {
    const matched = BUDGET_TIERS.find(
      (b) => b.min === priceRange[0] && b.max === priceRange[1]
    );
    return matched ? matched.id : null;
  }, [priceRange]);

  const handleToggleGame = useCallback(
    (gameId) => {
      const nextGame = activeGame === gameId ? null : gameId;
      setActiveGame(nextGame);
      syncUrlParams({ game: nextGame });
    },
    [activeGame, syncUrlParams]
  );

  const handleToggleBudget = useCallback(
    (tier) => {
      const isSelected = activeBudget === tier.id;
      const nextRange = isSelected ? [MIN_PRICE, MAX_PRICE] : [tier.min, tier.max];
      setPriceRange(nextRange);
      syncUrlParams({
        minPrice: nextRange[0] > MIN_PRICE ? nextRange[0] : null,
        maxPrice: nextRange[1] < MAX_PRICE ? nextRange[1] : null,
        budget: null,
      });
    },
    [activeBudget, syncUrlParams]
  );

  const handlePriceChangeEnd = useCallback(
    ([nextMin, nextMax]) => {
      syncUrlParams({
        minPrice: nextMin > MIN_PRICE ? nextMin : null,
        maxPrice: nextMax < MAX_PRICE ? nextMax : null,
        budget: null,
      });
    },
    [syncUrlParams]
  );

  const handlePriceReset = useCallback(() => {
    setPriceRange([MIN_PRICE, MAX_PRICE]);
    syncUrlParams({
      minPrice: null,
      maxPrice: null,
      budget: null,
    });
  }, [syncUrlParams]);

  const filtered = useMemo(() => {
    const [minPrice, maxPrice] = priceRange;
    const result = accounts.filter((acc) => {
      const matchesQuery =
        query.trim() === "" ||
        acc.title.toLowerCase().includes(query.toLowerCase()) ||
        acc.rank.toLowerCase().includes(query.toLowerCase());

      const matchesGame = !activeGame || acc.game === activeGame;

      const matchesMin = acc.price >= minPrice;
      const matchesMax = maxPrice >= MAX_PRICE ? true : acc.price <= maxPrice;
      const matchesBudget = matchesMin && matchesMax;

      const matchesType = !activeType || acc.listingType === activeType;

      return matchesQuery && matchesGame && matchesBudget && matchesType;
    });

    const sorted = [...result];
    if (sortBy === "price_asc") sorted.sort((a, b) => a.price - b.price);
    else if (sortBy === "price_desc") sorted.sort((a, b) => b.price - a.price);
    else if (sortBy === "newest") {
      sorted.sort((a, b) => new Date(b.createdAt || 0) - new Date(a.createdAt || 0));
    }

    return sorted;
  }, [accounts, query, activeGame, priceRange, activeType, sortBy]);

  return (
    <div className={styles.page}>
      <section className={styles.hero}>
        <h1 className={styles.heading}>Find an account that fits your budget</h1>
        <p className={styles.subheading}>
          {accounts.length > 0
            ? `${accounts.length} accounts currently listed across Valorant, Clash of Clans & BGMI`
            : "New listings added daily — check back soon."}
        </p>
      </section>

      {/* Budget Range Section */}
      <section className={styles.budgetTierSection}>
        <div className={styles.budgetHeader}>
          <span className={styles.budgetBadge}>BUDGET RANGE</span>
          <h2 className={styles.budgetHeading}>Filter By Price Tier</h2>
          <p className={styles.budgetSub}>Select a tier below or use the filter chips to discover listings within your target budget.</p>
        </div>

        <div className={styles.budgetGrid}>
          {BUDGET_TIERS.map((tier) => {
            const isSelected = activeBudget === tier.id;
            return (
              <button
                key={tier.id}
                type="button"
                onClick={() => handleToggleBudget(tier)}
                className={`${styles.budgetCard} ${isSelected ? styles.budgetCardActive : ""}`}
              >
                <div className={styles.budgetCardTop}>
                  <span className={styles.budgetCardPrice}>{tier.label}</span>
                  {isSelected && <span className={styles.activeCheck}>✓ Active</span>}
                </div>
                <h4 className={styles.budgetCardTitle}>
                  {tier.id === "3-4k" && "Starter & Clean Ranks"}
                  {tier.id === "5-7k" && "Mid Tier & Stacked Vaults"}
                  {tier.id === "8-10k" && "High Profile & Premium Bundles"}
                </h4>
                <p className={styles.budgetCardDesc}>
                  {tier.id === "3-4k" && "Entry-level ranks, clean histories & budget smurfs."}
                  {tier.id === "5-7k" && "Competitive ranks, stacked inventories & popular skins."}
                  {tier.id === "8-10k" && "Radiant/Conqueror accounts, legacy badges & maxed stats."}
                </p>
                <div className={styles.budgetCardFooter}>
                  <span className={styles.budgetActionText}>
                    {isSelected ? "Filter Applied (Click to Clear)" : "Browse Tier Listings →"}
                  </span>
                </div>
              </button>
            );
          })}
        </div>
      </section>

      <section className={styles.controls}>
        <input
          className={styles.search}
          type="text"
          placeholder="Search by rank or listing title, e.g. 'Immortal' or 'Town Hall 14'"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />

        <div className={styles.filterGroup}>
          <span className={styles.filterLabel}>Game</span>
          <div className={styles.chips}>
            {GAMES.map((g) => (
              <button
                type="button"
                key={g.id}
                className={
                  activeGame === g.id
                    ? `${styles.chip} ${styles.chipActive}`
                    : styles.chip
                }
                onClick={() => handleToggleGame(g.id)}
              >
                {g.label}
              </button>
            ))}
          </div>
        </div>

        <div className={styles.filterGroup}>
          <span className={styles.filterLabel}>Budget</span>
          <div className={styles.chips}>
            {BUDGET_TIERS.map((tier) => (
              <button
                type="button"
                key={tier.id}
                className={
                  activeBudget === tier.id
                    ? `${styles.chip} ${styles.chipActive}`
                    : styles.chip
                }
                onClick={() => handleToggleBudget(tier)}
              >
                {tier.label}
              </button>
            ))}
          </div>
        </div>

        <div className={`${styles.filterGroup} ${styles.sliderFilterGroup}`}>
          <span className={styles.filterLabel}>Price</span>
          <PriceRangeSlider
            min={MIN_PRICE}
            max={MAX_PRICE}
            step={PRICE_STEP}
            value={priceRange}
            onChange={setPriceRange}
            onChangeEnd={handlePriceChangeEnd}
            onReset={handlePriceReset}
          />
        </div>

        <div className={styles.filterGroup}>
          <span className={styles.filterLabel}>Type</span>
          <div className={styles.chips}>
            {LISTING_TYPES.map((type) => (
              <button
                type="button"
                key={type.id}
                className={
                  activeType === type.id
                    ? `${styles.chip} ${styles.chipActive}`
                    : styles.chip
                }
                onClick={() =>
                  setActiveType(activeType === type.id ? null : type.id)
                }
              >
                {type.label}
              </button>
            ))}
          </div>
        </div>
      </section>

      {filtered.length > 0 && (
        <div className={styles.resultsBar}>
          <span className={styles.resultsCount}>
            {filtered.length} {filtered.length === 1 ? "listing" : "listings"}
          </span>
          <label className={styles.sortLabel}>
            Sort by
            <select
              className={styles.sortSelect}
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value)}
            >
              <option value="newest">Newest</option>
              <option value="price_asc">Price: low to high</option>
              <option value="price_desc">Price: high to low</option>
            </select>
          </label>
        </div>
      )}

      {filtered.length === 0 ? (
        <div className={styles.empty}>
          {accounts.length === 0 ? (
            <>
              <p>No accounts listed yet.</p>
              <p className={styles.emptySub}>
                Be the first to list — head to <strong>/sell</strong> to submit your account.
              </p>
            </>
          ) : (
            <>
              <p>No accounts match those filters right now.</p>
              <p className={styles.emptySub}>
                Try widening your budget range, or check back later — new listings
                are added daily.
              </p>
            </>
          )}
        </div>
      ) : (
        <section className={styles.grid}>
          {filtered.map((account) => (
            <AccountCard key={account.id} account={account} />
          ))}
        </section>
      )}
    </div>
  );
}

export default function BuyClient(props) {
  return (
    <Suspense fallback={<div className={styles.page}>Loading marketplace...</div>}>
      <BuyClientContent {...props} />
    </Suspense>
  );
}
