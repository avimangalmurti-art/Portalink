import assert from 'node:assert/strict';
import test from 'node:test';
import React from 'react';
import { sourceModule } from './helpers/source-module.mjs';

const titleFit = sourceModule('src/components/profile/catalogueTitleFit.ts');
const { fitCatalogueProjectTitle } = titleFit;
const { CatalogueProjectTitle } = sourceModule('src/components/profile/CatalogueProjectTitle.tsx', {
  react: { ...React, useRef: () => ({ current: null }), useLayoutEffect() {}, useState: initial => [initial, () => {}] },
  './catalogueTitleFit': titleFit,
});

test('catalogue titles keep their whole words while fitting a single line and respond to wider space', () => {
  const title = 'Plant Cell Microscope Photography';
  assert.equal(fitCatalogueProjectTitle(title, value => value.length <= 25), 'Plant Cell Microscope...');
  assert.equal(fitCatalogueProjectTitle(title, value => value.length <= 40), title);
  assert.equal(fitCatalogueProjectTitle('Unbreakabletitle', value => value.length <= 8), '...');
  assert.equal(fitCatalogueProjectTitle('One two three', value => value.length <= 8), 'One...');
  assert.equal(fitCatalogueProjectTitle('A   title\nwith spaces', () => true), 'A title with spaces');
});

test('a visually shortened catalogue heading retains the original accessible title and tooltip', () => {
  const title = 'A project title that will not fit on a portrait card';
  const tree = CatalogueProjectTitle({ title });
  assert.equal(tree.type, 'h3');
  assert.equal(tree.props.title, title);
  assert.equal(tree.props['aria-label'], title);
  assert.equal(React.Children.toArray(tree.props.children).every(child => child.props['aria-hidden'] === 'true'), true);
});
