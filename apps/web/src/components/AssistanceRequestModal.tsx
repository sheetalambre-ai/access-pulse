import { useEffect, useId, useMemo, useRef, useState, type FormEvent } from 'react';
import { createPortal } from 'react-dom';
import { Link } from 'react-router-dom';
import {
  CheckCircle2,
  ClipboardCheck,
  Copy,
  HandHelping,
  Loader2,
  ShieldCheck,
  Video,
  X,
} from 'lucide-react';
import {
  ACCESSIBILITY_ATTRIBUTE_KEYS,
  PROFILE_PRESETS,
  type AccessibilityAttributeKey,
  type AssistanceRequest,
  type DiscoveryCategory,
  type GeoPoint,
  type LanguageCode,
  type ProfilePresetId,
} from '@accesspulse/shared';
import { createAssistanceRequest } from '../lib/api';
import { useAnnouncer } from '../lib/live-region';
import { playSuccessCue } from '../lib/sound-cues';

const ATTR_LABELS: Record<AccessibilityAttributeKey, string> = {
  step_free_entrance: 'Step-free entrance',
  accessible_parking: 'Accessible parking',
  accessible_restroom: 'Accessible restroom',
  accessible_seating: 'Accessible seating',
  lift_elevator: 'Lift / elevator',
  wide_doorway: 'Wide doorway',
  handrails: 'Handrails',
  tactile_paving: 'Tactile paving',
  good_lighting: 'Good lighting',
  ramp_access: 'Ramp access',
};

export interface AssistanceRequestModalProps {
  open: boolean;
  onClose: () => void;
  place: {
    placeId: string;
    name: string;
    formattedAddress: string;
    location: GeoPoint;
  };
  profilePreset: ProfilePresetId;
  category?: DiscoveryCategory;
  language: LanguageCode;
  initialMissingAttributes?: AccessibilityAttributeKey[];
  onCreated?: (request: AssistanceRequest) => void;
}

function buildLocalEnquiryDraft(
  placeName: string,
  profilePreset: ProfilePresetId,
  missing: AccessibilityAttributeKey[],
  customNote: string,
): string {
  const profileLabel = PROFILE_PRESETS[profilePreset].label;
  const lines = missing.map((k) => `- ${ATTR_LABELS[k]}`).join('\n');
  return [
    `Hello ${placeName} team,`,
    `I am planning a visit requiring ${profileLabel} accessibility. Before travelling, could you please confirm:`,
    lines || '- Step-free entrance and drop-off route',
    customNote.trim() ? `Note: ${customNote.trim()}` : '',
    'Thank you. (Draft prepared by AccessPulse — no email or call has been sent automatically.)',
  ]
    .filter(Boolean)
    .join('\n');
}

export function AssistanceRequestModal({
  open,
  onClose,
  place,
  profilePreset,
  category,
  language,
  initialMissingAttributes,
  onCreated,
}: AssistanceRequestModalProps) {
  const { announce } = useAnnouncer();
  const titleId = useId();
  const closeBtnRef = useRef<HTMLButtonElement>(null);

  const [selectedAttrs, setSelectedAttrs] = useState<AccessibilityAttributeKey[]>(
    initialMissingAttributes?.length ? initialMissingAttributes : ['step_free_entrance'],
  );
  const [customNote, setCustomNote] = useState('');
  const [shareWithCommunity, setShareWithCommunity] = useState(true);
  const [consentGiven, setConsentGiven] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [created, setCreated] = useState<AssistanceRequest | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!open) return;
    setSelectedAttrs(
      initialMissingAttributes && initialMissingAttributes.length > 0
        ? Array.from(new Set(initialMissingAttributes))
        : ['step_free_entrance', 'ramp_access'],
    );
    setCustomNote('');
    setShareWithCommunity(true);
    setConsentGiven(false);
    setError(null);
    setCreated(null);
    setCopied(false);
    const t = window.setTimeout(() => closeBtnRef.current?.focus(), 0);
    return () => window.clearTimeout(t);
  }, [open, place.placeId, initialMissingAttributes]);

  const draftText = useMemo(
    () =>
      created?.facilityEnquiryDraft ??
      buildLocalEnquiryDraft(place.name, profilePreset, selectedAttrs, customNote),
    [created?.facilityEnquiryDraft, customNote, place.name, profilePreset, selectedAttrs],
  );

  if (!open || typeof document === 'undefined') return null;

  const toggleAttr = (key: AccessibilityAttributeKey) => {
    setSelectedAttrs((prev) =>
      prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key],
    );
  };

  const handleCopyDraft = async () => {
    try {
      await navigator.clipboard.writeText(draftText);
      setCopied(true);
      announce('Facility enquiry draft copied. No external message was sent.');
      window.setTimeout(() => setCopied(false), 2500);
    } catch {
      announce('Could not copy automatically. Select and copy the draft text.', 'assertive');
    }
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (selectedAttrs.length === 0) {
      setError('Select at least one missing accessibility detail to verify.');
      return;
    }
    if (!consentGiven) {
      setError('Please confirm consent to save this verification request.');
      return;
    }

    setSubmitting(true);
    setError(null);
    try {
      const res = await createAssistanceRequest({
        placeId: place.placeId,
        placeName: place.name,
        placeAddress: place.formattedAddress,
        placeLocation: place.location,
        profilePreset,
        ...(category ? { category } : {}),
        missingAttributes: selectedAttrs,
        ...(customNote.trim() ? { customNote: customNote.trim() } : {}),
        shareWithCommunity,
        consentGiven: true,
        language,
      });
      setCreated(res.request);
      onCreated?.(res.request);
      playSuccessCue();
      announce(`Verification request ${res.request.requestId} created.`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Could not save verification request.';
      setError(msg);
      announce(msg, 'assertive');
    } finally {
      setSubmitting(false);
    }
  };

  const captureUrl = `/capture?placeId=${encodeURIComponent(place.placeId)}&placeName=${encodeURIComponent(place.name)}&address=${encodeURIComponent(place.formattedAddress)}`;

  return createPortal(
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/60 p-3 backdrop-blur-sm sm:items-center sm:p-6"
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
      data-testid="assistance-request-modal"
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          e.preventDefault();
          onClose();
        }
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="max-h-[92dvh] w-full max-w-xl overflow-y-auto rounded-[var(--ap-radius-lg)] border border-[var(--ap-border-strong)] bg-[var(--ap-surface)] p-5 text-[var(--ap-text)] shadow-2xl sm:p-6">
        <div className="mb-4 flex items-start justify-between gap-3">
          <div className="space-y-1">
            <p className="inline-flex items-center gap-1.5 text-xs font-extrabold uppercase tracking-wider text-[var(--ap-primary)]">
              <HandHelping className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>Request Accessibility Assistance</span>
            </p>
            <h2 id={titleId} className="text-xl font-extrabold leading-snug">
              Verify {place.name}
            </h2>
            <p className="text-xs text-[var(--ap-text-secondary)]">{place.formattedAddress}</p>
          </div>
          <button
            ref={closeBtnRef}
            type="button"
            onClick={onClose}
            aria-label="Close request assistance dialog"
            className="inline-flex h-12 w-12 shrink-0 items-center justify-center rounded-full border border-[var(--ap-border-strong)] bg-[var(--ap-surface)] hover:border-[var(--ap-primary)]"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>

        {created ? (
          <div data-testid="assistance-request-confirmed" className="space-y-4">
            <div className="rounded-2xl border border-[var(--ap-usable-border)] bg-[var(--ap-usable-bg)] p-4 text-[var(--ap-usable-text)]">
              <div className="flex items-start gap-2.5">
                <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0" aria-hidden="true" />
                <div className="space-y-1 text-sm">
                  <p className="font-extrabold">Request saved — Status: Requested</p>
                  <p className="text-xs">
                    ID: <span className="font-mono font-bold">{created.requestId}</span> · Expires{' '}
                    {new Date(created.expiresAt).toLocaleDateString('en-IN', {
                      day: 'numeric',
                      month: 'short',
                      year: 'numeric',
                    })}
                  </p>
                  <p className="text-xs">
                    Lifecycle: Requested → Assigned → Evidence Submitted → Reviewed → Resolved
                  </p>
                </div>
              </div>
            </div>

            <div className="space-y-2 rounded-2xl border border-[var(--ap-border)] bg-[var(--ap-surface-muted)]/60 p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs font-extrabold uppercase tracking-wider text-[var(--ap-text)]">
                  Prepared Facility Enquiry (Draft Only)
                </p>
                <button
                  type="button"
                  onClick={() => void handleCopyDraft()}
                  className="inline-flex min-h-[48px] items-center gap-1.5 rounded-full border border-[var(--ap-border-strong)] bg-[var(--ap-surface)] px-3.5 text-xs font-bold text-[var(--ap-primary)] hover:border-[var(--ap-primary)]"
                >
                  {copied ? (
                    <ClipboardCheck className="h-4 w-4 shrink-0" aria-hidden="true" />
                  ) : (
                    <Copy className="h-4 w-4 shrink-0" aria-hidden="true" />
                  )}
                  <span>{copied ? 'Copied' : 'Copy draft'}</span>
                </button>
              </div>
              <pre className="whitespace-pre-wrap rounded-xl border border-[var(--ap-border)] bg-[var(--ap-surface)] p-3 font-sans text-xs leading-relaxed text-[var(--ap-text)]">
                {draftText}
              </pre>
              <p className="text-[11px] text-[var(--ap-text-muted)]">
                No email, SMS, or phone call has been sent automatically. Copy and send this enquiry yourself if you wish to confirm directly.
              </p>
            </div>

            <div className="flex flex-wrap gap-2.5">
              <Link
                to={captureUrl}
                onClick={onClose}
                className="inline-flex min-h-[48px] flex-1 items-center justify-center gap-2 rounded-full border border-[var(--ap-border-strong)] bg-[var(--ap-surface)] px-4 text-xs font-bold text-[var(--ap-text)] hover:border-[var(--ap-primary)]"
              >
                <Video className="h-4 w-4 text-[var(--ap-primary)]" aria-hidden="true" />
                <span>Film audit now</span>
              </Link>
              <button
                type="button"
                onClick={onClose}
                className="inline-flex min-h-[48px] flex-1 items-center justify-center rounded-full bg-[var(--ap-primary)] px-5 text-sm font-bold text-[var(--ap-primary-fg)] hover:bg-[var(--ap-primary-hover)]"
              >
                Done
              </button>
            </div>
          </div>
        ) : (
          <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
            <fieldset className="space-y-2">
              <legend className="text-xs font-extrabold uppercase tracking-wider text-[var(--ap-text-muted)]">
                Which accessibility information is missing?
              </legend>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                {ACCESSIBILITY_ATTRIBUTE_KEYS.map((key) => {
                  const checked = selectedAttrs.includes(key);
                  return (
                    <label
                      key={key}
                      className={`flex min-h-[48px] cursor-pointer items-center gap-2.5 rounded-xl border px-3 text-xs font-semibold transition-colors ${
                        checked
                          ? 'border-[var(--ap-primary)] bg-[var(--ap-primary-soft)] text-[var(--ap-primary)]'
                          : 'border-[var(--ap-border)] bg-[var(--ap-surface)] text-[var(--ap-text)] hover:border-[var(--ap-border-strong)]'
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleAttr(key)}
                        className="h-4 w-4 shrink-0 accent-[var(--ap-primary)]"
                      />
                      <span>{ATTR_LABELS[key]}</span>
                    </label>
                  );
                })}
              </div>
            </fieldset>

            <div className="space-y-1">
              <label htmlFor="ar-custom-note" className="block text-xs font-bold text-[var(--ap-text)]">
                Optional detail (e.g., side gate, OPD hours, parking entrance)
              </label>
              <textarea
                id="ar-custom-note"
                rows={2}
                value={customNote}
                onChange={(e) => setCustomNote(e.target.value)}
                placeholder="Tell contributors what would help you confirm safely…"
                className="w-full rounded-xl border border-[var(--ap-border-strong)] bg-[var(--ap-surface)] p-3 text-sm text-[var(--ap-text)] placeholder:text-[var(--ap-text-muted)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ap-focus)]"
              />
            </div>

            <div className="space-y-2 rounded-2xl border border-[var(--ap-border)] bg-[var(--ap-surface-muted)]/60 p-3.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-[11px] font-extrabold uppercase tracking-wider text-[var(--ap-text-muted)]">
                  Prepared Facility Enquiry (Not Sent Automatically)
                </p>
                <button
                  type="button"
                  onClick={() => void handleCopyDraft()}
                  className="inline-flex min-h-[48px] items-center gap-1.5 rounded-full border border-[var(--ap-border-strong)] bg-[var(--ap-surface)] px-3 text-xs font-bold text-[var(--ap-primary)]"
                >
                  {copied ? <ClipboardCheck className="h-3.5 w-3.5" aria-hidden="true" /> : <Copy className="h-3.5 w-3.5" aria-hidden="true" />}
                  <span>{copied ? 'Copied' : 'Copy'}</span>
                </button>
              </div>
              <pre className="whitespace-pre-wrap text-xs leading-relaxed text-[var(--ap-text-secondary)]">
                {draftText}
              </pre>
            </div>

            <div className="space-y-2">
              <label className="flex min-h-[48px] cursor-pointer items-center gap-3 rounded-xl border border-[var(--ap-border)] bg-[var(--ap-surface)] px-3.5 py-2 text-xs font-semibold">
                <input
                  type="checkbox"
                  checked={shareWithCommunity}
                  onChange={(e) => setShareWithCommunity(e.target.checked)}
                  className="h-4 w-4 shrink-0 accent-[var(--ap-primary)]"
                />
                <span>Share this request with local AccessPulse contributors to film an entrance audit</span>
              </label>

              <label className="flex min-h-[48px] cursor-pointer items-start gap-3 rounded-xl border border-[var(--ap-primary)]/40 bg-[var(--ap-primary-soft)]/40 px-3.5 py-2.5 text-xs font-semibold">
                <input
                  type="checkbox"
                  data-testid="assistance-consent-checkbox"
                  checked={consentGiven}
                  onChange={(e) => setConsentGiven(e.target.checked)}
                  className="mt-0.5 h-4 w-4 shrink-0 accent-[var(--ap-primary)]"
                />
                <span>
                  <ShieldCheck className="mr-1 inline h-3.5 w-3.5 text-[var(--ap-primary)]" aria-hidden="true" />
                  I consent to saving this accessibility verification request (expires in 30 days) and understand AccessPulse does not send emails or calls automatically.
                </span>
              </label>
            </div>

            {error && (
              <p role="alert" className="text-xs font-bold text-[var(--ap-not-usable-text)]">
                {error}
              </p>
            )}

            <div className="flex flex-wrap justify-end gap-2.5 pt-2">
              <button
                type="button"
                onClick={onClose}
                className="inline-flex min-h-[48px] items-center justify-center rounded-full border border-[var(--ap-border-strong)] bg-[var(--ap-surface)] px-5 text-sm font-bold text-[var(--ap-text)]"
              >
                Cancel
              </button>
              <button
                type="submit"
                data-testid="assistance-submit-btn"
                disabled={submitting}
                className="inline-flex min-h-[48px] items-center justify-center gap-2 rounded-full bg-[var(--ap-primary)] px-6 text-sm font-bold text-[var(--ap-primary-fg)] hover:bg-[var(--ap-primary-hover)] disabled:opacity-60"
              >
                {submitting && <Loader2 className="h-4 w-4 motion-safe:animate-spin" aria-hidden="true" />}
                <span>Submit request</span>
              </button>
            </div>
          </form>
        )}
      </div>
    </div>,
    document.body,
  );
}
