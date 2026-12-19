import assert from 'node:assert/strict';
import test from 'node:test';
import {renderToStaticMarkup} from 'react-dom/server';
import {MEDIA_CATALOG} from '../utils/mediaCatalog';
import {VideoPlayerModal} from './VideoPlayerModal';

function renderPlayer(streamUrl?: string) {
  return renderToStaticMarkup(
    <VideoPlayerModal
      item={{...MEDIA_CATALOG[0], isLive: false, streamUrl}}
      upNext={[]}
      isSaved={false}
      onClose={() => {}}
      onSelectVideo={() => {}}
      onToggleSave={() => {}}
      onOpenShare={() => {}}
      embedded
    />,
  );
}

test('a title without a stream starts paused and is identified as a still preview', () => {
  const html = renderPlayer();
  assert.doesNotMatch(html, /<video\b|aria-label="Tạm dừng"/);
  assert.match(html, /aria-label="Phát"/);
  assert.match(html, /Bản xem trước tĩnh · Chưa có nguồn video/);
});

test('a playable title starts with video and does not show the still preview notice', () => {
  const html = renderPlayer('https://video.example.test/clip.mp4');
  assert.match(html, /<video\b/);
  assert.match(html, /aria-label="Tạm dừng"/);
  assert.doesNotMatch(html, /Bản xem trước tĩnh · Chưa có nguồn video/);
});
