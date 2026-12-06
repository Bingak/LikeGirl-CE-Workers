import {test} from 'node:test';
import assert from 'node:assert/strict';
import {weatherPayload} from './weather.js';

test('visitor weather uses edge geo and accepts browser coordinates', async () => {
  const originalFetch = globalThis.fetch;
  const urls = [];
  globalThis.fetch = async (url) => {
    urls.push(String(url));
    return Response.json({current:{temperature_2m:18,apparent_temperature:17,relative_humidity_2m:50,weather_code:0,wind_direction_10m:90,wind_speed_10m:4,time:'2026-11-30T10:00'}});
  };
  try {
    const edge = await weatherPayload({}, new URLSearchParams('slot=visitor'), null, {latitude:'48',longitude:'2',city:'Paris',region:'Ile-de-France',country:'FR'});
    assert.equal(edge.code, 200);
    assert.equal(edge.data.city, 'Paris'); // unknown cities keep their original name

    const domestic = await weatherPayload({}, new URLSearchParams('slot=visitor'), null, {latitude:'36.6256',longitude:'114.5391',city:'Handan',country:'CN'});
    assert.equal(domestic.code, 200);
    assert.equal(domestic.data.city, '邯郸市'); // pinyin edge geo becomes Chinese
    assert.equal(edge.data.temp, 18);
    assert.match(urls[0], /longitude=2&latitude=48/);

    const browser = await weatherPayload({}, new URLSearchParams('slot=visitor&lat=36.6256&lng=114.5391&city=河北-邯郸'), null, null);
    assert.equal(browser.code, 200);
    assert.equal(browser.data.city, '河北-邯郸');
    assert.match(urls[2], /longitude=114\.5391&latitude=36\.6256/);
  } finally { globalThis.fetch = originalFetch; }
});

test('visitor weather declines when no location is available', async () => {
  const query = new URLSearchParams('slot=visitor&lat=&lng=');
  const result = await weatherPayload({}, query, null, null);
  assert.equal(result.code, 204);
});

test('uses MET Norway fallback when Open-Meteo is unavailable', async () => {
  const originalFetch = globalThis.fetch;
  const calls = [];
  globalThis.fetch = async (url, options = {}) => {
    calls.push(String(url));
    if (String(url).startsWith('https://api.open-meteo.com/')) throw new Error('upstream unavailable');
    assert.equal(options?.headers?.['User-Agent']?.startsWith('LikeGirl weather module'), true);
    return Response.json({properties:{timeseries:[{time:'2026-11-30T10:00:00Z',data:{instant:{details:{air_temperature:9,relative_humidity:60,wind_from_direction:180,wind_speed:3}},next_1_hours:{summary:{symbol_code:'partlycloudy_day'}}}}]}});
  };
  try {
    const result = await weatherPayload({boy:{city:'河北-邯郸',coords:[114.5391,36.6256]}}, new URLSearchParams(), null);
    assert.equal(calls.length, 2);
    assert.match(calls[1], /api\.met\.no\/weatherapi\/locationforecast\/2\.0\/compact/);
    assert.equal(result.code, 200);
    assert.equal(result.data.source, 'met-no');
    assert.equal(result.data.temp, 9);
    assert.equal(result.data.desc, '多云');
  } finally { globalThis.fetch = originalFetch; }
});

test('exposes visibility in kilometres for every provider', async () => {
  const originalFetch = globalThis.fetch;
  try {
    globalThis.fetch = async (url) => {
      assert.match(String(url), /current=[^&]*visibility/);
      return Response.json({current:{temperature_2m:18,relative_humidity_2m:50,weather_code:0,visibility:12400,time:'2026-11-30T10:00'}});
    };
    const meteo = await weatherPayload({boy:{city:'河北-邯郸',coords:[114.5391,36.6256]}}, new URLSearchParams(), null);
    assert.equal(meteo.code, 200);
    assert.equal(meteo.data.vis, 12.4);

    globalThis.fetch = async (url) => {
      if (String(url).startsWith('https://api.open-meteo.com/')) throw new Error('upstream unavailable');
      return Response.json({properties:{timeseries:[{time:'2026-11-30T10:00:00Z',data:{instant:{details:{air_temperature:9,relative_humidity:60,visibility:8000}},next_1_hours:{summary:{symbol_code:'clearsky_day'}}}}]}});
    };
    const metno = await weatherPayload({boy:{city:'河北-邯郸',coords:[114.5391,36.6256]}}, new URLSearchParams(), null);
    assert.equal(metno.code, 200);
    assert.equal(metno.data.vis, 8);
  } finally { globalThis.fetch = originalFetch; }
});

test('omits visibility when the provider does not report it', async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => Response.json({current:{temperature_2m:12,time:'2026-11-30T10:00'}});
  try {
    const result = await weatherPayload({boy:{city:'河北-邯郸',coords:[114.5391,36.6256]}}, new URLSearchParams(), null);
    assert.equal(result.code, 200);
    assert.equal(result.data.vis, null);
  } finally { globalThis.fetch = originalFetch; }
});

test('couple weather uses canonical snapshot location', async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (url) => {
    assert.match(String(url), /longitude=114.5391&latitude=36.6256/);
    return Response.json({current:{temperature_2m:12,time:'2026-11-30T10:00'}});
  };
  try {
    const result = await weatherPayload({boy:{city:'河北-邯郸',coords:[114.5391,36.6256]}}, new URLSearchParams(), null);
    assert.equal(result.code, 200);
    assert.equal(result.data.city, '河北-邯郸');
  } finally { globalThis.fetch = originalFetch; }
});
