INSERT INTO permissions VALUES ('profile.self.read','Read own signed-in profile'), ('system.health.read','Read technical database health');
INSERT INTO role_permissions(role_id,permission_code)
SELECT id,'profile.self.read' FROM roles;
INSERT INTO role_permissions VALUES ('SUPERADMIN','system.health.read');
