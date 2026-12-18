import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';
import { ApiService } from './api.service';
import type { Paged, Role } from './types';

// ---------- types (FRONTEND_FEATURE_FLAGS_README §3.3) ----------

export interface FeatureDto {
  id: string;
  featureCode: string;
  name: string;
  description: string | null;
  /** "Reports", "Marketplace", … */
  category: string;
  /** The global switch. */
  isActive: boolean;
  /** Anonymous surface: only the switch applies; can't be granted. */
  isPublic: boolean;
  /** Only Admins can ever hold it; can't be granted. */
  requiresAdmin: boolean;
  createdAt: string;
  /** User id, or "system" for seeded features. */
  createdBy: string | null;
  updatedAt: string | null;
  updatedBy: string | null;
}

export interface RoleGrantDto {
  role: string;
  isEnabled: boolean;
  grantedBy: string;
  grantedAt: string;
}

export interface UserOverrideDto {
  userId: string;
  fullName: string | null;
  isEnabled: boolean;
  grantedBy: string;
  grantedAt: string;
}

export interface FeatureDetailDto {
  feature: FeatureDto;
  roleGrants: RoleGrantDto[];
  userOverrides: UserOverrideDto[];
}

export type FeatureAccessSource =
  'Admin' | 'RoleGrant' | 'UserGrant' | 'UserDeny' | 'Public' | 'Disabled' | 'None';

export interface UserFeatureAccessDto {
  featureCode: string;
  name: string;
  category: string;
  hasAccess: boolean;
  source: FeatureAccessSource;
  grantingRoles: string[];
}

export type FeatureAuditAction =
  | 'Created'
  | 'Updated'
  | 'Activated'
  | 'Deactivated'
  | 'RoleGranted'
  | 'RoleDenied'
  | 'RoleGrantRemoved'
  | 'UserGranted'
  | 'UserDenied'
  | 'UserOverrideRemoved';

export interface FeatureAuditEntryDto {
  id: string;
  featureCode: string;
  action: FeatureAuditAction;
  targetType: 'Feature' | 'Role' | 'User';
  /** Feature code, role name or user id. */
  targetId: string;
  /** JSON string; null on creation. */
  oldValue: string | null;
  /** JSON string; null on removal. */
  newValue: string | null;
  reason: string | null;
  changedBy: string;
  changedByName: string | null;
  changedAt: string;
}

export interface CreateFeatureRequest {
  featureCode: string;
  name: string;
  description?: string | null;
  category: string;
  isActive?: boolean;
  isPublic?: boolean;
  requiresAdmin?: boolean;
  reason?: string | null;
}

export interface UpdateFeatureRequest {
  name: string;
  description?: string | null;
  category: string;
  reason?: string | null;
}

export interface FeatureAuditQuery {
  featureCode?: string;
  targetId?: string;
  changedBy?: string;
  from?: string;
  to?: string;
  page?: number;
  pageSize?: number;
}

/** Roles that can receive grants. `Admin` is never a target: Admins hold every active feature. */
export const GRANTABLE_ROLES: readonly Role[] = [
  'OperationsLead',
  'Technician',
  'FieldAgent',
  'Buyer',
  'Citizen',
];

/** Inline messages for the admin API refusals (§3.4). */
export const FEATURE_ADMIN_MESSAGES: Record<string, string> = {
  feature_requires_admin: "This permission is reserved for administrators and can't be delegated.",
  feature_not_grantable: 'Public features are controlled only by the global switch.',
  admin_implicit: 'Administrators automatically have every active feature.',
  feature_exists: 'A feature with this code already exists.',
};

// ---------- client (Admin role only) ----------

const enc = encodeURIComponent;

/** `/api/v1/features/**`: the switchboard. Admin role only; enforced by the API. */
@Injectable({ providedIn: 'root' })
export class FeaturesApi {
  private readonly api = inject(ApiService);

  list(
    query: { category?: string; isActive?: boolean; search?: string } = {},
  ): Observable<FeatureDto[]> {
    return this.api.get<FeatureDto[]>('/features', { query: { ...query } });
  }
  get(code: string): Observable<FeatureDetailDto> {
    return this.api.get<FeatureDetailDto>(`/features/${enc(code)}`);
  }
  create(body: CreateFeatureRequest): Observable<FeatureDto> {
    return this.api.post<FeatureDto>('/features', body);
  }
  update(code: string, body: UpdateFeatureRequest): Observable<FeatureDto> {
    return this.api.put<FeatureDto>(`/features/${enc(code)}`, body);
  }
  setActive(code: string, isActive: boolean, reason?: string | null): Observable<FeatureDto> {
    return this.api.put<FeatureDto>(`/features/${enc(code)}/active`, {
      isActive,
      reason: reason || null,
    });
  }
  setRole(
    code: string,
    role: string,
    isEnabled: boolean,
    reason?: string | null,
  ): Observable<unknown> {
    return this.api.put(`/features/${enc(code)}/roles/${enc(role)}`, {
      isEnabled,
      reason: reason || null,
    });
  }
  removeRole(code: string, role: string, reason?: string | null): Observable<void> {
    return this.api.delete(`/features/${enc(code)}/roles/${enc(role)}`, {
      query: { reason: reason || undefined },
    });
  }
  setUser(
    code: string,
    userId: string,
    isEnabled: boolean,
    reason?: string | null,
  ): Observable<unknown> {
    return this.api.put(`/features/${enc(code)}/users/${enc(userId)}`, {
      isEnabled,
      reason: reason || null,
    });
  }
  removeUser(code: string, userId: string, reason?: string | null): Observable<void> {
    return this.api.delete(`/features/${enc(code)}/users/${enc(userId)}`, {
      query: { reason: reason || undefined },
    });
  }
  userAccess(userId: string): Observable<UserFeatureAccessDto[]> {
    return this.api.get<UserFeatureAccessDto[]>(`/features/access/users/${enc(userId)}`);
  }
  audit(query: FeatureAuditQuery = {}): Observable<Paged<FeatureAuditEntryDto>> {
    return this.api.get<Paged<FeatureAuditEntryDto>>('/features/audit', { query: { ...query } });
  }
}
