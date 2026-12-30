import assert from 'node:assert/strict';
import test from 'node:test';
import React from 'react';
import { sourceModule } from './helpers/source-module.mjs';

const plain = value => JSON.parse(JSON.stringify(value));
const nodes = node => React.isValidElement(node)
  ? [node, ...React.Children.toArray(node.type?.name === 'ProjectAboutContent' ? node.type(node.props) : node.props.children).flatMap(nodes)] : [];
const text = node => React.isValidElement(node) ? React.Children.toArray(node.props.children).map(text).join('')
  : typeof node === 'string' || typeof node === 'number' ? String(node) : '';
const marked = (tree, name) => nodes(tree).find(node => node.props[name] !== undefined);
const baseComments = () => ({ phase: 'ready', totalCount: 0, threads: [], lastPosted: null, canWrite: true });
const row = (id, top) => ({ dataset: { commentId: id }, getBoundingClientRect: () => ({ top }) });

function fixture({ scrollPaddingTop = '0px' } = {}) {
  const slots = [], effects = [], profileReads = [], intents = [], gates = [], scrolls = [], focuses = [];
  const outer = { scrollTop: 815 };
  let cursor = 0, tree, props, domRows = [];
  const auth = { isAuthenticated: true, viewerProfileId: 'viewer-profile',
    user: { id: 'viewer-account', displayName: 'Account name' },
    requestAuthenticatedDestination: intent => gates.push(intent) };
  let viewer = { name: 'Canonical viewer', avatar: '/viewer-avatar.png' };
  const container = { scrollTop: 90, scrollHeight: 9000,
    getBoundingClientRect: () => ({ top: 100 }),
    scrollTo(options) { scrolls.push(options); this.scrollTop = options.top; },
    querySelectorAll(selector) { assert.equal(selector, '[data-comment-id]'); return domRows; },
    scrollIntoView() { assert.fail('Details must never scroll its surrounding page'); },
  };
  const commentsTarget = { getBoundingClientRect: () => ({ top: 460 }),
    focus(options) { focuses.push(options); },
    scrollIntoView() { assert.fail('Fragment navigation must use the panel container'); },
  };
  const same = (a, b) => a && b && a.length === b.length && a.every((value, index) => Object.is(value, b[index]));
  const react = { ...React,
    useRef(initial) { const index = cursor++; slots[index] ??= { current: initial }; return slots[index]; },
    useId() { const index = cursor++; slots[index] ??= { value: `details-id-${index}` }; return slots[index].value; },
    useLayoutEffect(callback, deps) {
      const index = cursor++;
      if (!same(slots[index]?.deps, deps)) { slots[index] = { deps }; effects.push(callback); }
    },
  };
  const layout = sourceModule('src/components/media/projectDetailsLayout.ts', {}, {
    getComputedStyle: () => ({ scrollPaddingTop }),
  });
  const about = sourceModule('src/components/media/ProjectAboutContent.tsx', { react: React,
    '../text/FormattedText': { FormattedText: 'formatted-text' }, './projectDetailsLayout': layout });
  const api = sourceModule('src/components/media/ProjectDetailsContent.tsx', {
    react,
    '../../contexts/AuthContext': { useAuth: () => auth },
    '../../contexts/ProfileDataContext': { useProfileQuery(id, scope) {
      profileReads.push([id, scope]); return { profile: id ? viewer : undefined };
    } },
    '../../features/auth/interactionIntent': { interactionIntent(label) {
      const intent = { path: '/p/creator/c/portal/project?media=image&page=2', label };
      intents.push(intent); return intent;
    } },
    '../../features/engagement/EngagementBar': { EngagementFeedback: 'engagement-feedback' },
    '../comments/ProjectDetailsComments': { ProjectDetailsThread: 'details-thread', ProjectDetailsComposer: 'details-composer' },
    '../text/FormattedText': { FormattedText: 'formatted-text' },
    './project-details-content.css': {},
    './projectDetailsLayout': layout,
    './ProjectAboutContent': about,
  });
  return { ...api, ...layout, auth, outer, container, commentsTarget, profileReads, intents, gates, scrolls, focuses,
    setViewer(next) { viewer = next; }, setRows(next) { domRows = next; },
    render(changes = {}) {
      props = { id: 'details', projectId: 'project-a', projectTitle: 'Project title', projectSummary: 'Full project description',
        pageCount: null, comments: baseComments(), showComments: true, ...props, ...changes };
      cursor = 0; effects.length = 0; tree = api.ProjectDetailsContent(props);
      marked(tree, 'data-project-details-scroll').ref.current = container;
      const target = nodes(tree).find(node => node.props.id === `${props.id}-comments`);
      if (target) target.ref.current = commentsTarget;
      for (const effect of effects) effect();
      return tree;
    },
    get tree() { return tree; },
  };
}

test('metadata uses supplied singular/plural counts and real month/year, without inventing missing values', () => {
  const { projectDetailsMetadata } = fixture();
  const date = '2024-06-15T12:00:00Z';
  const month = new Intl.DateTimeFormat(undefined, { month: 'long', year: 'numeric' }).format(new Date(date));
  assert.equal(projectDetailsMetadata(1), '1 page');
  assert.equal(projectDetailsMetadata(12, date), `12 pages, ${month}`);
  assert.equal(projectDetailsMetadata(null, date), month);
  for (const missing of [undefined, '', 'invalid-date']) assert.equal(projectDetailsMetadata(null, missing), '');
  assert.equal(projectDetailsMetadata(3, 'invalid-date'), '3 pages');
  assert.equal(projectDetailsMetadata(Number.NaN), '');
  assert.equal(projectDetailsMetadata(Infinity, date), month);
});

test('the full long description and existing credits reach presentation unchanged, with no fabricated metadata', () => {
  const h = fixture();
  const prose = 'A full paragraph about the work. '.repeat(500) + '\n\nA final paragraph and original ending.';
  const tree = h.render({ projectSummary: prose, contentTypefaceStack: 'Creator Typeface',
    credits: [{ label: 'Photography', value: 'Creator Name' }] });
  const description = nodes(tree).find(node => node.type === 'formatted-text');
  assert.equal(description.props.text, prose);
  assert.equal(description.props.style.fontFamily, 'Creator Typeface');
  assert.equal(nodes(tree).some(node => node.props.className === 'project-details-metadata'), false);
  assert.equal(nodes(tree).some(node => node.type === 'dt' && text(node) === 'Photography'), true);
  assert.equal(nodes(tree).some(node => node.type === 'dd' && text(node) === 'Creator Name'), true);
  assert.equal(nodes(tree).some(node => /read more|show more/i.test(text(node)) && node.type === 'button'), false);
  const empty = h.render({ projectSummary: '', credits: [] });
  assert.equal(nodes(empty).some(node => node.type === 'formatted-text'), false);
  assert.ok(text(empty).includes('No project description has been added.'));
});

test('a positive comment count links to the panel conversation and zero counts stay hidden', () => {
  const h = fixture();
  assert.equal(nodes(h.render()).some(node => node.type === 'a'), false);
  for (const count of [1, 8]) {
    const tree = h.render({ comments: { ...baseComments(), totalCount: count } });
    const link = nodes(tree).find(node => node.type === 'a');
    assert.equal(text(link), `${count} ${count === 1 ? 'comment' : 'comments'}`);
    assert.equal(link.props.href, '#details-comments');
  }
  h.container.scrollTop = 120;
  let prevented = false;
  nodes(h.tree).find(node => node.type === 'a').props.onClick({ preventDefault() { prevented = true; } });
  assert.equal(prevented, true);
  assert.deepEqual(plain(h.scrolls), [{ top: 472, behavior: 'auto' }]);
  assert.deepEqual(plain(h.focuses), [{ preventScroll: true }]);
  assert.equal(h.outer.scrollTop, 815);
  assert.equal(nodes(h.tree).find(node => node.props.id === 'details-comments').props.tabIndex, -1);
});

test('panel scrolling clamps above its start and never delegates to viewport scrolling', () => {
  const h = fixture(); h.container.scrollTop = 0;
  h.scrollProjectDetailsTo(h.container, row('near-start', 50));
  assert.deepEqual(plain(h.scrolls), [{ top: 0, behavior: 'auto' }]);
  assert.equal(h.outer.scrollTop, 815);
});

test('only a ready confirmed event reveals the specific reply row, once, rather than the conversation bottom', () => {
  const h = fixture(), posted = { projectId: 'project-a', commentId: 'reply', sequence: 1 };
  const threads = [{ comment: { id: 'root' }, replies: [{ id: 'reply' }] }];
  h.setRows([row('root', 120), row('reply', 180), row('later-root', 1700)]);
  h.render(); h.container.scrollTop = 200;
  h.render({ comments: { ...baseComments(), phase: 'loading', threads, lastPosted: posted } });
  assert.equal(h.scrolls.length, 0, 'A pending canonical read cannot move the panel');
  h.render({ comments: { ...baseComments(), threads, pending: [{ localId: 'pending' }] } });
  assert.equal(h.scrolls.length, 0, 'A pending row is not a successful post');
  h.render({ comments: { ...baseComments(), threads, lastPosted: posted } });
  assert.deepEqual(plain(h.scrolls), [{ top: 272, behavior: 'auto' }]);
  assert.notEqual(h.scrolls[0].top, h.container.scrollHeight);
  assert.equal(h.focuses.length, 0, 'Successful posting need not move keyboard focus from the composer');
  h.render({ comments: { ...baseComments(), threads: [...threads], lastPosted: { ...posted } } });
  assert.equal(h.scrolls.length, 1, 'Ordinary reloads and object identities cannot repeat the same event');
  assert.equal(h.outer.scrollTop, 815);
});

test('missing-row, failed-read and another-project events never scroll to an arbitrary fallback', () => {
  const h = fixture(); h.render(); h.container.scrollTop = 340;
  h.setRows([row('unrelated', 2000)]);
  const posted = { projectId: 'project-a', commentId: 'confirmed', sequence: 4 };
  h.render({ comments: { ...baseComments(), lastPosted: posted } });
  h.render({ comments: { ...baseComments(), phase: 'error', lastPosted: posted } });
  h.render({ comments: { ...baseComments(), lastPosted: { ...posted, projectId: 'other-project' } } });
  assert.equal(h.scrolls.length, 0); assert.equal(h.container.scrollTop, 340);
  h.setRows([row('confirmed', 310)]);
  h.render({ comments: { ...baseComments(), threads: [{ comment: { id: 'confirmed' }, replies: [] }], lastPosted: posted } });
  assert.deepEqual(plain(h.scrolls), [{ top: 542, behavior: 'auto' }]);
});

test('changing project resets only this panel and allows the new project to reveal its own event', () => {
  const h = fixture(); h.render(); h.container.scrollTop = 500;
  h.render({ projectTitle: 'Edited same project title' }); assert.equal(h.container.scrollTop, 500);
  h.render({ projectId: 'project-b', comments: { ...baseComments(),
    lastPosted: { projectId: 'project-a', commentId: 'old-post', sequence: 1 } } });
  assert.equal(h.container.scrollTop, 0); assert.equal(h.scrolls.length, 0);
  assert.equal(h.outer.scrollTop, 815);
  h.setRows([row('new-post', 260)]);
  h.render({ comments: { ...baseComments(), lastPosted: { projectId: 'project-b', commentId: 'new-post', sequence: 1 } } });
  assert.deepEqual(plain(h.scrolls), [{ top: 152, behavior: 'auto' }]);
});

test('the composer reads the signed-in viewer profile and keeps canonical avatar identity scoped to that viewer', () => {
  const h = fixture();
  let tree = h.render();
  assert.deepEqual(h.profileReads, [['viewer-profile', 'overview']]);
  assert.deepEqual(plain(nodes(tree).find(node => node.type === 'details-composer').props.viewer),
    { name: 'Canonical viewer', avatar: '/viewer-avatar.png' });
  h.auth.viewerProfileId = 'replacement-viewer'; h.setViewer({ name: 'Replacement viewer', avatar: '/replacement.png' });
  tree = h.render();
  assert.deepEqual(h.profileReads.at(-1), ['replacement-viewer', 'overview']);
  assert.deepEqual(plain(nodes(tree).find(node => node.type === 'details-composer').props.viewer),
    { name: 'Replacement viewer', avatar: '/replacement.png' });
  h.setViewer(undefined); tree = h.render();
  assert.deepEqual(plain(nodes(tree).find(node => node.type === 'details-composer').props.viewer), { name: 'Account name' });
});

test('guest sign-in uses the canonical comment intent without querying a stale viewer profile', () => {
  const h = fixture(); h.auth.isAuthenticated = false; h.auth.user = null;
  const tree = h.render({ comments: { ...baseComments(), canWrite: false } });
  assert.deepEqual(h.profileReads, [[null, 'overview']]);
  const composer = nodes(tree).find(node => node.type === 'details-composer');
  assert.equal(composer.props.comments.canWrite, false);
  composer.props.onSignIn();
  assert.equal(h.intents[0].label, 'comment on this project');
  assert.equal(h.gates[0], h.intents[0]);
  assert.equal(h.gates[0].path, '/p/creator/c/portal/project?media=image&page=2');
});

test('public information omits the composer, conversation and comment-count link without loading a viewer profile', () => {
  const h = fixture();
  const tree = h.render({ showComments: false, comments: { ...baseComments(), totalCount: 9 } });
  assert.deepEqual(h.profileReads, [[null, 'overview']]);
  for (const type of ['details-composer', 'details-thread', 'a']) assert.equal(nodes(tree).some(node => node.type === type), false);
  assert.equal(nodes(tree).find(node => node.type === 'formatted-text').props.text, 'Full project description');
  assert.equal(marked(tree, 'data-project-details-scroll').props['aria-label'], 'Project information');
  assert.equal(h.gates.length, 0);
});

test('public About shares the private body leaf while omitting repeated titles, empty text, credits and all conversation UI', () => {
  const h = fixture(), description = 'Complete original paragraph. '.repeat(400) + '\n\nThe final paragraph.';
  const credits = [{ label: 'Credit', value: 'Existing author' }];
  const tree = h.render({ publicAbout: true, projectSummary: description, pageCount: 81, publishedAt: '2026-10-01',
    contentTypefaceStack: 'Original project font', credits, showComments: true, comments: { ...baseComments(), totalCount: 9 },
    beforeContent: React.createElement('button', {}, 'Legacy Back'), engagement: {} });
  assert.equal(marked(tree, 'data-public-project-about').props['data-public-project-about'], '');
  const formatted = nodes(tree).find(node => node.type === 'formatted-text');
  assert.equal(formatted.props.text, description); assert.equal(formatted.props.style.fontFamily, 'Original project font');
  assert.equal(formatted.props.className, 'project-details-description'); assert.equal(formatted.props.style.marginTop, undefined);
  const month = new Intl.DateTimeFormat(undefined, { month: 'long', year: 'numeric' }).format(new Date('2026-10-01'));
  assert.equal(nodes(tree).find(node => node.props.className === 'project-details-about-metadata').props.children, `81 pages, ${month}`);
  assert.equal(nodes(tree).some(node => ['h2', 'h3', 'h4', 'dt', 'dd', 'details-thread', 'details-composer', 'engagement-feedback', 'button', 'a'].includes(node.type)), false);
  assert.equal(nodes(tree).some(node => node.props.role === 'tab' || node.props.role === 'tablist'), false);
  assert.deepEqual(h.profileReads, [[null, 'overview']]); assert.equal(credits[0].value, 'Existing author');
  const empty = h.render({ projectSummary: ' \n\t', pageCount: null, publishedAt: 'invalid-date' });
  assert.equal(nodes(empty).some(node => node.type === 'formatted-text' || node.props.className === 'project-details-about-metadata'), false);
  assert.equal(/No project description|Add a description|Project title/.test(text(empty)), false);
});

test('public About resets only its content scroller on project changes and never follows a private posted-comment event', () => {
  const h = fixture(); h.render({ publicAbout: true }); h.container.scrollTop = 380;
  h.setRows([row('posted', 260)]);
  const comments = { ...baseComments(), lastPosted: { projectId: 'project-a', commentId: 'posted', sequence: 1 } };
  h.render({ comments }); assert.equal(h.scrolls.length, 0); assert.equal(h.container.scrollTop, 380);
  h.render({ projectId: 'project-b' }); assert.equal(h.container.scrollTop, 0); assert.equal(h.outer.scrollTop, 815);
  const feedback = React.createElement('p', { role: 'status' }, 'Link copied');
  const tree = h.render({ shareFeedback: feedback }); assert.equal(nodes(tree).find(node => node.props.role === 'status').props.children, 'Link copied');
  assert.equal(marked(tree, 'data-project-details-scroll').props.tabIndex, 0);
  assert.equal(marked(tree, 'data-project-details-scroll').props['aria-label'], 'Project information');
});


test('manual panel jumps honor the existing fixed-header scroll padding', () => {
  const h = fixture({ scrollPaddingTop: '64px' });
  h.scrollProjectDetailsTo(h.container, row('under-header', 460));
  assert.deepEqual(plain(h.scrolls), [{ top: 378, behavior: 'auto' }]);
  assert.equal(h.outer.scrollTop, 815);
});
