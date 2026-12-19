import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Mic, Search, ChevronRight, MapPin } from 'lucide-react';
import type { Place } from '@accesspulse/shared';
import { searchPlaces } from '../lib/api';
import { useI18n } from '../lib/i18n';
import { StatusCard } from '../components/StatusCard';

/**
 * Screen 2 — Home Ask (Foundation Shell · Owner: Agent C)
 * Live voice streaming & push-to-talk fallback will plug into the mic button.
 */
export function HomeAskPage() {
  const { t } = useI18n();
  const [query, setQuery] = useState('');
  const [places, setPlaces] = useState<Place[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    searchPlaces(query)
      .then((res) => {
        if (active) setPlaces(res.places);
      })
      .catch((err) => {
        if (active) setError(err instanceof Error ? err.message : 'Unable to load places');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [query]);

  return (
    <div className="space-y-6">
      <section className="space-y-4 text-center">
        <div>
          <h1 className="text-3xl font-extrabold tracking-tight">{t('askHeroTitle')}</h1>
          <p className="mt-1 text-base text-[var(--ap-text-muted)]">{t('askHeroSubtitle')}</p>
        </div>

        <button
          type="button"
          aria-label={t('micButtonLabel')}
          onClick={() => undefined}
          className="mx-auto flex h-28 w-28 flex-col items-center justify-center rounded-full border-4 border-[var(--ap-primary)] bg-[var(--ap-primary)] text-[var(--ap-primary-fg)] shadow-lg transition-transform active:scale-95"
        >
          <Mic className="h-10 w-10" aria-hidden="true" />
        </button>
        <p className="text-xs font-medium text-[var(--ap-text-muted)]">{t('micPlaceholderNote')}</p>
      </section>

      <section aria-label="Search destinations" className="relative">
        <label htmlFor="place-search" className="sr-only">
          {t('searchPlaceholder')}
        </label>
        <Search
          className="pointer-events-none absolute left-4 top-1/2 h-5 w-5 -translate-y-1/2 text-[var(--ap-text-muted)]"
          aria-hidden="true"
        />
        <input
          id="place-search"
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={t('searchPlaceholder')}
          className="min-h-[56px] w-full rounded-2xl border-2 border-[var(--ap-border-strong)] bg-[var(--ap-surface)] pl-12 pr-4 text-base text-[var(--ap-text)] placeholder:text-[var(--ap-text-muted)]"
        />
      </section>

      <section aria-labelledby="recent-heading" className="space-y-3">
        <h2 id="recent-heading" className="text-lg font-bold">
          {t('recentPlaces')}
        </h2>

        {loading && (
          <p role="status" className="py-4 text-base text-[var(--ap-text-muted)]">
            Loading places…
          </p>
        )}

        {error && <StatusCard title="Could not reach API" description={error} />}

        {!loading && !error && places.length === 0 && (
          <StatusCard
            title="No matching places yet"
            description="Try another search term or film a short route video from the Capture tab."
          />
        )}

        <ul className="space-y-2.5">
          {places.map((place) => (
            <li key={place.placeId}>
              <Link
                to={`/places/${place.placeId}`}
                className="flex min-h-[72px] items-center gap-3 rounded-2xl border-2 border-[var(--ap-border)] bg-[var(--ap-surface)] p-4 hover:border-[var(--ap-primary)] transition-colors"
              >
                <MapPin className="h-6 w-6 shrink-0 text-[var(--ap-primary)]" aria-hidden="true" />
                <div className="min-w-0 flex-1">
                  <p className="text-base font-bold leading-snug text-[var(--ap-text)]">{place.name}</p>
                  <p className="truncate text-sm text-[var(--ap-text-muted)]">{place.formattedAddress}</p>
                </div>
                <ChevronRight className="h-5 w-5 shrink-0 text-[var(--ap-text-muted)]" aria-hidden="true" />
              </Link>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
