# AccessPulse API & Data Contracts (`v2` — Frozen)

> **Frozen Contract**: Only the Integrator modifies this file or `packages/shared/`. All parallel agents build against these exact routes, schemas, and tool definitions.

## 1. Firestore Schema (`STORAGE_MODE=gcp`) & Local Mirror (`STORAGE_MODE=local`)

| Collection / Path | Purpose | Key Fields |
|---|---|---|
| `places/{placeId}` | Public building snapshot | `placeId`, `name`, `formattedAddress`, `location: { lat, lng }`, `googleAccessibilityOptions: { wheelchairAccessibleEntrance?, wheelchairAccessibleParking?, wheelchairAccessibleRestroom?, wheelchairAccessibleSeating? }`, `updatedAt` |
| `places/{placeId}/entrances/{entranceId}` | Specific door / gate | `entranceId`, `placeId`, `label`, `arrivalMode` (`auto \| cab \| bus \| metro \| foot`), `location?`, `dropOffPoint?`, `dropOffLandmark?`, `driverNote?` (`{ en?, hi?, mr? }`), `entranceVerified?`, `latestAuditId?`, `latestConfirmedAt?` |
| `pulses/{pulseId}` | Dynamic Access Pulse check-in (6h TTL) | `pulseId`, `placeId`, `entranceId`, `status` (`clear \| blocked_temporarily \| hazard_new \| lift_out`), `note?`, `reporterUid?`, `reporterRole` (`community \| contributor \| institution`), `createdAt`, `expiresAt` |
| `remediations/{remediationId}` | Institutional remediation lifecycle | `remediationId`, `placeId`, `entranceId`, `findingId`, `beforeAuditId`, `beforeFramePath?`, `beforeFrameUrl?`, `status` (`open \| in_progress \| verification_submitted \| verified_fixed`), `institutionNote?`, `afterAuditId?`, `afterFramePath?`, `afterFrameUrl?`, `updatedByUid?`, `verifiedByUid?`, `createdAt`, `updatedAt` |
| `audits/{auditId}` | One recorded route audit | `auditId`, `placeId`, `entranceId`, `contributorUid`, `recordedAt`, `videoPath?`, `modelId`, `status` (`analyzing \| draft \| confirmed \| failed`), `progressStage?`, `errorMessage?`, `routeSummary`, `segments[]`, `positives[]`, `unclear[]`, `voiceNoteTranscript?`, `createdAt` |
| `audits/{auditId}/findings/{findingId}` | Timestamped barrier | `findingId`, `auditId`, `type` (15-value enum), `severity` (`1..5`), `start` (`MM:SS`), `end` (`MM:SS`), `startSeconds`, `framePath?`, `description`, `estimate?`, `confidence` (`low \| medium \| high`), `alternativesSeen`, `guidelineClause`, `contributorVerdict` (`pending \| confirmed \| rejected \| edited`) |
| `profiles/{uid}` | User mobility thresholds | `uid`, `preset`, `thresholds`, `language` (`en \| hi \| mr`), `speechRate`, `handsFree`, `updatedAt` |
| `users/{uid}` | Contributor accounts | `uid`, `email`, `displayName`, `passwordHash`, `salt`, `createdAt` |

### Media Storage Paths (GCS / Local Disk)
- `videos/{auditId}/route.mp4` (or `.webm`) — optionally discarded when `DISCARD_RAW_VIDEO=true`
- `frames/{auditId}/{findingId}.jpg` (or `.svg` for seeded fixtures) — served at `/media/frames/...`
- `tts-cache/{sha256}.wav` — cached spoken summaries

## 2. Gemini Structured Output Schema (`GeminiAnalysisOutputSchema`)

Matches the blueprint verbatim (validated with Zod in `@accesspulse/shared`):

```json
{
  "route_summary": "string",
  "segments": [
    { "label": "drop-off | path | approach | entrance | inside", "start": "MM:SS", "end": "MM:SS" }
  ],
  "findings": [
    {
      "type": "steps | kerb | steep_ramp | ramp_obstructed | no_handrail | surface_broken | open_drain | gap_or_grating | narrow_passage | door_heavy_or_narrow | no_tactile | poor_lighting | vehicle_obstruction | crowd | other",
      "severity": 1,
      "start": "MM:SS",
      "end": "MM:SS",
      "description": "string",
      "estimate": {
        "quantity": "step_count | step_height_cm | ramp_slope | width_cm",
        "value": 0,
        "basis": "string (for ramp_slope: ALWAYS 1:x denominator, e.g. 12 = 1:12 gentle, 6 = 1:6 steep — never percentage)"
      },
      "confidence": "low | medium | high",
      "alternatives_seen": "string"
    }
  ],
  "positives": [
    { "type": "ramp | handrail | tactile | lift | level_entry | seating", "start": "MM:SS", "description": "string" }
  ],
  "unclear": ["what the video did not show"]
}
```

## 3. REST Endpoints

| Method & Route | Request | Response | Phase 0 Status |
|---|---|---|---|
| `GET /api/health` | — | `{ status: "ok", storageMode, models, configured: { geminiKey, mapsKey } }` | Implemented |
| `POST /api/auth/register` | `{ email, password, displayName }` | `201 { user, token, expiresAt }` | Implemented |
| `POST /api/auth/login` | `{ email, password }` | `{ user, token, expiresAt }` | Implemented |
| `GET /api/auth/me` | `Authorization: Bearer <token>` | `{ user }` | Implemented |
| `GET /api/places/search?q=&lat=&lng=` | Optional `q`, `lat`, `lng` | `{ places: Place[] }` | Implemented (local seeded; Agent B adds Places API New) |
| `GET /api/places/:placeId/summary?profile=` | `profile`: preset ID or URL-encoded JSON `MobilityProfile` | `PlaceSummaryResponse` (entrances sorted best-first, `googleMapsBaseline`, `overallVerdict`) | Implemented |
| `GET /api/entrances/:entranceId?profile=` | Optional `profile` | `{ entrance, audit, videoUrl, findings, positives, unclear, verdict }` | Implemented |
| `GET /api/findings/:findingId?profile=` | Optional `profile` | `{ finding, frameUrl, videoUrl, impactOnProfile, guidelineClause }` | Implemented |
| `POST /api/audits` | `Authorization: Bearer <token>` + `multipart/form-data`: `video` (valid video <=90s), `voiceNote?`, `placeId`, `placeName`, `entranceLabel`, `arrivalMode` | `202 { auditId, entranceId, status: "analyzing" }` | Implemented |
| `GET /api/audits/:id` | — | `{ audit, findings, progressStage }` | Implemented |
| `POST /api/findings/:id/review` | `Authorization: Bearer <token>` (owner + `draft` audit only): `{ verdict: "confirmed" \| "rejected" \| "edited", description?, severity?, measuredValue? }` | `{ finding }` | Implemented |
| `POST /api/audits/:id/publish` | `Authorization: Bearer <token>` (owner + `draft` audit + 0 pending findings + valid route evidence) | `{ audit, entrance }` | Implemented |
| `POST /api/live-token` | `{ language, profile, placeId? }` | `{ token, model, expiresAt, systemInstruction, tools }` | Implemented |
| `POST /api/speak` | `{ text, language, speechRate? }` | `audio/wav` binary stream (cached) | Implemented |
| `POST /api/ask-fallback` | `multipart` audio or `{ queryText, language, profile, placeId? }` | `{ transcript, answerText, audioBase64, citedPlaceId?, citedEntranceId?, citedFindingId? }` | Implemented |
| `GET /api/audits/:id/report` | — | `InstitutionReport` (summary, findings, Harmonised Guidelines 2021 clauses, P0/P1/P2 fix-list, Sugamya Bharat handoff payload, optional `remediations[]`) | Implemented |
| `PATCH /api/places/:placeId/entrances/:entranceId` | `Authorization: Bearer <token>` + `EntranceUpdateRequestSchema` | `{ entrance }` | Planned (Sprint 2) |
| `GET /api/places/:placeId/pulses` | — | `{ pulses: AccessPulseCheckIn[], summaries: Record<string, LivePulseSummary> }` | Planned (Sprint 2) |
| `POST /api/places/:placeId/entrances/:entranceId/pulses` | `CreatePulseRequestSchema` | `201 { pulse, livePulse }` | Planned (Sprint 2) |
| `GET /api/audits/:auditId/remediations` | — | `{ remediations: RemediationCase[] }` | Planned (Sprint 3) |
| `POST /api/remediations` | `Authorization: Bearer <token>` + `CreateRemediationRequestSchema` | `201 { remediation }` | Planned (Sprint 3) |
| `PATCH /api/remediations/:remediationId` | `Authorization: Bearer <token>` + `UpdateRemediationRequestSchema` | `{ remediation }` | Planned (Sprint 3) |
| `GET /api/profiles/:uid` | — | `{ profile }` | Implemented |
| `PUT /api/profiles/:uid` | `MobilityProfile` | `{ profile }` | Implemented |

## 4. Gemini Live Function Tools (Browser-Executed)

The browser connects directly to Gemini Live using the short-lived ephemeral token from `POST /api/live-token` and routes function calls back to the REST API:

1. `find_place({ query: string })` → `GET /api/places/search?q=...`
2. `get_place_summary({ placeId: string })` → `GET /api/places/:placeId/summary?profile=...`
3. `get_entrance_details({ entranceId: string })` → `GET /api/entrances/:entranceId?profile=...`
4. `get_finding({ findingId: string })` → `GET /api/findings/:findingId?profile=...`

### Voice Guardrails
- Reply in the user's chosen language (`en`, `hi`, or `mr`).
- Keep initial answer **under 25 words**, then offer *"Want the details?"* (localized).
- **Never invent accessibility facts** outside tool results. If no audit exists, state that honestly and suggest a contributor capture one.
- Recognise `"stop"` / `"repeat"` (HI: `"रुको"` / `"दोहराओ"`, MR: `"थांबा"` / `"पुन्हा सांगा"`).
- Enable `contextWindowCompression`, `sessionResumption`, and `GoAway` handling; fall back cleanly to `POST /api/ask-fallback` if WebSocket drops.
