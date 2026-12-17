import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  extractM3uGroups,
  filterM3uChannels,
  formatM3uGroupLabel,
  parseM3uPlaylist,
} from './m3uParser';

const SAMPLE_M3U = `#EXTM3U x-tvg-url=""
#EXTINF:-1 tvg-id="Red Bull TV" tvg-name="Red Bull TV" tvg-logo="https://example.com/rb.webp" group-title="体育",Red Bull TV
https://rbmn-live.akamaized.net/hls/live/590964/BoRB-AT/master.m3u8
#EXTINF:-1 tvg-id="都江堰·瑞喜、乔怡A" tvg-name="都江堰·瑞喜,乔怡A" tvg-logo="https://example.com/panda.webp" group-title="iPanda",都江堰·瑞喜,乔怡A
https://gcwbndali.v.myalicdn.com/gcwbnd/xiongmao12_2/index.m3u8
#EXTINF:-1 tvg-id="Duplicate" tvg-name="Duplicate" group-title="体育",Duplicate Red Bull
https://rbmn-live.akamaized.net/hls/live/590964/BoRB-AT/master.m3u8
#EXTINF:-1 tvg-id="公视高清" tvg-name="公视高清" group-title="台湾",公视高清
http://211.72.174.95:8116/0.ts
`;

test('parseM3uPlaylist parses attributes, handles commas inside quotes, and deduplicates URLs', () => {
  const parsed = parseM3uPlaylist(SAMPLE_M3U);
  assert.equal(parsed.length, 3);
  assert.equal(parsed[0].name, 'Red Bull TV');
  assert.equal(parsed[0].group, '体育');
  assert.equal(parsed[0].groupLabel, 'Thể thao');
  assert.equal(parsed[0].protocol, 'HLS');
  assert.equal(parsed[0].isHttps, true);

  assert.equal(parsed[1].name, '都江堰·瑞喜,乔怡A');
  assert.equal(parsed[1].groupLabel, 'iPanda · Gấu trúc');

  assert.equal(parsed[2].protocol, 'TS');
  assert.equal(parsed[2].isHttps, false);
});

test('extractM3uGroups counts channels per group and filterM3uChannels filters cleanly', () => {
  const parsed = parseM3uPlaylist(SAMPLE_M3U);
  const groups = extractM3uGroups(parsed);
  assert.equal(groups.length, 3);
  assert.deepEqual(groups[0], {id: '体育', label: 'Thể thao', count: 1});

  const sports = filterM3uChannels(parsed, {group: '体育', query: ''});
  assert.equal(sports.length, 1);
  assert.equal(sports[0].name, 'Red Bull TV');

  const httpsOnly = filterM3uChannels(parsed, {group: 'all', query: '', httpsOnly: true});
  assert.equal(httpsOnly.length, 2);

  assert.equal(formatM3uGroupLabel('国际'), 'Tin tức quốc tế');
});

test('parses workspace playlist_cd52d4d2.m3u cleanly', () => {
  const playlistPath = path.resolve(process.cwd(), 'public/assets/aistudio/playlist_cd52d4d2.m3u');
  const raw = fs.readFileSync(playlistPath, 'utf8');
  const parsed = parseM3uPlaylist(raw);
  assert.ok(parsed.length > 150);
  assert.ok(parsed.some((c) => c.name === 'World Poker Tour'));
  assert.ok(parsed.some((c) => c.name === 'France 24 English'));
});
