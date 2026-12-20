import assert from 'node:assert/strict';

const BASE = process.env.API_BASE || 'http://127.0.0.1:3000';

async function run() {
  console.log(`Testing Music Top 10 API at ${BASE}...`);

  // 1. Health
  {
    const res = await fetch(`${BASE}/api/health`);
    assert.equal(res.status, 200, 'health should return 200');
    const json = await res.json();
    assert.equal(json.ok, true);
    console.log('✅ /api/health OK');
  }

  // 2. Search
  let sampleCoverUrl = '';
  {
    const res = await fetch(`${BASE}/api/search?q=${encodeURIComponent('周杰伦')}`);
    assert.equal(res.status, 200, 'search should return 200');
    const json = await res.json();
    assert.ok(Array.isArray(json.tracks), 'tracks should be an array');
    console.log(`✅ /api/search?q=周杰伦 returned ${json.tracks.length} tracks`);
    if (json.tracks.length > 0) {
      sampleCoverUrl = json.tracks.find((t) => t.coverUrl?.includes('mzstatic.com'))?.coverUrl || json.tracks[0].coverUrl || '';
      const withPreview = json.tracks.filter((t) => Boolean(t.previewUrl)).length;
      console.log(`   - with coverUrl: ${json.tracks.filter((t) => t.coverUrl).length}, with previewUrl: ${withPreview}`);
    }
  }

  // 3. Playlist import invalid URL -> 400
  {
    const res = await fetch(`${BASE}/api/playlist/import`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ input: 'not a valid link at all' }),
    });
    assert.equal(res.status, 400, 'invalid playlist link should return 400');
    console.log('✅ /api/playlist/import invalid URL properly returns 400');
  }

  // 4. Playlist import unsupported domain -> 400
  {
    const res = await fetch(`${BASE}/api/playlist/import`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ input: 'https://example.com/playlist/123' }),
    });
    assert.equal(res.status, 400, 'unsupported domain should return 400');
    console.log('✅ /api/playlist/import unsupported domain properly returns 400');
  }

  // 5. SSRF protection on proxy
  {
    const res = await fetch(`${BASE}/api/proxy/image?url=${encodeURIComponent('http://127.0.0.1:8080/secret')}`);
    assert.equal(res.status, 403, 'proxy should reject loopback IP with 403');
    const res2 = await fetch(`${BASE}/api/proxy/image?url=${encodeURIComponent('https://evil.example.com/x.jpg')}`);
    assert.equal(res2.status, 403, 'proxy should reject non-allowlisted domain with 403');
    console.log('✅ /api/proxy/image SSRF allowlist rejects forbidden hosts (403)');
  }

  // 6. Valid image proxy CORS header
  if (sampleCoverUrl) {
    const res = await fetch(`${BASE}/api/proxy/image?url=${encodeURIComponent(sampleCoverUrl)}`);
    assert.equal(res.status, 200, `valid cover proxy returned ${res.status}`);
    assert.equal(res.headers.get('access-control-allow-origin'), '*', 'proxy must set CORS wildcard');
    console.log(`✅ /api/proxy/image valid CDN returned 200 with CORS (${res.headers.get('content-type')})`);
  } else {
    console.log('⚠️ Skipping live image proxy test (no sample coverUrl from search)');
  }

  // 7. Report save, sanitization, paletteVersion & hydrate=1 cache-control roundtrip
  {
    const fakeTracks = Array.from({ length: 10 }, (_, i) => ({
      id: `verify-${i + 1}`,
      rank: i + 1,
      title: `Test Track ${i + 1}`,
      artist: `Test Artist ${i + 1}`,
      coverUrl: i === 0 ? 'javascript:alert(1)' : sampleCoverUrl || '',
      previewUrl: i === 0 ? 'blob:http://127.0.0.1/temp' : undefined,
      sourcePlatform: 'itunes',
      palette: ['#0a0a0c', '#112233', '#445566', '#778899'],
      paletteVersion: 3,
    }));

    const postRes = await fetch(`${BASE}/api/reports`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        year: 2026,
        curatorName: 'API Verifier',
        stageMode: 'story-cinema',
        tracks: fakeTracks,
      }),
    });
    assert.equal(postRes.status, 201, 'POST /api/reports should return 201');
    const postJson = await postRes.json();
    assert.ok(postJson.id, 'response should include short id');

    const getRes = await fetch(`${BASE}/api/reports/${postJson.id}`);
    assert.equal(getRes.status, 200, 'GET /api/reports/:id should return 200');
    assert.equal(
      getRes.headers.get('cache-control'),
      'public, max-age=300',
      'normal GET /api/reports/:id must remain cacheable',
    );
    const getJson = await getRes.json();
    assert.equal(getJson.report.tracks.length, 10, 'retrieved report should have 10 tracks');
    assert.equal(getJson.report.curatorName, 'API Verifier');
    assert.equal(getJson.report.tracks[0].paletteVersion, 3, 'paletteVersion must be preserved');
    assert.equal(getJson.report.tracks[0].coverUrl, '', 'javascript: coverUrl must be stripped');
    assert.equal(getJson.report.tracks[0].previewUrl, undefined, 'blob: previewUrl must be stripped');
    console.log(`✅ /api/reports roundtrip + sanitization + paletteVersion OK (id=${postJson.id})`);

    const hydrateRes = await fetch(`${BASE}/api/reports/${postJson.id}?hydrate=1`);
    assert.equal(hydrateRes.status, 200, 'GET /api/reports/:id?hydrate=1 should return 200');
    assert.equal(
      hydrateRes.headers.get('cache-control'),
      'no-store',
      'hydrate GET must return Cache-Control: no-store',
    );
    console.log('✅ /api/reports/:id?hydrate=1 returns 200 with Cache-Control: no-store');
  }

  // 8. Audio resolve regression checks (status field + strict artist guard + album lookup)
  {
    const res = await fetch(`${BASE}/api/audio/resolve`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        tracks: [
          { id: 't1', title: 'Pink + White', artist: 'Frank Ocean', sourcePlatform: 'itunes' },
          { id: 't2', title: 'No Broke Boys', artist: 'Disco Lines / Tinashe', sourcePlatform: 'netease' },
          { id: 't3', title: 'oh yeah?', artist: 'Steve Lacy', album: 'Oh Yeah?', sourcePlatform: 'itunes' },
        ],
      }),
    });
    assert.equal(res.status, 200);
    const json = await res.json();
    assert.equal(json.results?.length, 3, 'resolve should return one entry per track');
    for (const item of json.results) {
      assert.ok(
        ['matched', 'not_found', 'error'].includes(item.status),
        `unexpected resolve status: ${item.status}`,
      );
    }
    const brokeBoys = json.results.find((r) => r.id === 't2');
    assert.notEqual(
      brokeBoys?.status === 'matched' && brokeBoys?.coverUrl?.includes('cover'),
      true,
      'No Broke Boys should not blindly mismatch wrong-artist covers',
    );
    const ohYeah = json.results.find((r) => r.id === 't3');
    console.log(
      `✅ /api/audio/resolve regression OK (Pink+White: ${json.results[0].status}, No Broke Boys: ${brokeBoys.status}, oh yeah?: ${ohYeah.status})`,
    );
  }

  // 9. Production static & stale-chunk recovery checks (prod server only)
  {
    const favRes = await fetch(`${BASE}/favicon.svg`);
    assert.equal(favRes.status, 200, 'favicon.svg should return 200');
    assert.match(favRes.headers.get('content-type') || '', /image\/svg\+xml/);

    const staleRes = await fetch(`${BASE}/assets/CreatorStudio-stale-verify.js`);
    assert.equal(staleRes.status, 200, 'missing /assets/*.js should return recovery module');
    assert.equal(staleRes.headers.get('cache-control'), 'no-store');
    const staleBody = await staleRes.text();
    assert.ok(
      staleBody.includes('music-top10:chunk-reload-at'),
      'stale chunk recovery script should include reload cooldown key',
    );

    const missCssRes = await fetch(`${BASE}/assets/missing-verify.css`);
    assert.equal(missCssRes.status, 404, 'missing non-JS asset should return 404');
    console.log('✅ Static favicon, stale-chunk recovery module & missing asset 404 OK');
  }

  console.log('\n🎉 All automated API verification checks passed!');
}

run().catch((err) => {
  console.error('❌ Verification failed:', err);
  process.exit(1);
});
