import type { WeatherSnapshot } from '../../shared/types.ts';

const WEATHER_CODES: Record<number, string> = {
  0: 'Clear sky',
  1: 'Mainly clear',
  2: 'Partly cloudy',
  3: 'Overcast',
  45: 'Fog',
  48: 'Rime fog',
  51: 'Light drizzle',
  53: 'Drizzle',
  55: 'Heavy drizzle',
  61: 'Light rain',
  63: 'Moderate rain',
  65: 'Heavy rain',
  71: 'Light snow',
  73: 'Snow',
  75: 'Heavy snow',
  80: 'Rain showers',
  95: 'Thunderstorm',
};

export async function getWeatherSnapshot(params: {
  city?: string;
  lat?: number;
  lon?: number;
}): Promise<WeatherSnapshot> {
  let latitude = params.lat;
  let longitude = params.lon;
  let resolvedCity = params.city?.trim() || 'San Francisco';

  if (latitude === undefined || longitude === undefined) {
    const geoUrl = new URL('https://geocoding-api.open-meteo.com/v1/search');
    geoUrl.searchParams.set('name', resolvedCity);
    geoUrl.searchParams.set('count', '1');
    geoUrl.searchParams.set('language', 'en');
    geoUrl.searchParams.set('format', 'json');

    const geoRes = await fetch(geoUrl.toString(), { signal: AbortSignal.timeout(5000) });
    if (!geoRes.ok) {
      throw new Error('Unable to resolve city coordinates for weather.');
    }
    const geoJson = (await geoRes.json()) as {
      results?: Array<{ latitude: number; longitude: number; name: string }>;
    };
    const match = geoJson.results?.[0];
    if (!match) {
      latitude = 37.7749;
      longitude = -122.4194;
      resolvedCity = 'San Francisco';
    } else {
      latitude = match.latitude;
      longitude = match.longitude;
      resolvedCity = match.name;
    }
  }

  const forecastUrl = new URL('https://api.open-meteo.com/v1/forecast');
  forecastUrl.searchParams.set('latitude', String(latitude));
  forecastUrl.searchParams.set('longitude', String(longitude));
  forecastUrl.searchParams.set('current', 'temperature_2m,weather_code,wind_speed_10m');
  forecastUrl.searchParams.set('daily', 'temperature_2m_max,temperature_2m_min');
  forecastUrl.searchParams.set('timezone', 'auto');

  const forecastRes = await fetch(forecastUrl.toString(), { signal: AbortSignal.timeout(5000) });
  if (!forecastRes.ok) {
    throw new Error('Weather service temporarily unavailable.');
  }
  const data = (await forecastRes.json()) as {
    current?: { temperature_2m: number; weather_code: number; wind_speed_10m: number };
    daily?: { temperature_2m_max?: number[]; temperature_2m_min?: number[] };
  };

  const code = data.current?.weather_code ?? 0;
  return {
    city: resolvedCity,
    temperatureC: Math.round(data.current?.temperature_2m ?? 18),
    condition: WEATHER_CODES[code] ?? 'Clear',
    highC: Math.round(data.daily?.temperature_2m_max?.[0] ?? 22),
    lowC: Math.round(data.daily?.temperature_2m_min?.[0] ?? 13),
    windKmh: Math.round(data.current?.wind_speed_10m ?? 10),
  };
}
