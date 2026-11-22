module.exports = function (api) {
  const isProd =
    api.env('production') ||
    process.env.NODE_ENV === 'production' ||
    process.env.BABEL_ENV === 'production';

  return {
    presets: ['module:@react-native/babel-preset'],
    plugins: isProd ? [['transform-remove-console', { exclude: [] }]] : [],
  };
};
