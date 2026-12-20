import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { LanguageCode, MobilityProfile } from '@accesspulse/shared';
import {
  AccessPulseLiveClient,
  type LiveSessionStatus,
} from './client';
import { mergeVoicePrefs, readVoicePrefs, writeVoicePrefs } from './prefs';
import { pauseSpeaking, resumeSpeaking } from './speech';

export interface UseVoiceSessionOptions {
  language: LanguageCode;
  profile: MobilityProfile;
  placeId?: string;
}

const INITIAL_STATUS: LiveSessionStatus = {
  state: 'idle',
  mode: 'live',
  turnId: 0,
  transcript: '',
  caption: '',
  lastAnswer: '',
  citations: {},
};

export function useVoiceSession({ language, profile, placeId }: UseVoiceSessionOptions) {
  const [status, setStatus] = useState<LiveSessionStatus>(INITIAL_STATUS);
  const [handsFree, setHandsFreeState] = useState<boolean>(() => readVoicePrefs().handsFree);
  const [paused, setPaused] = useState(false);
  const clientRef = useRef<AccessPulseLiveClient | null>(null);

  const effectiveProfile = useMemo(
    () =>
      mergeVoicePrefs(profile, {
        handsFree,
        speechRate: Number.isFinite(profile.speechRate) ? profile.speechRate : readVoicePrefs().speechRate,
      }),
    [profile, handsFree],
  );

  useEffect(() => {
    const client = new AccessPulseLiveClient({
      language,
      profile: effectiveProfile,
      ...(placeId ? { placeId } : {}),
      handsFree,
      onStatus: setStatus,
    });
    clientRef.current = client;

    return () => {
      client.dispose();
      clientRef.current = null;
    };
    // Intentionally recreate only when placeId scope changes; profile/language sync below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [placeId]);

  useEffect(() => {
    clientRef.current?.updateContext({
      language,
      profile: effectiveProfile,
      ...(placeId ? { placeId } : {}),
      handsFree,
    });
  }, [language, effectiveProfile, placeId, handsFree]);

  const setHandsFree = useCallback((next: boolean) => {
    setHandsFreeState(next);
    writeVoicePrefs({ handsFree: next });
  }, []);

  const toggleTalk = useCallback(async () => {
    const client = clientRef.current;
    if (!client) return;
    if (status.state === 'listening') {
      await client.stopListening();
    } else if (status.state === 'speaking') {
      client.stopSpeaking();
    } else {
      await client.startListening();
    }
  }, [status.state]);

  const sendTextQuery = useCallback(async (queryText: string) => {
    await clientRef.current?.sendTextQuery(queryText);
  }, []);

  const sendCameraSnapshot = useCallback(
    async (
      imageBase64: string,
      mimeType: 'image/jpeg' | 'image/png' | 'image/webp',
      question?: string,
    ) => {
      await clientRef.current?.sendCameraSnapshot(imageBase64, mimeType, question);
    },
    [],
  );

  const stopSpeech = useCallback(() => {
    setPaused(false);
    clientRef.current?.stopSpeaking();
  }, []);

  const togglePauseSpeech = useCallback(() => {
    if (paused) {
      resumeSpeaking();
      setPaused(false);
    } else if (pauseSpeaking()) {
      setPaused(true);
    }
  }, [paused]);

  const repeatLast = useCallback(async () => {
    setPaused(false);
    await clientRef.current?.repeatLast();
  }, []);

  return {
    ...status,
    handsFree,
    paused,
    setHandsFree,
    effectiveProfile,
    toggleTalk,
    sendTextQuery,
    sendCameraSnapshot,
    stopSpeech,
    togglePauseSpeech,
    repeatLast,
  };
}
