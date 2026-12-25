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

  // 5. SSRF protection on proxy (loopback, non-allowlisted domain, non-standard port, credentials)
  {
    const res = await fetch(`${BASE}/api/proxy/image?url=${encodeURIComponent('http://127.0.0.1:8080/secret')}`);
    assert.equal(res.status, 403, 'proxy should reject loopback IP with 403');
    const res2 = await fetch(`${BASE}/api/proxy/image?url=${encodeURIComponent('https://evil.example.com/x.jpg')}`);
    assert.equal(res2.status, 403, 'proxy should reject non-allowlisted domain with 403');
    const res3 = await fetch(`${BASE}/api/proxy/image?url=${encodeURIComponent('http://music.126.net:8080/a.jpg')}`);
    assert.equal(res3.status, 403, 'proxy should reject non-standard port with 403');
    const res4 = await fetch(`${BASE}/api/proxy/image?url=${encodeURIComponent('https://user:pass@music.126.net/a.jpg')}`);
    assert.equal(res4.status, 403, 'proxy should reject URL credentials with 403');
    console.log('✅ /api/proxy/image SSRF allowlist rejects forbidden hosts, ports & credentials (403)');
  }

  // 5b. Playlist import SSRF port/credential rejection & real body size limits
  {
    const portRes = await fetch(`${BASE}/api/playlist/import`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ input: 'https://music.163.com:8443/playlist?id=123' }),
    });
    assert.equal(portRes.status, 400, 'playlist import should reject non-standard port with 400');

    const credRes = await fetch(`${BASE}/api/playlist/import`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ input: 'https://user:pass@music.163.com/playlist?id=123' }),
    });
    assert.equal(credRes.status, 400, 'playlist import should reject URL credentials with 400');

    const bigImport = await fetch(`${BASE}/api/playlist/import`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ input: 'x'.repeat(18 * 1024) }),
    });
    assert.equal(bigImport.status, 413, 'playlist import >16KB should return 413');

    const bigResolve = await fetch(`${BASE}/api/audio/resolve`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ tracks: [{ title: 'x'.repeat(70 * 1024) }] }),
    });
    assert.equal(bigResolve.status, 413, 'audio resolve >64KB should return 413');
    console.log('✅ SSRF port/credential guards & JSON body size limits (413) OK');
  }

  // 5c. CORS tightening
  {
    const evilCors = await fetch(`${BASE}/api/search?q=test`, {
      headers: { Origin: 'https://evil.example.com' },
    });
    assert.equal(
      evilCors.headers.get('access-control-allow-origin'),
      null,
      'untrusted origin must not receive Access-Control-Allow-Origin',
    );
    const trustedCors = await fetch(`${BASE}/api/search?q=test`, {
      headers: { Origin: 'https://yearintop10.site' },
    });
    assert.equal(
      trustedCors.headers.get('access-control-allow-origin'),
      'https://yearintop10.site',
      'trusted origin should receive matching Access-Control-Allow-Origin',
    );
    console.log('✅ API CORS tightening OK (blocks evil origin, allows yearintop10.site)');
  }

  // 6. Valid image proxy CORS, CSP, Cache-Control & ETag/304
  if (sampleCoverUrl) {
    const res = await fetch(`${BASE}/api/proxy/image?url=${encodeURIComponent(sampleCoverUrl)}`);
    assert.equal(res.status, 200, `valid cover proxy returned ${res.status}`);
    assert.equal(res.headers.get('access-control-allow-origin'), '*', 'proxy must set CORS wildcard');
    assert.equal(
      res.headers.get('content-security-policy'),
      "default-src 'none'; sandbox",
      'proxy must preserve strict sandbox CSP',
    );
    assert.equal(
      res.headers.get('cache-control'),
      'public, max-age=604800, immutable',
      'proxy image should be immutably cached for 7 days',
    );
    const etag = res.headers.get('etag');
    assert.ok(etag, 'proxy image should return ETag');
    const notMod = await fetch(`${BASE}/api/proxy/image?url=${encodeURIComponent(sampleCoverUrl)}`, {
      headers: { 'If-None-Match': etag },
    });
    assert.equal(notMod.status, 304, 'proxy image should return 304 for matching ETag');
    console.log(`✅ /api/proxy/image valid CDN returned 200 + CORS + CSP + ETag/304 (${res.headers.get('content-type')})`);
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

  // 9. Production static, security headers, Brotli/ETag-304 & stale-chunk recovery checks (prod server only)
  {
    const homeRes = await fetch(`${BASE}/`, {
      headers: { 'Accept-Encoding': 'br, gzip' },
    });
    assert.equal(homeRes.status, 200, '/ should return 200');
    assert.equal(homeRes.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(homeRes.headers.get('referrer-policy'), 'strict-origin-when-cross-origin');
    assert.equal(homeRes.headers.get('x-frame-options'), 'SAMEORIGIN');
    assert.ok(homeRes.headers.get('permissions-policy'), 'Permissions-Policy should be present');
    assert.equal(homeRes.headers.get('cross-origin-opener-policy'), 'same-origin');
    const csp = homeRes.headers.get('content-security-policy') || '';
    assert.ok(csp.includes("script-src 'self'"), `CSP should include script-src 'self', got: ${csp}`);
    assert.equal(homeRes.headers.get('strict-transport-security'), null, 'HSTS should be absent on plain HTTP');
    assert.equal(homeRes.headers.get('content-encoding'), 'br', '/ should serve Brotli when accepted');
    assert.match(homeRes.headers.get('vary') || '', /accept-encoding/i, '/ should set Vary: Accept-Encoding');
    const homeEtag = homeRes.headers.get('etag');
    assert.ok(homeEtag, '/ should return ETag');
    const homeHtml = await homeRes.text();
    assert.ok(
      !homeHtml.includes('fonts.googleapis.com'),
      'index.html must not contain render-blocking fonts.googleapis.com link',
    );
    const home304 = await fetch(`${BASE}/`, {
      headers: { 'If-None-Match': homeEtag },
    });
    assert.equal(home304.status, 304, '/ should return 304 for matching ETag');

    const hstsRes = await fetch(`${BASE}/`, {
      headers: { 'X-Forwarded-Proto': 'https' },
    });
    assert.ok(
      (hstsRes.headers.get('strict-transport-security') || '').includes('max-age='),
      'HSTS should be set when X-Forwarded-Proto is https',
    );

    const favRes = await fetch(`${BASE}/favicon.svg`, {
      headers: { 'Accept-Encoding': 'br, gzip' },
    });
    assert.equal(favRes.status, 200, 'favicon.svg should return 200');
    assert.match(favRes.headers.get('content-type') || '', /image\/svg\+xml/);
    const favEtag = favRes.headers.get('etag');
    assert.ok(favEtag, 'favicon.svg should return ETag');
    const fav304 = await fetch(`${BASE}/favicon.svg`, {
      headers: { 'If-None-Match': favEtag },
    });
    assert.equal(fav304.status, 304, 'favicon.svg should return 304 for matching ETag');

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
    console.log('✅ Security headers, CSP, HSTS, Brotli, ETag/304, non-blocking index.html & stale-chunk recovery OK');
  }

  console.log('\n🎉 All automated API verification checks passed!');
}

run().catch((err) => {
  console.error('❌ Verification failed:', err);
  process.exit(1);
});
