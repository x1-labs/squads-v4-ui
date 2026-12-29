const webpack = require('webpack');
const { merge } = require('webpack-merge');
const common = require('./webpack.common.js');
const CopyWebpackPlugin = require('copy-webpack-plugin');

// Lists every file of the build. scripts/verify-remote.sh downloads what the
// manifest names, so a file that is missing here makes an honest site fail.
class BuildManifestPlugin {
  apply(compiler) {
    compiler.hooks.thisCompilation.tap('BuildManifestPlugin', (compilation) => {
      compilation.hooks.processAssets.tap(
        { name: 'BuildManifestPlugin', stage: webpack.Compilation.PROCESS_ASSETS_STAGE_REPORT },
        (assets) => {
          const files = Object.keys(assets).sort();
          const manifest = Object.fromEntries(files.map((file) => [file, `/${file}`]));
          compilation.emitAsset(
            'manifest.json',
            new webpack.sources.RawSource(JSON.stringify(manifest, null, 2))
          );
        }
      );
    });
  }
}

module.exports = merge(common, {
  mode: 'production',
  optimization: {
    moduleIds: 'deterministic',
    chunkIds: 'deterministic',
    usedExports: true,
    minimize: true,
  },
  parallelism: 1,
  devtool: false,
  plugins: [
    new CopyWebpackPlugin({
      patterns: [{ from: 'public', to: '.', globOptions: { ignore: ['**/index.html'] } }],
    }),
    new webpack.DefinePlugin({
      'process.env.NODE_ENV': JSON.stringify('production'),
    }),
    new BuildManifestPlugin(),
  ],
});
