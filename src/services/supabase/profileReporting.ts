import type { ProfileReportReceipt, ProfileService } from '../interfaces';
import { ProfileServiceError } from '../../types/profile';
import { requireSupabase } from './client';

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const profileReporting: Required<Pick<ProfileService, 'reportProfile'>> = {
  async reportProfile(profileId, reason, requestId, expectedReporterProfileId): Promise<ProfileReportReceipt> {
    const cleanReason = typeof reason === 'string' ? reason.trim() : '';
    if (!uuid.test(profileId) || !uuid.test(requestId) || !uuid.test(expectedReporterProfileId) || !cleanReason || cleanReason.length > 500) {
      throw new ProfileServiceError('invalid_input', 'Describe what happened using 1 to 500 characters.');
    }
    const client = requireSupabase();
    const session = await client.auth.getSession();
    if (session.error || !session.data.session?.user || session.data.session.user.is_anonymous) {
      throw new ProfileServiceError('permission_denied', 'Sign in before reporting a user.');
    }
    const { data, error } = await client.rpc('submit_profile_report', {
      p_reported_profile_id: profileId,
      p_reason: cleanReason,
      p_request_id: requestId,
      p_expected_reporter_profile_id: expectedReporterProfileId,
    });
    if (error) throw new ProfileServiceError('network', 'Your report could not be sent. Try again or cancel.');
    const rows = Array.isArray(data) ? data : data ? [data] : [];
    const receipt = rows.length === 1 ? rows[0] as { id?: unknown; created_at?: unknown; status?: unknown } : null;
    if (!receipt || typeof receipt.id !== 'string' || !uuid.test(receipt.id)
      || typeof receipt.created_at !== 'string' || !Number.isFinite(Date.parse(receipt.created_at))
      || receipt.status !== 'submitted') {
      throw new ProfileServiceError('network', 'Your report could not be confirmed. Try again or cancel.');
    }
    return { id: receipt.id, createdAt: receipt.created_at, status: 'submitted' };
  },
};
