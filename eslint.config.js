// https://docs.expo.dev/guides/using-eslint/
const { defineConfig } = require('eslint/config');
const expoConfig = require('eslint-config-expo/flat');

module.exports = defineConfig([
  expoConfig,
  {
    ignores: ['dist/*', 'public/*', 'functions/*', '.expo/*'],
  },
  {
    files: ['src/features/maps/lab-native-map*.tsx', 'src/features/maps/lab-coordinate-picker*.tsx'],
    // The default resolver does not understand these packages' export maps.
    // TypeScript and Metro still resolve and check these imports.
    rules: {
      'import/no-unresolved': ['error', { ignore: ['^@maplibre/maplibre-react-native$', '^maplibre-gl(?:/dist/maplibre-gl\\.css)?$'] }],
    },
  },
]);
