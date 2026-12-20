import {
  PROFILE_PRESETS,
  type AccessPulseCheckIn,
  type AskCompanionAction,
  type AskCompanionPayload,
  type AskDataCoverage,
  type AskDriverBrief,
  type AskFacilityQuestion,
  type AskIntent,
  type EntranceSummaryCard,
  type GeoPoint,
  type GooglePlaceSupplement,
  type LanguageCode,
  type LatestAvailableInformation,
  type Place,
  type PossibleAccessPoint,
  type ProfilePresetId,
  type VerdictResult,
} from '@accesspulse/shared';

function buildDirectionsUrl(point: GeoPoint): string {
  return `https://www.google.com/maps/dir/?api=1&destination=${point.lat},${point.lng}`;
}

export function detectAskIntent(queryText: string): AskIntent {
  const q = queryText.toLowerCase();
  if (
    /\b(what\s+(?:should\s+(?:i|we)|to)\s+ask|questions?\s+to\s+ask|call\s+(?:ahead|them|the)|confirm\s+before)\b|काय\s+विचारावे|क्या\s+पूछूँ|क्या\s+पूछूं/.test(
      q,
    )
  ) {
    return 'facility_questions';
  }
  if (
    /\b(right\s+now|currently|today|at\s+the\s+moment|live\s+status|pulse|temporarily\s+blocked|lift\s+working|open\s+now)\b|अभी|आत्ता|सध्या|तात्पुरता/.test(
      q,
    )
  ) {
    return 'live_status';
  }
  if (
    /\b(drop[\s-]?off|directions?|how\s+(?:do\s+i|to)\s+get|driver|auto|cab|taxi|uber|ola|park(?:ing)?\s+near)\b|ड्रॉप|ड्रायव्हर|ड्राइवर|रिक्षा|ऑटो|दिशा/.test(
      q,
    )
  ) {
    return 'directions_dropoff';
  }
  if (
    /\b(which\s+(?:gate|entrance|door)|best\s+(?:gate|entrance|door)|alternative\s+(?:gate|entrance)|enter\s+through)\b|कोणते\s+गेट|कौन\s*सा\s+गेट/.test(
      q,
    )
  ) {
    return 'entrance_selection';
  }
  if (
    /\b(want\s+to\s+visit|planning\s+to\s+(?:visit|go)|need\s+to\s+go|going\s+to|taking\s+my|travel(?:l)?ing\s+to|how\s+can\s+i\s+visit|visiting)\b|जायचे\s+आहे|जाना\s+है|जाना\s+चाहता|जाना\s+चाहती|भेट\s+द्यायची/.test(
      q,
    )
  ) {
    return 'travel_planning';
  }
  return 'accessibility_check';
}

export function detectInlineProfilePreset(queryText: string): ProfilePresetId | null {
  const q = queryText.toLowerCase();
  if (/\b(power\s*(?:wheel)?chair|motor(?:iz|is)ed\s*chair|electric\s*wheelchair)\b|पॉवर\s*चेअर|पावर\s*चेयर/.test(q)) {
    return 'power_wheelchair';
  }
  if (/\b(wheelchair|wheel[\s-]?chair)\b|व्हीलचेयर|व्हीलचेअर/.test(q)) {
    return 'manual_wheelchair';
  }
  if (/\b(walker|rollator|zimmer\s*frame|walking\s*frame)\b|वॉकर/.test(q)) {
    return 'walker_crutches';
  }
  if (/\b(blind|white\s*cane|visually\s*impaired|guide\s*dog)\b|ब्लाइंड|अंध|काठी|छड़ी/.test(q)) {
    return 'blind_cane';
  }
  if (/\b(low\s*vision|poor\s*vision|partial\s*sight)\b|कम\s*दृष्टि|कमी\s*दृष्टी/.test(q)) {
    return 'low_vision';
  }
  if (/\b(elderly|senior\s*citizen|older\s*adult|limited\s*walking|slow\s*walker)\b|वरिष्ठ|ज्येष्ठ/.test(q)) {
    return 'elderly_fatigue';
  }
  return null;
}

/**
 * Extracts the core destination name from natural conversational travel queries
 * (e.g. "I want to visit Magarpatta Dawakhana in a wheelchair" -> "Magarpatta Dawakhana").
 */
export function extractDestinationQuery(rawQuery: string): string {
  let cleaned = rawQuery.trim();
  if (!cleaned) return '';

  // Remove trailing punctuation and question marks
  cleaned = cleaned.replace(/[?!।.]+$/g, '').trim();

  // Strip common conversational English lead-ins
  const leadingPatterns = [
    /^(?:hi|hello|hey|please)[,\s]+/i,
    /^(?:i\s+(?:want|need|would\s+like|'d\s+like)\s+to\s+(?:visit|go\s+to|reach|enter|check))\s+/i,
    /^(?:we\s+(?:want|need|are\s+planning)\s+to\s+(?:visit|go\s+to|reach))\s+/i,
    /^(?:i\s*(?:am|'m)\s+(?:planning\s+to\s+)?(?:visit|go(?:ing)?\s+to|heading\s+to|travelling\s+to|traveling\s+to))\s+/i,
    /^(?:can|could|may)\s+(?:i|we)\s+(?:enter|visit|go\s+to|reach|use|get\s+into|access)\s+/i,
    /^(?:how\s+(?:do\s+i|can\s+i|to)\s+(?:get\s+to|reach|enter|visit|access))\s+/i,
    /^(?:give\s+me\s+)?(?:directions?|route|info|information|details?|drop[\s-]?off)\s+(?:to|for|at|about)\s+/i,
    /^(?:tell\s+me\s+about|check\s+(?:accessibility\s+(?:of|at|for)|access\s+(?:to|at))|is)\s+/i,
    /^(?:what\s+is\s+the\s+(?:best\s+(?:gate|entrance)|accessibility)\s+(?:at|for|of))\s+/i,
    /^(?:which\s+(?:gate|entrance)\s+(?:is\s+best\s+)?(?:at|for|to))\s+/i,
    /^(?:does)\s+/i,
  ];
  for (const pat of leadingPatterns) {
    cleaned = cleaned.replace(pat, '').trim();
  }

  // Strip mobility / accessibility trailing clauses
  const trailingPatterns = [
    /\s+(?:in|with|using|on)\s+(?:a|an|my|the)?\s*(?:manual\s+|power\s+|electric\s+|motor(?:iz|is)ed\s+)?(?:wheelchair|wheel[\s-]?chair|power\s*chair|walker|rollator|cane|white\s*cane|crutches|stroller|pram)(?:\s+safely|\s+easily|\s+today|\s+right\s+now)?$/i,
    /\s+(?:for|as)\s+(?:a|an)?\s*(?:low\s*vision|blind|elderly|senior(?:\s+citizen)?|disabled|wheelchair)\s*(?:user|person|traveller|traveler)?$/i,
    /\s+(?:accessible|wheelchair\s*accessible|step[\s-]?free|safe|open|clear|blocked)(?:\s+right\s+now|\s+today|\s+for\s+me)?$/i,
    /\s+have\s+(?:a\s+)?(?:ramp|lift|elevator|steps?|tactile(?:\s+path|\s+paving)?|restroom|toilet|washroom|parking|handrail).*$/i,
    /\s+(?:by\s+auto|by\s+cab|by\s+taxi|by\s+car|right\s+now|today)$/i,
  ];
  for (const pat of trailingPatterns) {
    cleaned = cleaned.replace(pat, '').trim();
  }

  // Strip common Marathi / Hindi conversational frames
  cleaned = cleaned
    .replace(/^(?:मला|मुझे|मैं|आम्हाला)\s+/u, '')
    .replace(/\s+(?:ला|मध्ये|में|पर|को)?\s*(?:व्हीलचेअर|व्हीलचेयर|वॉकर|काठी|छड़ी)\s*(?:वर|ने|से|के\s*साथ)?\s*(?:जायचे\s*आहे|जाना\s*है|जाना\s*चाहता\s*हूँ|जाऊ\s*शकतो\s*का|जा\s*सकता\s*हूँ|भेट\s*द्यायची\s*आहे)?$/u, '')
    .replace(/\s*(?:जायचे\s*आहे|जाना\s*है|जाऊ\s*शकतो\s*का|जा\s*सकता\s*हूँ|भेट\s*द्यायची\s*आहे)$/u, '')
    .trim();

  return cleaned.length >= 2 ? cleaned : rawQuery.trim();
}

export function buildPossibleAccessPoints(
  place: Place,
  entrances: EntranceSummaryCard[],
  googleSupplement: GooglePlaceSupplement | null,
): PossibleAccessPoint[] {
  const points: PossibleAccessPoint[] = [];

  for (const card of entrances) {
    const loc = card.entrance.location ?? card.entrance.dropOffPoint ?? place.location;
    const isVerified = card.verdict.status !== 'unknown' && Boolean(card.auditId);
    points.push({
      id: `pt_ent_${card.entrance.entranceId}`,
      label: card.entrance.label,
      kind: 'verified_entrance',
      location: loc,
      verified: isVerified,
      verdictStatus: card.verdict.status,
      note: isVerified
        ? card.verdict.oneLineReason
        : 'Recorded entrance — route video not verified yet.',
      sourceType: isVerified ? 'verified_audit' : 'unknown',
    });
  }

  // External Google Places entrance pins (strictly unverified)
  googleSupplement?.entrances?.forEach((ge, idx) => {
    points.push({
      id: `pt_google_ent_${idx + 1}`,
      label: `Possible Entrance ${idx + 1} (Google Places)`,
      kind: 'google_entrance',
      location: ge.location,
      verified: false,
      note: 'Google Places entrance pin — steps, ramp slope, and door width are not verified.',
      sourceType: 'google_places',
    });
  });

  // External Google Places navigation / vehicle drop-off points (strictly unverified)
  googleSupplement?.navigationPoints?.forEach((np, idx) => {
    const modeNote = np.restrictedTravelModes?.length
      ? ` Restricted modes: ${np.restrictedTravelModes.join(', ')}.`
      : '';
    points.push({
      id: `pt_google_nav_${idx + 1}`,
      label: `Possible Drop-off ${idx + 1} (Google Places)`,
      kind: 'google_dropoff',
      location: np.location,
      verified: false,
      note: `Google Places vehicle navigation point — kerb height and path to the door are not verified.${modeNote}`,
      sourceType: 'google_places',
    });
  });

  // Fallback general building pin when no entrances or navigation points exist
  if (points.length === 0 && (place.location.lat !== 0 || place.location.lng !== 0)) {
    points.push({
      id: `pt_building_${place.placeId}`,
      label: `${place.name} (Building pin)`,
      kind: 'building_pin',
      location: place.location,
      verified: false,
      note: 'General building location pin only — exact entrance and drop-off route are not verified.',
      sourceType: 'google_places',
    });
  }

  return points;
}

export function buildFacilityQuestions(
  profilePreset: ProfilePresetId,
  language: LanguageCode,
  options: {
    placeName?: string;
    unknownItems: string[];
    requestedTopics?: string[];
  },
): AskFacilityQuestion[] {
  const qs: AskFacilityQuestion[] = [];
  const add = (id: string, en: string, hi: string, mr: string, reasonEn: string, reasonHi: string, reasonMr: string) => {
    qs.push({
      id,
      question: language === 'hi' ? hi : language === 'mr' ? mr : en,
      reason: language === 'hi' ? reasonHi : language === 'mr' ? reasonMr : reasonEn,
    });
  };

  if (profilePreset === 'manual_wheelchair' || profilePreset === 'power_wheelchair') {
    add(
      'q_step_free',
      'Which gate has a step-free entrance or working ramp right now?',
      'अभी किस गेट पर बिना सीढ़ियों का प्रवेश या चालू रैंप है?',
      'आत्ता कोणत्या गेटवर पायऱ्यांशिवाय प्रवेश किंवा चालू रॅम्प आहे?',
      'Confirms a usable entry before your cab arrives.',
      'कैब पहुँचने से पहले सही गेट की पुष्टि होती है।',
      'गाडी पोहोचण्यापूर्वी योग्य गेटची खात्री होते.',
    );
    add(
      'q_door_width',
      profilePreset === 'power_wheelchair'
        ? 'Is the doorway wide enough (around 90 cm or more) and clear of parked scooters?'
        : 'Is the entrance doorway wide enough (around 85 cm or more) and unobstructed?',
      profilePreset === 'power_wheelchair'
        ? 'क्या दरवाज़ा पर्याप्त चौड़ा (लगभग 90 सेमी या अधिक) और स्कूटर से खाली है?'
        : 'क्या दरवाज़ा पर्याप्त चौड़ा (लगभग 85 सेमी या अधिक) और खुला है?',
      profilePreset === 'power_wheelchair'
        ? 'दरवाजा पुरेसा रुंद (सुमारे 90 सेमी किंवा जास्त) आणि वाहनांपासून मोकळा आहे का?'
        : 'दरवाजा पुरेसा रुंद (सुमारे 85 सेमी किंवा जास्त) आणि मोकळा आहे का?',
      'Avoids getting stuck at a narrow frame or blocked ramp.',
      'संकरा दरवाज़ा या रुके हुए रैंप की परेशानी से बचाता है।',
      'अरुंद दरवाजा किंवा अडवलेल्या रॅम्पचा त्रास टळतो.',
    );
    add(
      'q_dropoff',
      'Where can an auto or cab stop closest to the flat/ramped gate?',
      'ऑटो या कैब समतल या रैंप वाले गेट के सबसे पास कहाँ रुक सकती है?',
      'रिक्षा किंवा कॅब समतल किंवा रॅम्प असलेल्या गेटजवळ कुठे थांबू शकते?',
      'Helps guide your driver directly to the curb.',
      'ड्राइवर को सही जगह पर रोकने में मदद करता है।',
      'ड्रायव्हरला अचूक ठिकाणी थांबण्यास मदत होते.',
    );
  } else if (profilePreset === 'walker_crutches' || profilePreset === 'elderly_fatigue') {
    add(
      'q_steps_rails',
      'Are there steps with sturdy handrails and a nearby drop-off to keep walking short?',
      'क्या सीढ़ियों पर मजबूत रेलिंग है और चलने की दूरी कम रखने के लिए पास में ड्रॉप-ऑफ़ है?',
      'पायऱ्यांना मजबूत कठडा आहे का आणि चालणे कमी राहण्यासाठी जवळ ड्रॉप-ऑफ आहे का?',
      'Checks balance support and walking distance.',
      'संतुलन सहारे और चलने की दूरी की पुष्टि करता है।',
      'आधार आणि चालण्याच्या अंतराची खात्री होते.',
    );
    add(
      'q_seating',
      'Is there shaded seating near reception or waiting area?',
      'क्या रिसेप्शन या प्रतीक्षा क्षेत्र के पास बैठने की व्यवस्था है?',
      'रिसेप्शन किंवा प्रतीक्षा जागेजवळ बसण्याची सोय आहे का?',
      'Important for resting between drop-off and appointment.',
      'इंतज़ार और आराम के लिए उपयोगी।',
      'थांबण्यासाठी आणि विश्रांतीसाठी उपयुक्त.',
    );
  } else {
    add(
      'q_guidance',
      'Is staff escort available from the drop-off curb, and are there clear walkways without open drains?',
      'क्या ड्रॉप-ऑफ़ से स्टाफ सहायता मिलती है और क्या रास्ता खुली नाली से सुरक्षित है?',
      'ड्रॉप-ऑफपासून स्टाफ मदत मिळते का आणि रस्ता उघड्या नाल्यांपासून सुरक्षित आहे का?',
      'Supports safe arrival without tactile paving proof.',
      'स्पर्श टाइल की पुष्टि न होने पर सुरक्षित आगमन।',
      'स्पर्श टाइल्सची नोंद नसताना सुरक्षित प्रवेशासाठी.',
    );
  }

  // Add targeted question for missing restroom/parking/lift if asked or relevant
  const needsRestroomCheck =
    options.requestedTopics?.includes('restroom') ||
    options.unknownItems.some((u) => /restroom|washroom|toilet/i.test(u));
  if (needsRestroomCheck) {
    add(
      'q_restroom',
      'Is there an accessible washroom on the ground floor or reachable by working lift?',
      'क्या ग्राउंड फ़्लोर पर या चालू लिफ़्ट से सुलभ शौचालय उपलब्ध है?',
      'तळमजल्यावर किंवा चालू लिफ्टने पोहोचता येईल असे सुलभ स्वच्छतागृह आहे का?',
      'Indoor restrooms are rarely covered by exterior audits.',
      'अंदरूनी शौचालय अक्सर बाहरी ऑडिट में शामिल नहीं होते।',
      'आतील स्वच्छतागृहांची माहिती बाहेरील तपासणीत नसते.',
    );
  }

  if (options.unknownItems.some((u) => /lift|elevator/i.test(u)) || options.requestedTopics?.includes('lift')) {
    add(
      'q_lift',
      'Is the lift working today and accessible without climbing steps first?',
      'क्या लिफ़्ट आज चालू है और बिना सीढ़ियाँ चढ़े उस तक पहुँचा जा सकता है?',
      'लिफ्ट आज चालू आहे का आणि पायऱ्या न चढता तिथे जाता येते का?',
      'Confirms lift uptime and step-free access before leaving.',
      'निकलने से पहले लिफ़्ट की स्थिति स्पष्ट होती है।',
      'निघण्यापूर्वी लिफ्टच्या स्थितीची खात्री होते.',
    );
  }

  return qs.slice(0, 4);
}

export function buildDriverBrief(
  place: Place,
  entrances: EntranceSummaryCard[],
  googleSupplement: GooglePlaceSupplement | null,
): AskDriverBrief {
  const bestUsable = entrances.find(
    (e) =>
      (e.verdict.status === 'usable' || e.verdict.status === 'usable_with_help') &&
      Boolean(e.entrance.dropOffPoint || e.entrance.location),
  );

  const verifiedDropOff = bestUsable?.entrance.dropOffPoint;
  if (bestUsable && verifiedDropOff) {
    const ent = bestUsable.entrance;
    const landmark = ent.dropOffLandmark?.trim() || place.formattedAddress;
    return {
      en:
        ent.driverNote?.en?.trim() ||
        `Please drop me at ${place.name}, ${ent.label}. Landmark: ${landmark}.`,
      hi:
        ent.driverNote?.hi?.trim() ||
        `कृपया मुझे ${place.name}, ${ent.label} पर छोड़ दें। पहचान: ${landmark}।`,
      mr:
        ent.driverNote?.mr?.trim() ||
        `कृपया मला ${place.name}, ${ent.label} येथे सोडा. खूण: ${landmark}.`,
      pinProvenance: 'verified_dropoff',
      directionsUrl: buildDirectionsUrl(verifiedDropOff),
      targetPoint: verifiedDropOff,
    };
  }

  const googleNavPoint =
    googleSupplement?.navigationPoints?.[0]?.location ??
    googleSupplement?.entrances?.[0]?.location;

  if (googleNavPoint) {
    return {
      en: `Please take me to ${place.name} (${place.formattedAddress}). Ask security which gate is step-free / ramped before stopping.`,
      hi: `कृपया मुझे ${place.name} (${place.formattedAddress}) ले चलें। रुकने से पहले गेट पर सुरक्षा गार्ड से बिना सीढ़ी या रैंप वाले गेट के बारे में पूछें।`,
      mr: `कृपया मला ${place.name} (${place.formattedAddress}) येथे न्या. थांबण्यापूर्वी सुरक्षारक्षकाला पायऱ्यांशिवाय किंवा रॅम्प असलेल्या गेटबद्दल विचारा.`,
      pinProvenance: 'google_places_unverified',
      directionsUrl: buildDirectionsUrl(googleNavPoint),
      targetPoint: googleNavPoint,
    };
  }

  const target = bestUsable?.entrance.location ?? place.location;
  return {
    en: `Please take me to ${place.name} (${place.formattedAddress}). The exact accessible entrance is not verified yet — please pause near the flattest entrance.`,
    hi: `कृपया मुझे ${place.name} (${place.formattedAddress}) ले चलें। सुलभ गेट की अभी पुष्टि नहीं हुई है — कृपया सबसे समतल प्रवेश द्वार के पास रोकें।`,
    mr: `कृपया मला ${place.name} (${place.formattedAddress}) येथे न्या. सुलभ प्रवेशद्वाराची अद्याप पडताळणी झालेली नाही — कृपया सर्वात समतल गेटजवळ थांबवा.`,
    pinProvenance: 'building_pin_unverified',
    directionsUrl: buildDirectionsUrl(target),
    targetPoint: target,
  };
}

export interface BuildCompanionInput {
  intent: AskIntent;
  effectiveProfilePreset: ProfilePresetId;
  detectedDestinationQuery?: string;
  language: LanguageCode;
  place: Place | null;
  overallVerdict?: VerdictResult;
  bestEntranceId?: string | null;
  entrances: EntranceSummaryCard[];
  pulses: AccessPulseCheckIn[];
  googleSupplement: GooglePlaceSupplement | null;
  latestInfo?: LatestAvailableInformation;
  requestedTopics?: string[];
  unclearItems?: string[];
}

export function buildAskCompanionPayload(input: BuildCompanionInput): AskCompanionPayload {
  const {
    intent,
    effectiveProfilePreset,
    detectedDestinationQuery,
    language,
    place,
    overallVerdict,
    bestEntranceId,
    entrances,
    pulses,
    googleSupplement,
    latestInfo,
    requestedTopics = [],
    unclearItems = [],
  } = input;

  const profileLabel = PROFILE_PRESETS[effectiveProfilePreset].label;

  // Determine exact data coverage tier
  const hasVerifiedAudit = entrances.some(
    (e) => e.verdict.status !== 'unknown' && Boolean(e.auditId),
  );
  const isStale = Boolean(overallVerdict?.isStale);
  const hasActivePulse = pulses.length > 0;
  const hasExternalSource = Boolean(
    latestInfo?.items.some((i) => i.sourceType === 'google_places' || i.sourceType === 'public_web'),
  );

  let dataCoverage: AskDataCoverage = 'unavailable';
  if (!place) {
    dataCoverage = 'unavailable';
  } else if (hasVerifiedAudit) {
    if (isStale) {
      dataCoverage = 'stale_verified';
    } else if (
      unclearItems.length > 0 ||
      requestedTopics.some((t) => t === 'restroom' || t === 'parking' || t === 'unclear')
    ) {
      dataCoverage = 'incomplete_verified';
    } else {
      dataCoverage = 'verified';
    }
  } else if (hasActivePulse) {
    dataCoverage = 'community_only';
  } else if (hasExternalSource) {
    dataCoverage = 'external_only';
  } else {
    dataCoverage = 'unavailable';
  }

  const knownFacts: string[] = [];
  const unknownItems: string[] = [];

  if (!place) {
    unknownItems.push('Exact destination could not be matched in AccessPulse or Google Places yet.');
    unknownItems.push(`Step-free access, door width, and drop-off conditions for ${profileLabel}.`);
  } else {
    if (hasVerifiedAudit) {
      for (const e of entrances) {
        if (e.verdict.status !== 'unknown') {
          knownFacts.push(
            `${e.entrance.label}: ${e.verdict.status.replace(/_/g, ' ')} (${e.verdict.oneLineReason})`,
          );
        }
      }
      if (isStale) {
        unknownItems.push('Latest video audit is over 90 days old — physical conditions may have changed.');
      }
      if (unclearItems.length > 0) {
        for (const rawItem of unclearItems.slice(0, 3)) {
          const cleaned = rawItem.trim().replace(/\.+$/, '');
          if (cleaned) {
            unknownItems.push(`Not visible in video: ${cleaned}.`);
          }
        }
      }
      if (!hasActivePulse) {
        unknownItems.push('No live community check-ins in the last 6 hours.');
      }
    } else {
      unknownItems.push(
        `No verified ${profileLabel.toLowerCase()} route from vehicle drop-off to the entrance door.`,
      );
      unknownItems.push('Steps, kerb height, ramp slope, and doorway clear width are unverified.');
      if (!hasActivePulse) {
        unknownItems.push('No live community updates in the last 6 hours (missing reports do not mean clear).');
      }
    }

    // Add active community Pulse items cleanly
    if (hasActivePulse) {
      const newest = pulses[0]!;
      knownFacts.push(
        `Live community Pulse: ${newest.status.replace(/_/g, ' ')}${newest.note ? ` — "${newest.note}"` : ''}.`,
      );
    }

    // Add external Google Places flags explicitly labelled as external/unverified (consolidated into one crisp line)
    const opts = place.googleAccessibilityOptions ?? {};
    const listedGoogleFeatures: string[] = [];
    if (opts.wheelchairAccessibleEntrance === true) {
      listedGoogleFeatures.push('wheelchair-accessible entrance');
    }
    if (opts.wheelchairAccessibleParking === true) {
      listedGoogleFeatures.push('accessible parking');
    }
    if (opts.wheelchairAccessibleRestroom === true) {
      listedGoogleFeatures.push('accessible restroom');
    }
    if (listedGoogleFeatures.length > 0) {
      knownFacts.push(
        `Google Places (external · unverified route): lists ${listedGoogleFeatures.join(', ')}.`,
      );
    } else if (opts.wheelchairAccessibleEntrance === false) {
      knownFacts.push(
        'Google Places (external): does not list a wheelchair-accessible entrance.',
      );
    }
    if (latestInfo?.openNow === true) {
      knownFacts.push('Google Places lists this venue as open right now.');
    } else if (latestInfo?.openNow === false) {
      knownFacts.push('Google Places lists this venue as currently closed.');
    }
    if (googleSupplement?.entrances?.length) {
      knownFacts.push(`${googleSupplement.entrances.length} possible entrance pin(s) from Google Places (unverified).`);
    }
    if (googleSupplement?.navigationPoints?.length) {
      knownFacts.push(`${googleSupplement.navigationPoints.length} possible drop-off point(s) from Google Places (unverified).`);
    }
    if (latestInfo?.items.some((i) => i.sourceType === 'public_web')) {
      const web = latestInfo.items.find((i) => i.sourceType === 'public_web')!;
      knownFacts.push(`Public web (${web.sourceName}): ${web.summary}`);
    }
  }

  const possiblePoints = place
    ? buildPossibleAccessPoints(place, entrances, googleSupplement)
    : [];

  const driverBrief = place
    ? buildDriverBrief(place, entrances, googleSupplement)
    : undefined;

  const facilityQuestions = buildFacilityQuestions(effectiveProfilePreset, language, {
    ...(place ? { placeName: place.name } : {}),
    unknownItems,
    requestedTopics,
  });

  const safetyDisclaimer =
    dataCoverage === 'verified'
      ? 'Verdict is calculated deterministically from human-reviewed route video. Always watch for temporary blockages on arrival.'
      : dataCoverage === 'incomplete_verified'
        ? 'Entrance verdict is calculated deterministically from human-reviewed route video; some secondary details still need confirmation. Always watch for temporary blockages on arrival.'
        : dataCoverage === 'stale_verified'
          ? 'Verified audit is older than 90 days. Confirm current conditions before departing.'
          : dataCoverage === 'external_only'
            ? 'No verified entrance audit available. External Google Places metadata is shown for context only and cannot confirm that the entrance-to-drop-off route is accessible.'
            : 'No verified entrance audit available. Cannot confirm the entrance route is step-free or safe without verified video evidence. Missing Pulse reports do not prove the route is clear.';

  // Build ordered contextual actions tailored to intent & coverage
  const suggestedActions: AskCompanionAction[] = [];
  if (place) {
    suggestedActions.push({
      id: 'show_map',
      label: hasVerifiedAudit ? 'Map & Gates' : 'Possible Entrances & Map',
      emphasis:
        intent === 'entrance_selection' || intent === 'directions_dropoff' || !hasVerifiedAudit
          ? 'primary'
          : 'secondary',
    });
    suggestedActions.push({
      id: 'driver_handoff',
      label: 'Driver Instructions',
      emphasis: intent === 'directions_dropoff' || intent === 'travel_planning' ? 'primary' : 'secondary',
    });
    suggestedActions.push({
      id: 'facility_questions',
      label: 'Questions to Ask',
      emphasis: intent === 'facility_questions' || !hasVerifiedAudit ? 'primary' : 'secondary',
    });
    suggestedActions.push({
      id: 'latest_info',
      label: 'Latest Info & Sources',
      emphasis: 'secondary',
    });
    suggestedActions.push({
      id: 'report_pulse',
      label: 'Report Live Condition',
      emphasis: intent === 'live_status' ? 'primary' : 'secondary',
    });
    if (hasVerifiedAudit && bestEntranceId) {
      suggestedActions.push({
        id: 'open_evidence',
        label: 'Watch Video Evidence',
        emphasis: 'secondary',
      });
    }
    suggestedActions.push({
      id: 'open_place',
      label: 'Place Details',
      emphasis: 'secondary',
    });
    suggestedActions.push({
      id: 'contribute_video',
      label: 'Contribute route video (optional)',
      emphasis: 'optional',
    });
  } else {
    suggestedActions.push({
      id: 'facility_questions',
      label: 'Questions to Ask',
      emphasis: 'primary',
    });
    suggestedActions.push({
      id: 'contribute_video',
      label: 'Contribute route video (optional)',
      emphasis: 'optional',
    });
  }

  return {
    intent,
    dataCoverage,
    effectiveProfilePreset,
    ...(detectedDestinationQuery ? { detectedDestinationQuery } : {}),
    ...(place ? { place } : {}),
    ...(overallVerdict ? { overallVerdict } : {}),
    ...(bestEntranceId !== undefined ? { bestEntranceId } : {}),
    entrances,
    possiblePoints,
    knownFacts: knownFacts.slice(0, 6),
    unknownItems: unknownItems.slice(0, 5),
    safetyDisclaimer,
    facilityQuestions,
    ...(driverBrief ? { driverBrief } : {}),
    ...(latestInfo ? { latestInfo } : {}),
    suggestedActions,
  };
}
