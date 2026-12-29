'use strict';
const path = require('path');
const { runAll } = require('./cases');

const target = process.env.WORKSPACE_DIR
  ? path.resolve(process.env.WORKSPACE_DIR)
  : path.resolve(__dirname, '..', 'workspace');

runAll(target).then((ok) => {
  process.exit(ok ? 0 : 1);
}).catch((e) => {
  console.error('VERIFIER ERROR', e);
  process.exit(2);
});
