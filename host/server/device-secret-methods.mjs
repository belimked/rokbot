// Kernel RPC methods whose reply carries secret values (the kernel's own GATEWAY_REPLY_SECRECY marks
// them "secret-values"). The generic device proxy (`POST /api/<method>`) refuses them for every
// paired device, the web client included: a device token or a browser session must not be enough to
// read box secrets back in plain text.
//
// - revealBoxCardSecrets: returns the plain values of secret-request card secrets (box-secrets.json).
// - syncUserSecrets: without `secrets` it answers every card secret; with `secrets` it replaces them
//   wholesale. It syncs with the official cloud, which a self-hosted Host has no use for.
// - takeBrokeredCredentialGrantWrites: hands 1Password broker credential writes to the desktop;
//   the broker does not exist on a self-hosted Host.
//
// Write-only methods stay available: setBoxSecrets (answers key names and status only),
// carryBoxSecretsToBot (answers per-name outcomes, never values), getBoxSecretsStatus (names only),
// awaitBoxSecretsApplied. getAutomationWebhookCredential is answered by the Host itself with the
// automation's own webhook credential, and createCloudAgentAppsGateTicket needs the official cloud.
export const DEVICE_SECRET_REPLY_METHODS = new Set([
  'revealBoxCardSecrets',
  'syncUserSecrets',
  'takeBrokeredCredentialGrantWrites',
]);

/** True when a device must not call this kernel method through the generic `/api/<method>` proxy. */
export function isDeviceSecretReplyMethod(method) {
  return typeof method === 'string' && DEVICE_SECRET_REPLY_METHODS.has(method);
}
