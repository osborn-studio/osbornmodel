// Diagnostic build only. Does not modify application font configuration or prove font delivery.
module.exports = new Proxy({}, {
  get: (_target, url) => typeof url === 'string'
    ? '@font-face { font-family: "Offline Diagnostic"; src: local("Arial"); font-weight: 100 900; }'
    : undefined,
});
