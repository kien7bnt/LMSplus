/**
 * Learning Intelligence — External / DKT Provider Compatibility Export (Phase 2 -> Phase 3).
 *
 * Từ Phase 3, `DKT` & `EXTERNAL` sử dụng trực tiếp `dktHttpProvider.mjs` để kết nối
 * Python `ai-service/` (kèm timeout 1.5s, Circuit Breaker và fallback tự động về BKT).
 */

import { createDktHttpProvider } from './dktHttpProvider.mjs';

export function createExternalModelStubProvider(providerCode = 'DKT') {
  return createDktHttpProvider(providerCode);
}
