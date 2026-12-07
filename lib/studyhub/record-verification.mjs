const previousStudyHubSites = new Set([
  'https://db-dt-experiment.netlify.app',
  'https://studyhub-demo-dbdt.netlify.app',
]);

export function recordVerificationUrl(storedOrigin, token, currentOrigin) {
  let base = storedOrigin;
  if (previousStudyHubSites.has(storedOrigin) && currentOrigin) {
    const configured = URL.parse(currentOrigin);
    if (
      configured?.protocol === 'https:' &&
      configured.origin === currentOrigin.replace(/\/$/, '') &&
      !['localhost', '127.0.0.1', '[::1]'].includes(configured.hostname)
    ) {
      base = configured.origin;
    }
  }
  return base + '/records/' + token;
}
