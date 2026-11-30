import type { Role } from './session';

export interface NavItem { href: string; label: string; roles: Role[] | 'ALL' }
export interface SimProvider { key: string; name: string; note: string }
