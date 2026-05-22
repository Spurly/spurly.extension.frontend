const path = require('path');
const MiniCssExtractPlugin = require('mini-css-extract-plugin');
const Dotenv = require('dotenv-webpack');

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
      path: path.resolve(__dirname, 'dist')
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
      new Dotenv()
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
      path: path.resolve(__dirname, 'dist')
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
      new Dotenv()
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
      path: path.resolve(__dirname, 'dist')
    },
    plugins: [
      new Dotenv()
    ],
    mode: 'production'
  }
];
