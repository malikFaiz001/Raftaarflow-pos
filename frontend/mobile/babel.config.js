const productionApiUrlPlugin = ({ types: t }) => {
  const configuredUrl = process.env.API_BASE_URL?.trim() || 'https://theluma.tweenova.online';

  if (!configuredUrl) {
    throw new Error(
      'Production build requires API_BASE_URL. Set it before running Gradle.',
    );
  }

  let parsedUrl;

  try {
    parsedUrl = new URL(configuredUrl);
  } catch (_) {
    throw new Error('API_BASE_URL must be a valid HTTPS URL.');
  }

  if (
    parsedUrl.protocol !== 'https:' ||
    parsedUrl.username ||
    parsedUrl.password ||
    (parsedUrl.pathname !== '/' && parsedUrl.pathname !== '') ||
    parsedUrl.search ||
    parsedUrl.hash
  ) {
    throw new Error(
      'Production API_BASE_URL must be an HTTPS origin without credentials, path, query, or fragment.',
    );
  }

  const productionUrl = parsedUrl.origin;

  const isProcessEnv = (node) => {
    if (!node) return false;
    if (
      t.isMemberExpression(node) ||
      t.isOptionalMemberExpression?.(node)
    ) {
      const prop = node.property;
      const obj = node.object;
      const isEnvProp = (!node.computed && t.isIdentifier(prop, { name: 'env' })) ||
                        (node.computed && t.isStringLiteral(prop, { value: 'env' }));
      return isEnvProp && t.isIdentifier(obj, { name: 'process' });
    }
    return false;
  };

  const isApiBaseUrlProp = (node) => {
    return (
      (!node.computed && t.isIdentifier(node.property, { name: 'API_BASE_URL' })) ||
      (node.computed && t.isStringLiteral(node.property, { value: 'API_BASE_URL' }))
    );
  };

  return {
    name: 'inline-production-api-base-url',
    visitor: {
      MemberExpression(path) {
        const node = path.node;
        if (isApiBaseUrlProp(node) && isProcessEnv(node.object)) {
          path.replaceWith(t.stringLiteral(productionUrl));
        }
      },
      OptionalMemberExpression(path) {
        const node = path.node;
        if (isApiBaseUrlProp(node) && isProcessEnv(node.object)) {
          path.replaceWith(t.stringLiteral(productionUrl));
        }
      },
      CallExpression(path) {
        const node = path.node;
        // In production, strip require('./localConfig') so localConfig.js is not bundled into the APK
        if (
          t.isIdentifier(node.callee, { name: 'require' }) &&
          node.arguments.length === 1 &&
          t.isStringLiteral(node.arguments[0], { value: './localConfig' })
        ) {
          path.replaceWith(t.nullLiteral());
        }
      },
    },
  };
};

module.exports = function (api) {
  const isProd =
    api.env('production') ||
    process.env.NODE_ENV === 'production' ||
    process.env.BABEL_ENV === 'production';

  api.cache.using(() => `${isProd}_${process.env.API_BASE_URL || ''}`);

  return {
    presets: ['module:@react-native/babel-preset'],
    plugins: isProd
      ? [
          ['transform-remove-console', { exclude: [] }],
          productionApiUrlPlugin,
        ]
      : [],
  };
};
