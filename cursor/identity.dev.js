// Node ESM shim for the generated identity helper, which imports ./identity.dev.js.
// The published app never trusts this simulated viewer. Keep it aligned with identity.dev.ts.
export const DEV_VIEWER = {
  sub: "user:dev",
  email: "dev@example.com",
  name: "Dev Viewer",
  teamId: 1,
  teamRole: "admin",
};
