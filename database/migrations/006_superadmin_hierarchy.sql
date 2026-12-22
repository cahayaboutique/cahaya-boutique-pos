UPDATE roles SET description='Highest system and business access; protected Superadmin bootstrap account' WHERE id='SUPERADMIN';
INSERT OR IGNORE INTO role_permissions (role_id,permission_code) SELECT 'SUPERADMIN',code FROM permissions;
