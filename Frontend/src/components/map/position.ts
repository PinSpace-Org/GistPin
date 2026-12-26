type Geolocation = Pick<globalThis.Geolocation, 'getCurrentPosition'>;
const DENIED = 1;

// Laptops without GPS often fail a high accuracy request but can still give a rough position.
export async function findPosition(
  geolocation: Geolocation,
  fresh: boolean,
): Promise<GeolocationPosition> {
  const ask = (options: PositionOptions) =>
    new Promise<GeolocationPosition>((resolve, reject) =>
      geolocation.getCurrentPosition(resolve, reject, options),
    );
  try {
    return await ask({ enableHighAccuracy: true, maximumAge: 0, timeout: 12000 });
  } catch (err) {
    if ((err as GeolocationPositionError).code === DENIED) throw err;
    // Placing a pin always needs a new reading. Browsing can use one from the last ten minutes.
    return ask({ enableHighAccuracy: false, maximumAge: fresh ? 0 : 600000, timeout: 12000 });
  }
}
export const wasDenied = (err: unknown) => (err as GeolocationPositionError)?.code === DENIED;
export function locationHelp(err: unknown, userAgent: string) {
  if (wasDenied(err))
    return 'Location is blocked. Allow it for this site in your browser, then retry.';
  if (/Macintosh/.test(userAgent))
    return 'Your Mac didn’t share a location. Turn on Location Services for your browser in System Settings › Privacy & Security, then retry.';
  return 'Your device didn’t share a location. Turn on location services, then retry, or choose a city.';
}
