const path = require('path');
const { getDefaultConfig } = require('expo/metro-config');

const keepMaps = require('./tools/keep-maps');

const config = getDefaultConfig(__dirname);

// Maps made while the app runs from this computer are also saved here, in saved-maps/ (ignored by git).
const root = path.join(__dirname, 'saved-maps');
const keep = keepMaps(root);
const before = config.server.enhanceMiddleware;
config.server.enhanceMiddleware = (middleware, server) => {
  const next = before ? before(middleware, server) : middleware;
  return (req, res, done) => keep(req, res, () => next(req, res, done));
};
// The bundler has no business in there, and must not reload the app whenever a map is saved.
const block = config.resolver.blockList;
config.resolver.blockList = [...(Array.isArray(block) ? block : block ? [block] : []), new RegExp(`^${root.replace(/[/\\.*+?^${}()|[\]]/g, '\\$&')}[/\\\\].*`)];

module.exports = config;
