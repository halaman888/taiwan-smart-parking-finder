import firebaseRulesPlugin from '@firebase/eslint-plugin-security-rules';

export default [
  {
    ignores: [
      'dist/**/*',
      'node_modules/**/*',
      'src/**/*',
      'services/**/*',
      'functions/**/*',
      'scripts/**/*',
      'server.js',
      'worker.js',
    ],
  },
  firebaseRulesPlugin.configs['flat/recommended'],
];
