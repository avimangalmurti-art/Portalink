import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';
import ts from 'typescript';
import { sourceModule } from './helpers/source-module.mjs';

const PROFILE = '11111111-1111-4111-8111-111111111111';
const CATEGORY = '22222222-2222-4222-8222-222222222222';
const HIDDEN_CATEGORY = '33333333-3333-4333-8333-333333333333';
const CHILD_CATEGORY = '44444444-4444-4444-8444-444444444444';
const HASH = 'a'.repeat(64);
const source = ts.createSourceFile('contentReaders.ts', readFileSync(new URL('../src/services/supabase/contentReaders.ts', import.meta.url), 'utf8'), ts.ScriptTarget.Latest, true);
const fn = name => source.statements.find(node => ts.isFunctionDeclaration(node) && node.name?.text === name).getText(source);
const service = source.statements.flatMap(node => ts.isVariableStatement(node) ? [...node.declarationList.declarations] : [])
  .find(node => node.name.getText(source) === 'supabaseProfileReadService').getText(source);
const plain = value => JSON.parse(JSON.stringify(value));
const tick = async () => { for (let index = 0; index < 20; index++) await Promise.resolve(); };
const manifest = (id, bucket = 'project-covers') => ({ version: 1, bucket, frameBaked: true, sourceKey: HASH, sourceAttachmentId: `${id}-cover`,
  variants: [200, 400, 800].map(size => ({ size, path: `${PROFILE}/${id}/${HASH}/${size}.webp`, width: size / 2, height: size })) });
const project = (id, extra = {}) => ({ id, profile_id: PROFILE, category_id: CATEGORY, title: id, summary: 'Project description',
  published_at: '2026-10-01T00:00:00Z', made_on: '2026-09-01', position: 0, is_hidden: false, is_pinned: false,
  design: { typefaceId: 'inter', tags: ['design'] }, cover_thumbnail: null, page_count: 300, ...extra });
const attachment = (projectId, id, extra = {}) => ({ project_id: projectId, id, kind: 'document', file_name: `${id}.pdf`,
  display_name: id, extension: 'pdf', mime_type: 'application/pdf', size_bytes: 100, type_label: 'PDF', storage_path: `${id}.pdf`,
  status: 'ready', is_cover: true, position: 0, metadata: { multipart: { version: 1 }, pageCount: 300, coverPageNumber: 7,
    renderedPages: Array.from({ length: 300 }, (_, index) => ({ index, withinDocumentIndex: index + 1, attachmentId: id,
      storagePath: `${id}-page-${index + 1}.png`, width: 600, height: 800, aspectRatio: .75 })) }, ...extra });

function harness({ projects = [project('bitmap', { cover_thumbnail: manifest('bitmap') }), project('legacy')], attachments,
  accountId = 'owner', profile = {}, readable = true, errors = {}, gates = {}, multipartUnavailable = false, featured = new Map(),
  extraCategories = [], portalParents = [], sharedBundle = false,
} = {}) {
  const queries = [], signing = [], multipart = [], rangeOpens = [];
  const rows = {
    profiles: readable ? [{ id: PROFILE, account_id: 'owner', name: 'Creator Name', handle: 'creator', headline: 'Bio', location: 'City',
      avatar_url: 'avatar.jpg', nav_heading: 'Portals', stats: [{ label: 'Projects', value: '2' }], social_links: { instagram: 'https://example.com' },
      links: [{ label: 'Website', href: 'https://example.com' }], is_private: false, show_journey: true, project_grid_columns: 7,
      public_appearance: { accentColor: '#000000', systemGray: 'gray6', mode: 'auto' }, then_now: { then: 'legacy', now: 'bitmap' }, ...profile }] : [],
    portfolio_categories: [{ id: CATEGORY, profile_id: PROFILE, label: 'Design', icon_name: 'palette', format: 'grid', blurb: 'Work', position: 0, is_hidden: false },
      { id: HIDDEN_CATEGORY, profile_id: PROFILE, label: 'Hidden', icon_name: 'lock', format: 'grid', blurb: '', position: 1, is_hidden: true },
      ...extraCategories],
    projects,
    project_attachments: attachments ?? projects.flatMap(row => [attachment(row.id, `${row.id}-cover`),
      attachment(row.id, `${row.id}-other`, { kind: 'video', is_cover: false, position: 1, metadata: { multipart: { version: 1 } } })]),
    profile_journey_pairs: [{ profile_id: PROFILE, pair: { then: 'bitmap', now: 'legacy' } }],
    portal_hierarchy: portalParents,
  };
  const client = {
    auth: { getSession: async () => ({ data: { session: accountId ? { user: { id: accountId } } : null }, error: null }) },
    from(table) {
      const filters = [], orders = [], record = { table, columns: '*', inputs: [] };
      let range;
      const builder = {
        select(columns) { record.columns = columns; return builder; },
        eq(key, value) { filters.push(row => row[key] === value); record.inputs.push({ key, value }); return builder; },
        in(key, values) { filters.push(row => values.includes(row[key])); record.inputs.push({ key, values: [...values] }); return builder; },
        order(key, options) { orders.push({ key, ascending: options?.ascending !== false }); return builder; },
        range(start, end) { range = [start, end + 1]; return builder; },
        then(resolve, reject) {
          queries.push(record);
          let data = rows[table].filter(row => filters.every(filter => filter(row)));
          for (const { key, ascending } of [...orders].reverse()) data = [...data].sort((a, b) => {
            const compared = typeof a[key] === 'number' ? a[key] - b[key] : String(a[key]).localeCompare(String(b[key]));
            return ascending ? compared : -compared;
          });
          if (range) data = data.slice(...range);
          if (table === 'project_attachments' && record.columns !== '*') {
            data = data.map(row => Object.fromEntries(record.columns.split(',').map(key => [key, row[key]])));
          }
          return Promise.resolve(gates[table]).then(() => ({ data, error: errors[table] ?? null })).then(resolve, reject);
        },
      };
      return builder;
    },
  };
  const covers = sourceModule('src/services/supabase/coverThumbnailReads.ts', {
    '../../features/media/publicMediaUrl': { publicCoverUrl: path => `/media/covers/${path}` },
  });
  const hierarchy = sourceModule('src/services/supabase/portalHierarchy.ts', {
    './client': { requireSupabase: () => client },
  });
  const exports = {};
  const functions = ['deriveInitials', 'asStringRecord', 'asStats', 'asLinks', 'renderedPagePaths', 'asMetadata', 'asDesign',
    'throwProfileError', 'signedUrls', 'hydrateProjects', 'loadProfiles'].map(fn).join('\n');
  vm.runInNewContext(ts.transpileModule(`${functions}\nconst ${service};\nexports.service=supabaseProfileReadService;`, {
    compilerOptions: { target: ts.ScriptTarget.ES2022 },
  }).outputText, {
    exports, requireSupabase: () => client,
    readBlockedProfileIds: async () => new Set(), assertProfileBlockReadCurrent() {},
    ...sourceModule('src/features/publishing/firstProject.ts'), ...sourceModule('src/features/journey/journey.ts'),
    ...sourceModule('src/features/profile/bannerFraming.ts'),
    ...sourceModule('src/features/employer/employer.ts'), ...covers, ...hierarchy,
    PROJECT_MEDIA_BUCKET: 'project-media', MAX_PAGES_PER_ROW: 8, MIN_PAGES_PER_ROW: 1,
    ProfileServiceError: class extends Error { constructor(code, message) { super(message); this.code = code; } },
    signedMediaUrls: async (_bucket, paths) => {
      if (paths.length) signing.push([...paths]);
      return new Map(paths.map(path => [path, `signed:${path}`]));
    },
    readMultipartSpec: value => value,
    multipartSource: async path => {
      multipart.push(path);
      if (multipartUnavailable) throw new Error('No service worker');
      return `multipart:${path}`;
    },
    multipartPdfRangeReader: path => async () => {
      rangeOpens.push(path);
      return { length: 100, read: async () => new Uint8Array() };
    },
    readVideoPlayback: () => undefined,
    resolveStoredMediaKind: kind => kind,
    normalizeProjectCoverFrame: value => value,
    normalizePublicAppearance: value => value,
    normalizeProjectGridColumns: value => value,
    deriveProjectRelevance: () => ({}),
    readSharedProfileBundle: async () => sharedBundle ? {
      status: 'available', bundle: { profile: rows.profiles[0],
        categories: rows.portfolio_categories.filter(category => !category.is_hidden),
        projects, attachments: rows.project_attachments },
    } : { status: 'unsupported' },
    readFeaturedPortals: async () => featured,
  });
  return { ...exports, queries, signing, multipart, rangeOpens };
}

test('bitmap overview reads only selected cover type hints while keeping identity/counts/order and originals lazy', async () => {
  const projects = [project('first', { cover_thumbnail: manifest('first'), position: -1 }),
    project('second', { cover_thumbnail: manifest('second'), position: -2 })];
  const h = harness({ projects });
  const profile = await h.service.getProfileOverview(PROFILE);
  assert.equal(profile.name, 'Creator Name');
  assert.equal(profile.handle, '@creator');
  assert.equal(profile.location, 'City');
  assert.equal(profile.projectGridColumns, 7);
  assert.equal(profile.projects.length, 2);
  assert.deepEqual(Array.from(profile.projects, row => row.id), ['second', 'first']);
  assert.ok(profile.projects.every(row => row.cover.endsWith('/800.webp') && row.attachments.length === 0));
  const hints = h.queries.filter(query => query.table === 'project_attachments');
  assert.equal(hints.length, 1);
  assert.equal(hints[0].columns, 'id,project_id,kind');
  assert.deepEqual(hints[0].inputs, [{ key: 'id', values: ['first-cover', 'second-cover'] },
    { key: 'project_id', values: ['first', 'second'] }]);
  assert.equal(h.signing.length, 0);
  assert.equal(h.multipart.length, 0);
});

test('owner, member and anonymous profile readers receive the same saved banner from direct and public bundle reads', async () => {
  const url = 'https://configured.example/storage/v1/object/public/avatars/account/revision-banner.webp';
  for (const accountId of ['owner', 'member', null]) {
    for (const banner_url of [url, null, undefined]) {
      const h = harness({ accountId, profile: { banner_url }, projects: [], attachments: [], sharedBundle: true });
      const direct = await h.service.getProfileOverview(PROFILE);
      const shared = await h.service.getSharedProfile(PROFILE);
      assert.equal(direct.bannerUrl, banner_url ?? null);
      assert.equal(shared.bannerUrl, direct.bannerUrl);
      assert.equal(shared.account_id, undefined);
      assert.equal(h.signing.length, 0);
    }
  }
  const fallback = harness({ accountId: null, profile: { banner_url: url }, projects: [], attachments: [] });
  assert.equal((await fallback.service.getSharedProfile(PROFILE)).bannerUrl, url);
});

test('owner, member and anonymous readers apply identical source-bound framing through every read path', async () => {
  const sourceUrl = 'https://configured.example/original-banner.gif', position = { x: 0.1, y: 0.9, zoom: 2.5 };
  for (const accountId of ['owner', 'member', null]) {
    for (const sharedBundle of [true, false]) {
      for (const banner_framing of [undefined, null, { sourceUrl, ...position },
        { sourceUrl: 'obsolete-banner', ...position }, { sourceUrl, ...position, privateFutureKey: true },
        { sourceUrl, ...position, x: 3 }]) {
        const h = harness({ accountId, profile: { banner_url: sourceUrl, banner_framing }, projects: [], attachments: [], sharedBundle });
        const direct = await h.service.getProfile(PROFILE), shared = await h.service.getSharedProfile(PROFILE);
        const expected = banner_framing?.sourceUrl === sourceUrl && banner_framing.x === position.x && !banner_framing.privateFutureKey ? position : null;
        assert.equal(direct.bannerUrl, sourceUrl); assert.equal(shared.bannerUrl, sourceUrl);
        assert.deepEqual(plain(direct.bannerPosition), expected); assert.deepEqual(plain(shared.bannerPosition), expected);
      }
    }
  }
});

test('owner overview retains extra Portal placements while the public reader drops hidden ones', async () => {
  const projects = [project('bitmap', { cover_thumbnail: manifest('bitmap') })];
  const featured = new Map([['bitmap', [CATEGORY, HIDDEN_CATEGORY, 'foreign-portal']]]);
  const h = harness({ projects, featured });
  const owner = await h.service.getProfileOverview(PROFILE);
  assert.equal(owner.projects[0].categoryId, CATEGORY);
  assert.deepEqual(plain(owner.projects[0].additionalPortalIds), [HIDDEN_CATEGORY]);
  const publicProfile = await h.service.getSharedProfile(PROFILE);
  assert.equal(publicProfile.projects[0].categoryId, CATEGORY);
  assert.deepEqual(plain(publicProfile.projects[0].additionalPortalIds), []);
});

test('private bitmap overview signs only cover variants and does not read attachment metadata', async () => {
  const h = harness({ projects: [project('private-cover', { cover_thumbnail: manifest('private-cover', 'project-media') })], profile: { is_private: true } });
  const profile = await h.service.getProfileOverview(PROFILE);
  assert.equal(profile.isPrivate, true);
  assert.equal(profile.projects[0].cover, `signed:${manifest('private-cover', 'project-media').variants[2].path}`);
  assert.deepEqual(h.signing, [manifest('private-cover', 'project-media').variants.map(variant => variant.path)]);
  const hints = h.queries.filter(query => query.table === 'project_attachments');
  assert.equal(hints.length, 1);
  assert.equal(hints[0].columns, 'id,project_id,kind');
  assert.equal(h.multipart.length, 0);
});

test('bitmap overview discovers only its selected video/document cover type without signing or preparing any original', async () => {
  const projects = ['movie', 'photo', 'report'].map(id => project(id, { cover_thumbnail: manifest(id) }));
  const h = harness({ projects, attachments: [
    attachment('movie', 'movie-cover', { kind: 'video' }),
    attachment('photo', 'photo-cover', { kind: 'image' }),
    attachment('photo', 'other-video', { kind: 'video', is_cover: false }),
    attachment('report', 'report-cover'),
  ] });
  const profile = await h.service.getProfileOverview(PROFILE);
  assert.equal(profile.projects.find(row => row.id === 'movie').coverKind, 'video');
  assert.equal(profile.projects.find(row => row.id === 'report').coverKind, 'document');
  assert.equal(profile.projects.find(row => row.id === 'photo').coverKind, undefined);
  assert.ok(profile.projects.every(row => row.attachments.length === 0 && row.cover.endsWith('/800.webp')));
  assert.equal(h.queries.filter(query => query.table === 'project_attachments').length, 1);
  assert.equal(h.signing.length, 0);
  assert.equal(h.multipart.length, 0);
  assert.equal(h.rangeOpens.length, 0);
});

test('stale, moved and missing selected-source hints cannot mark another project as a video cover', async () => {
  const projects = ['original', 'moved-to', 'missing', 'unknown'].map(id => project(id, { cover_thumbnail: manifest(id) }));
  const h = harness({ projects, attachments: [
    attachment('moved-to', 'original-cover', { kind: 'video' }),
    attachment('moved-to', 'moved-to-cover', { kind: 'image' }),
    attachment('unknown', 'unknown-cover', { kind: 'unknown' }),
  ] });
  const profile = await h.service.getProfileOverview(PROFILE);
  assert.ok(profile.projects.every(row => row.coverKind === undefined && row.attachments.length === 0));
  assert.equal(h.signing.length, 0);
  assert.equal(h.multipart.length, 0);
});

test('optional type-hint query errors and transport failures preserve the available bitmap portfolio', async () => {
  for (const failure of ['response', 'transport']) {
    const options = failure === 'response' ? { errors: { project_attachments: { message: 'Hint unavailable' } } }
      : { gates: { project_attachments: Promise.reject(new Error('Hint transport unavailable')) } };
    const h = harness({ projects: [project('bitmap', { cover_thumbnail: manifest('bitmap') })], ...options });
    const profile = await h.service.getProfileOverview(PROFILE);
    assert.equal(profile.projects[0].coverKind, undefined);
    assert.ok(profile.projects[0].cover.endsWith('/800.webp'));
    assert.equal(profile.projects[0].attachments.length, 0);
    assert.equal(h.signing.length, 0);
    assert.equal(h.multipart.length, 0);
  }
});

test('full profile reads keep complete attachments and do not add a bitmap type-hint query', async () => {
  const h = harness({ projects: [project('bitmap', { cover_thumbnail: manifest('bitmap') })] });
  const profile = await h.service.getProfile(PROFILE);
  const queries = h.queries.filter(query => query.table === 'project_attachments');
  assert.equal(queries.length, 1);
  assert.equal(queries[0].columns, '*');
  assert.equal(profile.projects[0].attachments.length, 2);
});

test('legacy overview reads only projects without bitmaps and prepares one selected PDF page and cover', async () => {
  const h = harness();
  const profile = await h.service.getProfileOverview(PROFILE);
  const query = h.queries.find(query => query.table === 'project_attachments' && query.columns === '*');
  assert.deepEqual(query.inputs, [{ key: 'project_id', values: ['legacy'] }]);
  assert.deepEqual(h.signing, [['legacy-cover.pdf', 'legacy-cover-page-7.png']]);
  assert.equal(h.multipart.length, 0);
  const legacy = profile.projects.find(row => row.id === 'legacy');
  assert.equal(legacy.cover, 'signed:legacy-cover-page-7.png');
  assert.equal(legacy.pageCount, 300);
  assert.equal(legacy.attachments.length, 1);
  assert.equal(legacy.attachments[0].metadata.renderedPages.length, 1);
});

test('legacy no-cover projects preserve the existing first-image fallback', async () => {
  const h = harness({ projects: [project('legacy')], attachments: [
    attachment('legacy', 'document', { is_cover: false }),
    attachment('legacy', 'image', { is_cover: false, kind: 'image', position: 1, metadata: null }),
    attachment('legacy', 'other-image', { is_cover: false, kind: 'image', position: 2, metadata: null }),
  ] });
  const profile = await h.service.getProfileOverview(PROFILE);
  assert.equal(profile.projects[0].cover, 'signed:image.pdf');
  assert.deepEqual(h.signing, [['image.pdf']]);
  assert.equal(profile.projects[0].attachments.length, 1);
  assert.equal(h.multipart.length, 0);
});

test('owner overview retains private Journey pair, hidden projects and categories', async () => {
  const h = harness({ projects: [project('bitmap', { cover_thumbnail: manifest('bitmap') }),
    project('legacy', { cover_thumbnail: manifest('legacy'), category_id: HIDDEN_CATEGORY, is_hidden: true })],
    profile: { is_private: true, show_journey: false } });
  const profile = await h.service.getProfileOverview(PROFILE);
  assert.equal(profile.isPrivate, true);
  assert.equal(profile.showJourney, false);
  assert.equal(profile.projects.length, 2);
  assert.equal(profile.categories.length, 2);
  assert.equal(profile.projects.find(row => row.id === 'legacy').isPubliclyVisible, false);
  assert.deepEqual(plain(profile.thenNow), { then: 'bitmap', now: 'legacy' });
  assert.equal(h.queries.filter(query => query.table === 'profile_journey_pairs').length, 1);
});

test('owner Journey pair read runs alongside portfolio reads instead of waiting for cover preparation', async () => {
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  const h = harness({ gates: { portfolio_categories: gate } });
  const pending = h.service.getProfileOverview(PROFILE);
  await tick();
  assert.ok(h.queries.some(query => query.table === 'profile_journey_pairs'));
  assert.ok(h.queries.some(query => query.table === 'projects'));
  assert.equal(h.signing.length, 0);
  release();
  assert.deepEqual(plain((await pending).thenNow), { then: 'bitmap', now: 'legacy' });
});

test('a pending owner pair does not postpone attachment reads or cover signing', async () => {
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  const h = harness({ gates: { profile_journey_pairs: gate } });
  let finished = false;
  const pending = h.service.getProfileOverview(PROFILE).then(profile => { finished = true; return profile; });
  await tick();
  await tick();
  assert.ok(h.queries.some(query => query.table === 'project_attachments'));
  assert.deepEqual(h.signing, [['legacy-cover.pdf', 'legacy-cover-page-7.png']]);
  assert.equal(finished, false, 'The final profile still includes the confirmed private pair.');
  release();
  assert.deepEqual(plain((await pending).thenNow), { then: 'bitmap', now: 'legacy' });
});

test('an early owner-pair transport failure is captured until the profile consumes it', async () => {
  let releaseCategories, rejectPair;
  const categories = new Promise(resolve => { releaseCategories = resolve; });
  const pair = new Promise((_resolve, reject) => { rejectPair = reject; });
  const h = harness({ gates: { portfolio_categories: categories, profile_journey_pairs: pair } });
  const pending = h.service.getProfileOverview(PROFILE);
  await tick();
  rejectPair(new Error('Pair transport failed'));
  await tick();
  releaseCategories();
  await assert.rejects(pending, /Pair transport failed/);
  assert.ok(h.signing.length > 0, 'Independent cover preparation keeps running before pair consumption.');
});

test('nonowner overview keeps the existing public visibility and Journey opt-in rules', async () => {
  const h = harness({ accountId: 'visitor', projects: [project('bitmap', { cover_thumbnail: manifest('bitmap') }),
    project('legacy', { cover_thumbnail: manifest('legacy'), category_id: HIDDEN_CATEGORY, is_hidden: true })], profile: { show_journey: false } });
  const profile = await h.service.getProfileOverview(PROFILE);
  assert.deepEqual(Array.from(profile.projects, row => row.id), ['bitmap']);
  assert.equal(profile.categories.length, 1);
  assert.equal(profile.thenNow, null);
  assert.equal(h.queries.some(query => query.table === 'profile_journey_pairs'), false);
});

test('full profile reader still retains every attachment, rendered PDF page and original media source', async () => {
  const h = harness();
  const profile = await h.service.getProfile(PROFILE);
  assert.equal(profile.projects.length, 2);
  assert.ok(profile.projects.every(row => row.attachments.length === 2 && row.attachments[0].metadata.renderedPages.length === 300));
  assert.ok(h.signing[0].includes('bitmap-cover.pdf'));
  assert.ok(h.signing[0].includes('legacy-cover-page-300.png'));
  assert.ok(h.signing[0].includes('legacy-other.pdf'));
  assert.equal(h.multipart.length, 4);
});

test('a full multipart PDF keeps a lazy range source when worker registration fails', async () => {
  const h = harness({ projects: [project('legacy')], attachments: [attachment('legacy', 'document', {
    metadata: { multipart: { version: 1 }, pageCount: 101 },
  })], multipartUnavailable: true });
  const overview = await h.service.getProfileOverview(PROFILE);
  assert.equal(overview.projects[0].attachments[0].openPdfRanges, undefined);

  const profile = await h.service.getProfile(PROFILE);
  const document = profile.projects[0].attachments[0];
  assert.equal(document.sourceUrl, null);
  assert.equal(document.metadata.pageCount, 101);
  assert.deepEqual(h.rangeOpens, []);
  assert.equal((await document.openPdfRanges()).length, 100);
  assert.deepEqual(h.rangeOpens, ['document.pdf']);
});

test('existing public fallback keeps its original cover-only bundle behavior', async () => {
  const h = harness({ accountId: null });
  const profile = await h.service.getSharedProfile(PROFILE);
  assert.equal(profile.projects.length, 2);
  assert.equal(profile.categories.length, 1);
  assert.equal(profile.projects.find(row => row.id === 'bitmap').attachments.length, 0);
  assert.equal(profile.projects.find(row => row.id === 'legacy').attachments.length, 2);
  const query = h.queries.find(query => query.table === 'project_attachments');
  assert.deepEqual(query.inputs, [{ key: 'project_id', values: ['bitmap', 'legacy'] }]);
  assert.equal(h.queries.some(query => query.table === 'profile_journey_pairs'), false);
});

test('direct and public bundle readers hydrate nested Portals without exposing hidden parents', async () => {
  const extraCategories = [{ id: CHILD_CATEGORY, profile_id: PROFILE, label: 'Editorial', icon_name: 'FolderIcon',
    format: 'grid', blurb: '', position: 2, is_hidden: false }];
  for (const parentId of [CATEGORY, HIDDEN_CATEGORY]) {
    const portalParents = [{ profile_id: PROFILE, child_category_id: CHILD_CATEGORY, parent_category_id: parentId }];
    const owner = harness({ extraCategories, portalParents, sharedBundle: true });
    const publicOnly = harness({ accountId: null, extraCategories, portalParents });
    const child = profile => profile.categories.find(category => category.id === CHILD_CATEGORY);
    assert.equal(child(await owner.service.getProfileOverview(PROFILE)).parentId, parentId);
    const publicParent = parentId === CATEGORY ? CATEGORY : undefined;
    assert.equal(child(await owner.service.getSharedProfile(PROFILE)).parentId, publicParent);
    assert.equal(child(await publicOnly.service.getSharedProfile(PROFILE)).parentId, publicParent);
  }
});

test('an older schema reads flat Portals and other hierarchy errors still surface', async () => {
  for (const code of ['42P01', 'PGRST205']) {
    const h = harness({ errors: { portal_hierarchy: { code, message: 'public.portal_hierarchy does not exist' } } });
    const profile = await h.service.getProfileOverview(PROFILE);
    assert.equal(profile.categories.length, 2);
    assert.ok(profile.categories.every(category => !('parentId' in category)));
  }
  const h = harness({ errors: { portal_hierarchy: { code: '42501', message: 'Access denied' } } });
  await assert.rejects(h.service.getProfileOverview(PROFILE), /Portal relationships could not be loaded/);
});

test('missing/unreadable profiles remain absent and database failures are still reported', async () => {
  const missing = harness({ readable: false });
  await assert.rejects(missing.service.getProfileOverview(PROFILE), /could not be found/);
  assert.deepEqual(missing.queries.map(query => query.table), ['profiles']);
  await assert.rejects(harness({ errors: { project_attachments: { message: 'Access denied' } } }).service.getProfileOverview(PROFILE), /Access denied/);
  const h = harness({ errors: { profile_journey_pairs: { code: '42P01', message: 'profile_journey_pairs does not exist' } } });
  assert.deepEqual(plain((await h.service.getProfileOverview(PROFILE)).thenNow), { then: 'legacy', now: 'bitmap' });
});
