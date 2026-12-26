// Bundle the SDK's ESM dependencies for CommonJS function runtimes.
const webpack = require('webpack');
const path = require('node:path');
webpack(
  {
    mode: 'production',
    target: 'node22',
    entry: require.resolve('@stellar/stellar-sdk'),
    output: {
      path: path.resolve(__dirname, '../dist'),
      filename: 'stellar.cjs',
      library: { type: 'commonjs2' },
    },
    optimization: { minimize: false },
    devtool: false,
  },
  (error, stats) => {
    if (error) throw error;
    if (stats.hasErrors()) throw Error(stats.toString({ all: false, errors: true }));
  },
);
