import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { FileText, PlayCircle, Volume2, ArrowLeft } from 'lucide-react';
import {
  PROFILE_PRESET_LIST,
  PROFILE_PRESETS,
  type PlaceSummaryResponse,
} from '@accesspulse/shared';
import { getPlaceSummary } from '../lib/api';
import { useProfile } from '../lib/profile-context';
import { useI18n } from '../lib/i18n';
import { useAnnouncer } from '../lib/live-region';
import { triggerVerdictHaptic } from '../lib/haptics';
import { VerdictBanner } from '../components/VerdictBanner';
import { BigButton } from '../components/BigButton';
import { CaptionedBanner } from '../components/CaptionedBanner';
import { StatusCard } from '../components/StatusCard';

/**
 * Screen 3 — Place Detail (Foundation Shell · Owner: Agent C)
 * Loads live seeded verdicts and updates instantly when switching mobility presets.
 */
export function PlaceDetailPage() {
  const { placeId = '' } = useParams();
  const { profile, switchPreset } = useProfile();
  const { t } = useI18n();
  const { announce } = useAnnouncer();

  const [data, setData] = useState<PlaceSummaryResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [caption, setCaption] = useState('');

  useEffect(() => {
    if (!placeId) return;
    let active = true;
    setLoading(true);
    setError(null);
    getPlaceSummary(placeId, profile)
      .then((res) => {
        if (!active) return;
        setData(res);
        triggerVerdictHaptic(res.overallVerdict.status);
        announce(
          `${res.place.name}: ${res.overallVerdict.status.replace('_', ' ')} for ${PROFILE_PRESETS[profile.preset].label}. ${res.overallVerdict.oneLineReason}`,
        );
      })
      .catch((err) => {
        if (active) setError(err instanceof Error ? err.message : 'Unable to load place');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [placeId, profile, announce]);

  if (loading && !data) {
    return (
      <p role="status" className="py-8 text-base text-[var(--ap-text-muted)]">
        Loading entrance verdicts…
      </p>
    );
  }

  if (error || !data) {
    return <StatusCard title="Place unavailable" description={error ?? 'No data found.'} />;
  }

  const mapsWheelchair = data.googleMapsBaseline.wheelchairAccessibleEntrance;

  return (
    <div className="space-y-5">
      <Link
        to="/"
        className="inline-flex min-h-[48px] items-center gap-1.5 text-sm font-bold text-[var(--ap-primary)]"
      >
        <ArrowLeft className="h-4 w-4" aria-hidden="true" />
        <span>Back to places</span>
      </Link>

      <header>
        <h1 className="text-2xl font-extrabold leading-tight">{data.place.name}</h1>
        <p className="mt-1 text-sm text-[var(--ap-text-muted)]">{data.place.formattedAddress}</p>
        <p className="mt-2 inline-block rounded-lg bg-[var(--ap-surface-muted)] px-2.5 py-1 text-xs font-semibold">
          {t('googleMapsSays')}:{' '}
          {mapsWheelchair === true
            ? 'Wheelchair-accessible entrance'
            : mapsWheelchair === false
              ? 'No wheelchair entrance listed'
              : 'No data'}
        </p>
      </header>

      <VerdictBanner
        verdict={data.overallVerdict}
        title={`Best entrance for ${PROFILE_PRESETS[profile.preset].label}`}
      />

      {/* Quick profile switcher to test deterministic per-profile verdicts */}
      <section aria-label="Switch mobility profile" className="space-y-2">
        <p className="text-xs font-bold uppercase tracking-wide text-[var(--ap-text-muted)]">
          Try another profile
        </p>
        <div className="flex gap-2 overflow-x-auto pb-1">
          {PROFILE_PRESET_LIST.map((preset) => {
            const active = profile.preset === preset.id;
            return (
              <button
                key={preset.id}
                type="button"
                aria-pressed={active}
                onClick={() => switchPreset(preset.id)}
                className={`min-h-[48px] shrink-0 rounded-full border-2 px-4 text-sm font-bold ${
                  active
                    ? 'border-[var(--ap-primary)] bg-[var(--ap-primary)] text-[var(--ap-primary-fg)]'
                    : 'border-[var(--ap-border-strong)] bg-[var(--ap-surface)] text-[var(--ap-text)]'
                }`}
              >
                {preset.shortLabel}
              </button>
            );
          })}
        </div>
      </section>

      <BigButton
        variant="secondary"
        fullWidth
        icon={<Volume2 className="h-5 w-5" />}
        onClick={() =>
          setCaption(
            `${data.place.name}: ${data.overallVerdict.oneLineReason} (TTS audio plugs in via Agent B).`,
          )
        }
      >
        {t('hearDetails')}
      </BigButton>

      <CaptionedBanner text={caption} />

      <section aria-labelledby="entrances-heading" className="space-y-3">
        <h2 id="entrances-heading" className="text-xl font-extrabold">
          Entrances (best first)
        </h2>

        {data.entrances.map((card) => (
          <div key={card.entrance.entranceId} className="space-y-2">
            <VerdictBanner verdict={card.verdict} title={card.entrance.label} compact />
            <div className="grid grid-cols-2 gap-2">
              <Link
                to={`/evidence/${card.entrance.entranceId}`}
                className="inline-flex min-h-[48px] items-center justify-center gap-2 rounded-xl border-2 border-[var(--ap-border-strong)] bg-[var(--ap-surface)] px-3 text-sm font-bold text-[var(--ap-text)]"
              >
                <PlayCircle className="h-4 w-4" aria-hidden="true" />
                <span>{t('showRouteVideo')}</span>
              </Link>
              {card.auditId && (
                <Link
                  to={`/report/${card.auditId}`}
                  className="inline-flex min-h-[48px] items-center justify-center gap-2 rounded-xl border-2 border-[var(--ap-border-strong)] bg-[var(--ap-surface)] px-3 text-sm font-bold text-[var(--ap-text)]"
                >
                  <FileText className="h-4 w-4" aria-hidden="true" />
                  <span>{t('viewReport')}</span>
                </Link>
              )}
            </div>
          </div>
        ))}
      </section>
    </div>
  );
}
