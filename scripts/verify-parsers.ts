import assert from 'node:assert/strict';
import { extractApplePlaylistId, parseApplePlaylistHtml } from '../server/providers/applemusic.js';
import { extractNeteasePlaylistId } from '../server/providers/netease.js';
import { extractQQPlaylistId } from '../server/providers/qqmusic.js';
import { extractFirstUrl } from '../server/providers/urlUtils.js';
import { isAllowedMediaUrl } from '../server/proxy.js';

// URL extraction from pasted app share text
assert.equal(
  extractFirstUrl('分享歌单《深夜emo》: https://y.music.163.com/m/playlist?id=123456789&userid=1 (来自网易云音乐)'),
  'https://y.music.163.com/m/playlist?id=123456789&userid=1',
);
assert.equal(extractNeteasePlaylistId('https://music.163.com/#/playlist?id=987654321'), '987654321');
assert.equal(extractNeteasePlaylistId('https://music.163.com/playlist/555666'), '555666');
assert.equal(extractQQPlaylistId('https://y.qq.com/n/ryqq/playlist/7788990011'), '7788990011');
assert.equal(extractQQPlaylistId('https://i.y.qq.com/n2/m/share/details/taoge.html?id=1122334455'), '1122334455');
assert.equal(
  extractApplePlaylistId('https://music.apple.com/cn/playlist/2026-top/pl.u-DdAN8eBFa1234'),
  'pl.u-DdAN8eBFa1234',
);

// Apple Music serialized-server-data parser fixture
const mockAppleHtml = `
<html><head>
<meta property="og:title" content="2026 Favorites - Apple Music" />
<meta property="og:image" content="https://is1-ssl.mzstatic.com/image/thumb/100x100bb.jpg" />
</head><body>
<script type="application/json" id="serialized-server-data">
{"data":[{"sections":[{"items":[
  {
    "title": "Pink + White",
    "contentDescriptor": {"kind": "song", "url": "https://music.apple.com/song/123", "identifiers": {"storeAdamID": "123"}},
    "subtitleLinks": [{"title": "Frank Ocean"}],
    "tertiaryLinks": [{"title": "Blonde"}],
    "artwork": {"dictionary": {"url": "https://is1-ssl.mzstatic.com/image/thumb/{w}x{h}bb.{f}"}},
    "playAction": {"previewUrl": "https://audio-ssl.itunes.apple.com/sample.m4a"}
  }
]}]}]}
</script>
</body></html>
`;
const parsed = parseApplePlaylistHtml(mockAppleHtml, 'https://music.apple.com/us/playlist/test/pl.u-abc');
assert.equal(parsed.playlistName, '2026 Favorites');
assert.equal(parsed.tracks.length, 1);
assert.equal(parsed.tracks[0].title, 'Pink + White');
assert.equal(parsed.tracks[0].artist, 'Frank Ocean');
assert.equal(parsed.tracks[0].coverUrl, 'https://is1-ssl.mzstatic.com/image/thumb/600x600bb.jpg');
assert.equal(parsed.tracks[0].previewUrl, 'https://audio-ssl.itunes.apple.com/sample.m4a');

// SSRF / Media proxy allowlist
assert.ok(isAllowedMediaUrl('https://is1-ssl.mzstatic.com/image/thumb/a.jpg'));
assert.ok(isAllowedMediaUrl('https://p1.music.126.net/abc/123.jpg'));
assert.ok(isAllowedMediaUrl('https://y.gtimg.cn/music/photo_new/T002R500x500M000abc.jpg'));
assert.equal(isAllowedMediaUrl('http://127.0.0.1:3000/api/health'), null);
assert.equal(isAllowedMediaUrl('http://localhost/secret'), null);
assert.equal(isAllowedMediaUrl('https://evil.example.com/music.jpg'), null);

console.log('✅ All parser & allowlist unit assertions passed!');
