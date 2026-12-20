/**
 * Zero-dependency loader for the Google Maps JavaScript API.
 * Never logs or exposes `VITE_GOOGLE_MAPS_API_KEY` in errors or notices.
 */

export interface GoogleLatLngLiteral {
  lat: number;
  lng: number;
}

export interface GoogleLatLngBounds {
  extend(point: GoogleLatLngLiteral): void;
  isEmpty(): boolean;
}

export interface GoogleMapStyleStyler {
  color?: string;
  visibility?: string;
  weight?: number;
  lightness?: number;
  saturation?: number;
}

export interface GoogleMapTypeStyle {
  elementType?: string;
  featureType?: string;
  stylers: GoogleMapStyleStyler[];
}

export interface GoogleMapPadding {
  top?: number;
  right?: number;
  bottom?: number;
  left?: number;
}

export interface GoogleMapOptions {
  center?: GoogleLatLngLiteral;
  zoom?: number;
  styles?: GoogleMapTypeStyle[];
  mapTypeControl?: boolean;
  streetViewControl?: boolean;
  fullscreenControl?: boolean;
  zoomControl?: boolean;
  gestureHandling?: 'cooperative' | 'greedy' | 'none' | 'auto';
  clickableIcons?: boolean;
  backgroundColor?: string;
}

export interface GoogleMapInstance {
  fitBounds(bounds: GoogleLatLngBounds, padding?: number | GoogleMapPadding): void;
  setCenter(latLng: GoogleLatLngLiteral): void;
  setZoom(zoom: number): void;
  getZoom(): number | undefined;
  panTo(latLng: GoogleLatLngLiteral): void;
  setOptions(options: Partial<GoogleMapOptions>): void;
}

export interface GoogleMapsSize {
  width: number;
  height: number;
}

export interface GoogleMapsPoint {
  x: number;
  y: number;
}

export interface GoogleMarkerIcon {
  url: string;
  scaledSize?: GoogleMapsSize;
  anchor?: GoogleMapsPoint;
}

export interface GoogleMarkerSymbol {
  path: string | number;
  scale?: number;
  fillColor?: string;
  fillOpacity?: number;
  strokeColor?: string;
  strokeWeight?: number;
  strokeOpacity?: number;
  anchor?: GoogleMapsPoint;
}

export interface GoogleMarkerOptions {
  position: GoogleLatLngLiteral;
  map?: GoogleMapInstance | null;
  title?: string;
  icon?: string | GoogleMarkerIcon | GoogleMarkerSymbol;
  zIndex?: number;
  optimized?: boolean;
  clickable?: boolean;
}

export interface GoogleMapsEventListener {
  remove(): void;
}

export interface GoogleMarkerInstance {
  setMap(map: GoogleMapInstance | null): void;
  addListener(eventName: string, handler: () => void): GoogleMapsEventListener;
  getPosition(): GoogleLatLngLiteral | undefined;
  setZIndex(zIndex: number | undefined): void;
}

export interface GooglePolylineIconSequence {
  icon: GoogleMarkerSymbol;
  offset?: string;
  repeat?: string;
}

export interface GooglePolylineOptions {
  path: GoogleLatLngLiteral[];
  map?: GoogleMapInstance | null;
  geodesic?: boolean;
  strokeColor?: string;
  strokeOpacity?: number;
  strokeWeight?: number;
  icons?: GooglePolylineIconSequence[];
  zIndex?: number;
}

export interface GooglePolylineInstance {
  setMap(map: GoogleMapInstance | null): void;
}

export interface GoogleInfoWindowOptions {
  content?: string | Node;
  ariaLabel?: string;
  maxWidth?: number;
}

export interface GoogleInfoWindowInstance {
  open(options: { anchor?: GoogleMarkerInstance; map?: GoogleMapInstance }): void;
  close(): void;
  setContent(content: string | Node): void;
}

export interface GoogleStreetViewPov {
  heading: number;
  pitch: number;
}

export interface GoogleStreetViewPanoramaOptions {
  pano?: string;
  position?: GoogleLatLngLiteral;
  pov?: GoogleStreetViewPov;
  zoom?: number;
  addressControl?: boolean;
  fullscreenControl?: boolean;
  motionTracking?: boolean;
  motionTrackingControl?: boolean;
  linksControl?: boolean;
  panControl?: boolean;
  enableCloseButton?: boolean;
}

export interface GoogleStreetViewPanoramaInstance {
  setPano(pano: string): void;
  setPov(pov: GoogleStreetViewPov): void;
  setVisible(flag: boolean): void;
}

export interface GoogleStreetViewLocationRequest {
  location: GoogleLatLngLiteral;
  radius?: number;
  source?: string;
}

export interface GoogleStreetViewPanoramaData {
  location?: {
    pano?: string;
    description?: string;
    latLng?: { lat(): number; lng(): number };
  };
  imageDate?: string;
  copyright?: string;
}

export interface GoogleStreetViewServiceInstance {
  getPanorama(
    request: GoogleStreetViewLocationRequest,
    callback: (data: GoogleStreetViewPanoramaData | null, status: string) => void,
  ): void;
}

export interface GoogleMapsNamespace {
  Map: new (mapDiv: HTMLElement, opts?: GoogleMapOptions) => GoogleMapInstance;
  LatLngBounds: new () => GoogleLatLngBounds;
  Marker: new (opts?: GoogleMarkerOptions) => GoogleMarkerInstance;
  Polyline: new (opts?: GooglePolylineOptions) => GooglePolylineInstance;
  InfoWindow: new (opts?: GoogleInfoWindowOptions) => GoogleInfoWindowInstance;
  Size: new (width: number, height: number) => GoogleMapsSize;
  Point: new (x: number, y: number) => GoogleMapsPoint;
  StreetViewPanorama?: new (
    container: HTMLElement,
    opts?: GoogleStreetViewPanoramaOptions,
  ) => GoogleStreetViewPanoramaInstance;
  StreetViewService?: new () => GoogleStreetViewServiceInstance;
  StreetViewSource?: {
    DEFAULT?: string;
    OUTDOOR?: string;
  };
  event: {
    clearInstanceListeners(instance: object): void;
    addListenerOnce(
      instance: object,
      eventName: string,
      handler: () => void,
    ): GoogleMapsEventListener;
  };
}

declare global {
  interface Window {
    google?: {
      maps?: GoogleMapsNamespace;
    };
    gm_authFailure?: () => void;
    __accessPulseGoogleMapsInit?: () => void;
  }
}

export type GoogleMapsLoadResult =
  | { status: 'ready' }
  | { status: 'unavailable'; reason: string };

const SCRIPT_ID = 'ap-google-maps-sdk';
const LOAD_TIMEOUT_MS = 6000;

let cachedPromise: Promise<GoogleMapsLoadResult> | null = null;
let settledResult: GoogleMapsLoadResult | null = null;
let runtimeApiKey: string | undefined;
let runtimeConfigPromise: Promise<string | undefined> | null = null;
let authFailureHandlerInstalled = false;
const authFailureListeners = new Set<(reason: string) => void>();

function sanitizeReason(message: string, apiKey: string | undefined): string {
  const cleaned = message.trim();
  if (!apiKey) return cleaned;
  return cleaned.split(apiKey).join('[redacted]');
}

function readApiKey(): string | undefined {
  const raw = import.meta.env.VITE_GOOGLE_MAPS_API_KEY;
  if (typeof raw === 'string' && raw.trim().length > 0) {
    return raw.trim();
  }
  return runtimeApiKey;
}

async function resolveApiKeyAsync(): Promise<string | undefined> {
  const immediate = readApiKey();
  if (immediate) return immediate;
  if (typeof window === 'undefined' || typeof fetch !== 'function') return undefined;
  if (runtimeConfigPromise) return runtimeConfigPromise;

  runtimeConfigPromise = (async () => {
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 2500);
    try {
      const res = await fetch('/api/public-config', { signal: controller.signal });
      if (!res.ok) return undefined;
      const data = (await res.json()) as { googleMapsJsKey?: unknown };
      const key = typeof data.googleMapsJsKey === 'string' ? data.googleMapsJsKey.trim() : '';
      if (key.length > 0) {
        runtimeApiKey = key;
        return key;
      }
      return undefined;
    } catch {
      return undefined;
    } finally {
      window.clearTimeout(timer);
    }
  })();

  return runtimeConfigPromise;
}

export function hasGoogleMapsApiKey(): boolean {
  return Boolean(readApiKey());
}

export function getGoogleMaps(): GoogleMapsNamespace | null {
  if (typeof window === 'undefined') return null;
  const maps = window.google?.maps;
  if (maps && typeof maps.Map === 'function') {
    return maps;
  }
  return null;
}

function emitAuthFailure(reason: string): void {
  const safeReason = sanitizeReason(reason, readApiKey());
  settledResult = { status: 'unavailable', reason: safeReason };
  cachedPromise = Promise.resolve(settledResult);
  authFailureListeners.forEach((listener) => {
    try {
      listener(safeReason);
    } catch {
      // keep notifying remaining listeners
    }
  });
}

function installGlobalAuthFailureHook(): void {
  if (typeof window === 'undefined' || authFailureHandlerInstalled) return;
  authFailureHandlerInstalled = true;
  const previousHandler = window.gm_authFailure;
  window.gm_authFailure = () => {
    emitAuthFailure('Google Maps authentication failed for this key or domain.');
    if (typeof previousHandler === 'function') {
      try {
        previousHandler();
      } catch {
        // ignore external handler error
      }
    }
  };
}

export function onGoogleMapsAuthFailure(callback: (reason: string) => void): () => void {
  installGlobalAuthFailureHook();
  authFailureListeners.add(callback);
  return () => {
    authFailureListeners.delete(callback);
  };
}

export function loadGoogleMaps(): Promise<GoogleMapsLoadResult> {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return Promise.resolve({
      status: 'unavailable',
      reason: 'Interactive map is unavailable in this environment.',
    });
  }

  installGlobalAuthFailureHook();

  if (settledResult?.status === 'unavailable') {
    return Promise.resolve(settledResult);
  }

  if (getGoogleMaps()) {
    settledResult = { status: 'ready' };
    return Promise.resolve(settledResult);
  }

  if (cachedPromise) {
    return cachedPromise;
  }

  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return Promise.resolve({
      status: 'unavailable',
      reason: 'You appear to be offline.',
    });
  }

  cachedPromise = new Promise<GoogleMapsLoadResult>((resolve) => {
    let done = false;
    let timeoutId: number | undefined;
    let activeKey: string | undefined;

    const finish = (result: GoogleMapsLoadResult) => {
      if (done) return;
      done = true;
      if (timeoutId !== undefined) {
        window.clearTimeout(timeoutId);
      }
      const safeResult: GoogleMapsLoadResult =
        result.status === 'unavailable'
          ? { status: 'unavailable', reason: sanitizeReason(result.reason, activeKey) }
          : result;
      settledResult = safeResult;
      if (safeResult.status === 'unavailable') {
        authFailureListeners.forEach((listener) => {
          try {
            listener(safeResult.reason);
          } catch {
            // ignore
          }
        });
      }
      resolve(safeResult);
    };

    const unsubscribeAuth = onGoogleMapsAuthFailure((reason) => {
      unsubscribeAuth();
      finish({ status: 'unavailable', reason });
    });

    timeoutId = window.setTimeout(() => {
      unsubscribeAuth();
      cachedPromise = null;
      finish({
        status: 'unavailable',
        reason: 'Interactive map timed out while loading.',
      });
    }, LOAD_TIMEOUT_MS);

    void resolveApiKeyAsync().then((apiKey) => {
      if (done) return;
      activeKey = apiKey;
      if (!apiKey) {
        unsubscribeAuth();
        finish({
          status: 'unavailable',
          reason: 'Interactive map API key is not configured.',
        });
        return;
      }

      window.__accessPulseGoogleMapsInit = () => {
        unsubscribeAuth();
        if (getGoogleMaps()) {
          finish({ status: 'ready' });
        } else {
          finish({
            status: 'unavailable',
            reason: 'Interactive map script loaded without Maps SDK.',
          });
        }
      };

      const existingScript = document.getElementById(SCRIPT_ID) as HTMLScriptElement | null;
      if (existingScript) {
        existingScript.addEventListener(
          'load',
          () => {
            if (getGoogleMaps()) {
              unsubscribeAuth();
              finish({ status: 'ready' });
            }
          },
          { once: true },
        );
        existingScript.addEventListener(
          'error',
          () => {
            unsubscribeAuth();
            cachedPromise = null;
            finish({
              status: 'unavailable',
              reason: 'Could not reach Google Maps.',
            });
          },
          { once: true },
        );
        return;
      }

      const script = document.createElement('script');
      script.id = SCRIPT_ID;
      script.async = true;
      script.defer = true;
      script.src = `https://maps.googleapis.com/maps/api/js?key=${encodeURIComponent(
        apiKey,
      )}&v=weekly&loading=async&callback=__accessPulseGoogleMapsInit`;
      script.onerror = () => {
        unsubscribeAuth();
        cachedPromise = null;
        script.remove();
        finish({
          status: 'unavailable',
          reason: 'Could not load Google Maps script.',
        });
      };

      document.head.appendChild(script);
    });
  });

  return cachedPromise;
}
