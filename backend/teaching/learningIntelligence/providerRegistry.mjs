/**
 * Learning Intelligence — Pluggable Model Provider Registry (§15.1).
 */

import { fail } from '../http.mjs';
import { createBktProvider } from './providers/bktProvider.mjs';
import { createDktHttpProvider } from './providers/dktHttpProvider.mjs';
import { createEvidenceProvider } from './providers/evidenceProvider.mjs';

const PROVIDERS = new Map([
  ['EVIDENCE', createEvidenceProvider()],
  ['BKT', createBktProvider()],
  ['DKT', createDktHttpProvider('DKT')],
  ['EXTERNAL', createDktHttpProvider('EXTERNAL')],
]);

export function getProvider(providerCode) {
  const key = String(providerCode || '').trim().toUpperCase();
  const provider = PROVIDERS.get(key);
  if (!provider) {
    fail(404, 'PROVIDER_NOT_FOUND', 'Không tìm thấy thuật toán đánh giá được yêu cầu.');
  }
  return provider;
}

export function hasProvider(providerCode) {
  return PROVIDERS.has(String(providerCode || '').trim().toUpperCase());
}

export async function listProvidersWithHealth() {
  const out = [];
  for (const provider of PROVIDERS.values()) {
    const info = provider.getProviderInfo();
    const health = await provider.checkHealth();
    out.push({
      ...info,
      supported_evidence_types: provider.getSupportedEvidenceTypes(),
      health,
    });
  }
  return out;
}
