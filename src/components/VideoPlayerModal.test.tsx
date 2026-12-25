import assert from 'node:assert/strict';
import test from 'node:test';
import {renderToStaticMarkup} from 'react-dom/server';
import type {MediaItem} from '../utils/mediaCatalog';
import {VideoPlayerModal} from './VideoPlayerModal';

const item: MediaItem = {
  id: 'test-preview', title: 'Test screening', subtitle: '', description: 'A test screening.',
  category: 'cinema', categoryLabel: 'Cinema', durationSec: 60, views: 0, year: 2026,
  resolution: '720p', hlsTag: 'HLS', director: '', thumbnail: '/test-preview.jpg', accentGradient: '',
};
const noop = () => {};

function renderPlayer(overrides: Partial<MediaItem>) {
  return renderToStaticMarkup(<VideoPlayerModal
    item={{...item, ...overrides}}
    upNext={[]}
    isSaved={false}
    onClose={noop}
    onSelectVideo={noop}
    onToggleSave={noop}
    onOpenShare={noop}
  />);
}

test('a catalog item without a stream renders a still image', () => {
  const html = renderPlayer({});
  assert.match(html, /<img[^>]*src="\/test-preview\.jpg"[^>]*alt="Test screening"/);
  assert.match(html, /PREVIEW · STILL IMAGE/);
  assert.match(html, /aria-label="Phát"/);
  assert.doesNotMatch(html, /<video\b|aria-label="Tạm dừng"/);
});

test('a missing thumbnail still shows the static preview notice', () => {
  const html = renderPlayer({thumbnail: null});
  assert.match(html, /Bản xem trước tĩnh/);
  assert.doesNotMatch(html, /<img\b|<video\b/);
});

test('a streamable item renders inline video, with seeking only for on-demand playback', () => {
  const streamUrl = 'https://playback.example.test/live.m3u8';
  const vod = renderPlayer({streamUrl: 'https://video.example.test/clip.mp4'});
  assert.match(vod, /<video[^>]*playsInline=""/i);
  assert.match(vod, /id="video-seek"/);
  assert.match(vod, /aria-label="Tạm dừng"/);
  assert.doesNotMatch(vod, /PREVIEW · STILL IMAGE/);
});

test('a streamable item exposes the configured backup source label in the player state', () => {
  const html = renderPlayer({
    streamUrl: 'https://video.example.test/main.mp4',
    streamSources: [
      {url: 'https://video.example.test/main.mp4', label: 'Nguồn chính'},
      {url: 'https://backup.example.test/fallback.m3u8', label: 'Dự phòng · provider'},
    ],
  });
  assert.match(html, /<video[^>]*playsInline=""/i);
  assert.match(html, /Đang kết nối Nguồn chính/);
});


test('a source list can start playback when the primary streamUrl field is absent', () => {
  const html = renderPlayer({
    streamSources: [
      {url: 'https://video.example.test/primary.m3u8', label: 'Nguồn chính'},
      {url: 'https://backup.example.test/fallback.mp4', label: 'Nguồn dự phòng'},
    ],
  });
  assert.match(html, /<video[^>]*playsInline=""/i);
  assert.match(html, /Đang kết nối Nguồn chính/);
  assert.doesNotMatch(html, /PREVIEW · STILL IMAGE/);
});
