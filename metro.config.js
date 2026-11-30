const path = require('node:path');
const { getDefaultConfig } = require('expo/metro-config');

const config = getDefaultConfig(__dirname);

// Keep Metro from crawling and hashing folders that tests, builds and emulators write to constantly.
// Watching them kept the dev server busy and made page loads take many seconds during Playwright runs.
const escape = value => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
// The app imports shared helpers from functions/, so only its dependencies are ignored.
const ignoredFolders = ['test-results', 'playwright-report', 'output', 'artifacts', '.playwright-cli', 'android',
  path.join('functions', 'node_modules')]
  .map(folder => new RegExp(`^${escape(path.join(__dirname, folder))}[\\\\/].*`));
const ignoredFiles = [/[\\/][^\\/]*-debug\.log$/, /[\\/]\.firebase-review-[^\\/]*\.json$/];
const existing = config.resolver.blockList;
config.resolver.blockList = [
  ...(Array.isArray(existing) ? existing : existing ? [existing] : []),
  ...ignoredFolders,
  ...ignoredFiles,
];

module.exports = config;
