# Owner staff management 0.6.0-dev
Owner only, permission owner.staff.manage from migration 004. Create KASIR or STOKER with username (unique), name, password and optional built-in avatar (neutral/pria/hijab); no default credentials. List staff, activate/deactivate, revoke sessions on deactivate. No password/hash/token returned or written to audit. No delete, role changes, password reset, photo uploads, attendance, or staff management by Developer yet. Owner/Admin and Developer cannot be deactivated by this endpoint. Owner calculations and Developer dashboard otherwise unchanged. Install after Owner Layout 0.5.1. Original files backed up under backups/staff-0.5.1. Development loopback and HTML scaffold only.

## 0.6.1-dev
Staff passwords: minimum 8 characters, no required character classes, maximum 128 UTF-8 bytes. Admin and Superadmin remain minimum 12. Existing hashes and database unchanged.
