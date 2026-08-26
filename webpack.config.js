const path = require('path');
const webpack = require('webpack');
const MiniCssExtractPlugin = require('mini-css-extract-plugin');
const Dotenv = require('dotenv-webpack');

/**
 * Release builds are parameterised so a production bundle never overwrites the
 * unpacked dev build you have loaded in Chrome, and never picks up the
 * localhost API URL from your local .env.
 *
 *   SPURLY_OUT_DIR  output directory      (default: dist)
 *   SPURLY_ENV      which .env to read    (production -> .env.production)
 *
 * See scripts/build-release.js, which sets both and then packages the result.
 */
const OUT_DIR = process.env.SPURLY_OUT_DIR || 'dist';
const ENV_FILE = process.env.SPURLY_ENV === 'production' ? '.env.production' : '.env';

const outputPath = path.resolve(__dirname, OUT_DIR);
// `systemvars: false` keeps ambient shell variables out of the bundle — only
// what's explicitly in the env file gets inlined.
const dotenv = () => new Dotenv({ path: ENV_FILE, systemvars: false });

// Every config below is `mode: 'production'` — including the dist build — so
// NODE_ENV can't tell a release apart from a local unpacked build. SPURLY_ENV
// is the only signal, so surface it to source as a literal the minifier can
// fold, letting dev-only branches drop out of the shipped bundles entirely.
const defineRelease = () =>
  new webpack.DefinePlugin({
    __SPURLY_RELEASE__: JSON.stringify(process.env.SPURLY_ENV === 'production'),
  });

module.exports = [
  {
    // Side Panel: React Bundle
    name: 'sidepanel',
    entry: './src/sidepanel/sidepanel.jsx',
    resolve: {
      modules: [path.resolve(__dirname, 'src'), 'node_modules'],
      extensions: ['.js', '.jsx', '...']
    },
    output: {
      filename: 'sidepanel.js',
      path: outputPath
    },
    module: {
      rules: [
        {
          test: /\.jsx?$/,
          exclude: /node_modules/,
          use: {
            loader: 'babel-loader',
            options: {
              presets: ['@babel/preset-react']
            }
          }
        },
        {
          test: /\.css$/,
          use: [MiniCssExtractPlugin.loader, 'css-loader']
        }
      ]
    },
    plugins: [
      new MiniCssExtractPlugin({
        filename: 'sidepanel.css'
      }),
      dotenv(),
      defineRelease()
    ],
    mode: 'production'
  },
  {
    // Content Script: Modular JS
    name: 'content',
    entry: './src/content/index.js',
    resolve: {
      modules: [path.resolve(__dirname, 'src'), 'node_modules'],
      extensions: ['.js', '.jsx', '...']
    },
    output: {
      filename: 'content.js',
      path: outputPath
    },
    module: {
      rules: [
        {
          test: /\.js$/,
          exclude: /node_modules/,
          use: {
            loader: 'babel-loader',
            options: {
              presets: ['@babel/preset-react']
            }
          }
        }
      ]
    },
    plugins: [
      dotenv(),
      defineRelease()
    ],
    mode: 'production'
  },
  {
    // Web bridge: injected into spurly.web to relay page <-> background messages.
    name: 'bridge',
    entry: './src/bridge/bridge.js',
    resolve: {
      modules: [path.resolve(__dirname, 'src'), 'node_modules'],
      extensions: ['.js', '.jsx', '...']
    },
    output: {
      filename: 'bridge.js',
      path: outputPath
    },
    plugins: [
      dotenv(),
      defineRelease()
    ],
    mode: 'production'
  },
  {
    // Background Service Worker: Vanilla JS
    name: 'background',
    entry: './src/background/background.js',
    resolve: {
      modules: [path.resolve(__dirname, 'src'), 'node_modules'],
      extensions: ['.js', '.jsx', '...']
    },
    output: {
      filename: 'background.js',
      path: outputPath
    },
    plugins: [
      dotenv(),
      defineRelease()
    ],
    mode: 'production'
  }
];
