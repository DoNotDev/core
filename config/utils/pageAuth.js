// GENERATED from ../../utils/src/common/pageAuth.ts by bun run bpr. Do not edit; edit the .ts and rerun bpr.
function pageAuthGuard(auth) {
  if (auth === true) return {};
  if (!auth) return null;
  const { required, role, tier } = auth;
  if (required !== true && !role && !tier) return null;
  return {
    ...(role && { role }),
    ...(tier && { tier }),
  };
}
function isPublicPage(auth) {
  return pageAuthGuard(auth) === null;
}
export { isPublicPage, pageAuthGuard };
