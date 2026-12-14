/**
 * Metro for a pnpm monorepo: the app also builds the shared packages
 * (packages/client, engine, shared) and the repo-level assets/ folder, and
 * every library that keeps app-wide state (React, three.js, React Three Fiber,
 * zustand, i18next) is the app's own single copy.
 */
const path = require('node:path');
const { getDefaultConfig } = require('expo/metro-config');

const projectRoot = __dirname;
const workspaceRoot = path.resolve(projectRoot, '../..');
const config = getDefaultConfig(projectRoot);

config.watchFolders = [workspaceRoot];
config.resolver.nodeModulesPaths = [path.join(projectRoot, 'node_modules'), path.join(workspaceRoot, 'node_modules')];

const SINGLETONS = [
  'react',
  'react-dom',
  'react-native',
  'react-native-web',
  'three',
  '@react-three/fiber',
  'zustand',
  'i18next',
  'react-i18next',
  'expo',
  'expo-asset',
  'expo-file-system',
  'expo-gl',
];
const appOrigin = path.join(projectRoot, 'package.json');
config.resolver.resolveRequest = (context, moduleName, platform) => {
  const single = SINGLETONS.some((p) => moduleName === p || moduleName.startsWith(`${p}/`));
  return context.resolveRequest(single ? { ...context, originModulePath: appOrigin } : context, moduleName, platform);
};

module.exports = config;
